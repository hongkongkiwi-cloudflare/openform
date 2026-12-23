import { cookies, headers } from 'next/headers'
import { getEnv } from './cloudflare'

export const CF_ACCESS_COOKIE_NAME = 'CF_Authorization'
export const CF_ACCESS_HEADER_NAME = 'cf-access-jwt-assertion'

export interface AuthUser {
  id: string
  email: string
  full_name: string | null
  avatar_url: string | null
  created_at: string
}

interface JwkKey extends JsonWebKey {
  kid?: string
  alg?: string
  kty?: string
}

interface AccessJwtHeader {
  alg?: string
  kid?: string
}

interface AccessJwtPayload {
  aud?: string | string[]
  email?: string
  exp?: number
  iat?: number
  nbf?: number
  iss?: string
  sub?: string
  name?: string
}

const JWKS_CACHE_TTL_MS = 5 * 60 * 1000
const jwksCache = new Map<string, { keys: JwkKey[]; fetchedAt: number }>()

function normalizeTeamOrigin(domain: string): string {
  const trimmed = domain.trim().replace(/\/+$/, '')
  return trimmed.startsWith('http://') || trimmed.startsWith('https://')
    ? trimmed
    : `https://${trimmed}`
}

function base64UrlToUint8Array(input: string): Uint8Array {
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/')
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

function decodeJwtPart<T>(part: string): T | null {
  try {
    const json = new TextDecoder().decode(base64UrlToUint8Array(part))
    return JSON.parse(json) as T
  } catch {
    return null
  }
}

async function fetchAccessJwks(teamOrigin: string, forceRefresh = false): Promise<JwkKey[]> {
  const cached = jwksCache.get(teamOrigin)
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < JWKS_CACHE_TTL_MS) {
    return cached.keys
  }

  const res = await fetch(`${teamOrigin}/cdn-cgi/access/certs`, {
    headers: { Accept: 'application/json' },
  })
  if (!res.ok) {
    throw new Error(`Failed to fetch Cloudflare Access certs: ${res.status}`)
  }

  const data = (await res.json()) as { keys?: JwkKey[] }
  const keys = Array.isArray(data.keys) ? data.keys : []
  jwksCache.set(teamOrigin, { keys, fetchedAt: Date.now() })
  return keys
}

export async function verifyAccessJwt(
  token: string,
  teamDomain: string,
  expectedAud: string
): Promise<AccessJwtPayload | null> {
  const parts = token.split('.')
  if (parts.length !== 3) return null

  const [headerPart, payloadPart, signaturePart] = parts
  const header = decodeJwtPart<AccessJwtHeader>(headerPart)
  const payload = decodeJwtPart<AccessJwtPayload>(payloadPart)
  if (!header || !payload) return null
  if (header.alg !== 'RS256' || !header.kid) return null

  const teamOrigin = normalizeTeamOrigin(teamDomain)
  if (payload.iss !== teamOrigin) return null

  const audiences = Array.isArray(payload.aud) ? payload.aud : payload.aud ? [payload.aud] : []
  if (!audiences.includes(expectedAud)) return null

  const nowSec = Math.floor(Date.now() / 1000)
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null
  if (typeof payload.nbf === 'number' && payload.nbf > nowSec) return null

  let keys = await fetchAccessJwks(teamOrigin, false)
  let jwk = keys.find((k) => k.kid === header.kid)
  if (!jwk) {
    keys = await fetchAccessJwks(teamOrigin, true)
    jwk = keys.find((k) => k.kid === header.kid)
  }
  if (!jwk) return null

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  )

  const signingInput = new TextEncoder().encode(`${headerPart}.${payloadPart}`)
  const signature = base64UrlToUint8Array(signaturePart)
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    signature as BufferSource,
    signingInput
  )

  return valid ? payload : null
}

async function upsertAccessUser(params: {
  email: string
  fullName?: string | null
}): Promise<AuthUser> {
  const env = await getEnv()
  const email = params.email.trim().toLowerCase()
  const now = new Date().toISOString()

  const existing = await env.DB.prepare(
    'SELECT id, email, full_name, avatar_url, created_at FROM users WHERE email = ? LIMIT 1'
  )
    .bind(email)
    .first<AuthUser>()

  if (existing) {
    if (params.fullName && params.fullName !== existing.full_name) {
      await env.DB.prepare('UPDATE users SET full_name = ?, updated_at = ? WHERE id = ?')
        .bind(params.fullName, now, existing.id)
        .run()
      return { ...existing, full_name: params.fullName }
    }
    return existing
  }

  const id = crypto.randomUUID()
  await env.DB.prepare(
    'INSERT INTO users (id, email, full_name, avatar_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  )
    .bind(id, email, params.fullName ?? null, null, now, now)
    .run()

  return {
    id,
    email,
    full_name: params.fullName ?? null,
    avatar_url: null,
    created_at: now,
  }
}

export async function isAccessConfigured(): Promise<boolean> {
  try {
    const env = await getEnv()
    return Boolean(env.CF_ACCESS_TEAM_DOMAIN && env.CF_ACCESS_AUD)
  } catch {
    return false
  }
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  try {
    const env = await getEnv()
    const headerStore = await headers()
    const cookieStore = await cookies()

    const teamDomain = env.CF_ACCESS_TEAM_DOMAIN
    const expectedAud = env.CF_ACCESS_AUD

    if (teamDomain && expectedAud) {
      const token =
        headerStore.get(CF_ACCESS_HEADER_NAME) ||
        cookieStore.get(CF_ACCESS_COOKIE_NAME)?.value
      if (!token) return null

      const payload = await verifyAccessJwt(token, teamDomain, expectedAud)
      const email = payload?.email?.trim().toLowerCase()
      if (!email) return null

      return upsertAccessUser({ email, fullName: payload?.name ?? null })
    }

    // Local development fallback only when Cloudflare Access is not configured
    if (process.env.NODE_ENV !== 'production') {
      const devEmail =
        headerStore.get('cf-access-authenticated-user-email') ||
        env.DEV_USER_EMAIL
      if (devEmail) {
        return upsertAccessUser({ email: devEmail })
      }
    }

    return null
  } catch {
    return null
  }
}
