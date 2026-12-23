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

export interface AuthResult {
  user: AuthUser | null
  reason?: string
}

interface JwkKey {
  kid?: string
  alg?: string
  kty?: string
  n?: string
  e?: string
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
const CLOCK_SKEW_SEC = 60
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

async function verifyAccessJwt(
  token: string,
  teamDomain: string,
  expectedAud: string
): Promise<{ payload: AccessJwtPayload | null; reason?: string }> {
  const parts = token.trim().split('.')
  if (parts.length !== 3) return { payload: null, reason: 'invalid_jwt_format' }

  const [headerPart, payloadPart, sigPart] = parts
  const header = decodeJwtPart<AccessJwtHeader>(headerPart)
  const payload = decodeJwtPart<AccessJwtPayload>(payloadPart)
  if (!header || !payload) return { payload: null, reason: 'jwt_decode_failed' }
  if (header.alg !== 'RS256' || !header.kid) {
    return { payload: null, reason: `unsupported_alg:${header.alg ?? 'none'}` }
  }

  const teamOrigin = normalizeTeamOrigin(teamDomain)
  if (!payload.iss || normalizeTeamOrigin(payload.iss) !== teamOrigin) {
    return { payload: null, reason: 'iss_mismatch' }
  }

  const expectedAuds = expectedAud
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const audiences = Array.isArray(payload.aud)
    ? payload.aud
    : payload.aud
      ? [payload.aud]
      : []
  if (!audiences.some((a) => expectedAuds.includes(a))) {
    return { payload: null, reason: 'aud_mismatch' }
  }

  const nowSec = Math.floor(Date.now() / 1000)
  if (typeof payload.exp !== 'number' || payload.exp + CLOCK_SKEW_SEC <= nowSec) {
    return { payload: null, reason: 'token_expired' }
  }
  if (typeof payload.nbf === 'number' && payload.nbf - CLOCK_SKEW_SEC > nowSec) {
    return { payload: null, reason: 'token_not_yet_valid' }
  }

  let keys: JwkKey[]
  try {
    keys = await fetchAccessJwks(teamOrigin, false)
  } catch (err) {
    return {
      payload: null,
      reason: `jwks_fetch_failed:${err instanceof Error ? err.message : String(err)}`,
    }
  }

  let jwk = keys.find((k) => k.kid === header.kid)
  if (!jwk) {
    try {
      keys = await fetchAccessJwks(teamOrigin, true)
      jwk = keys.find((k) => k.kid === header.kid)
    } catch (err) {
      return {
        payload: null,
        reason: `jwks_refresh_failed:${err instanceof Error ? err.message : String(err)}`,
      }
    }
  }
  if (!jwk || jwk.kty !== 'RSA' || !jwk.n || !jwk.e) {
    return { payload: null, reason: 'unknown_kid' }
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  )

  const signingInput = new TextEncoder().encode(`${headerPart}.${payloadPart}`)
  const signature = base64UrlToUint8Array(sigPart)
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    signature as BufferSource,
    signingInput
  )
  return valid ? { payload } : { payload: null, reason: 'invalid_signature' }
}

async function upsertAccessUser(params: {
  email: string
  fullName?: string | null
  avatarUrl?: string | null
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
      await env.DB.prepare(
        'UPDATE users SET full_name = ?, updated_at = ? WHERE id = ?'
      )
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
    .bind(id, email, params.fullName ?? null, params.avatarUrl ?? null, now, now)
    .run()

  return {
    id,
    email,
    full_name: params.fullName ?? null,
    avatar_url: params.avatarUrl ?? null,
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

function readAccessToken(
  headerStore: Awaited<ReturnType<typeof headers>>,
  cookieStore: Awaited<ReturnType<typeof cookies>>
): string | null {
  const headerToken = headerStore.get(CF_ACCESS_HEADER_NAME)
  if (headerToken?.trim()) return headerToken.trim()

  const cookieToken = cookieStore.get(CF_ACCESS_COOKIE_NAME)?.value
  if (!cookieToken?.trim()) return null
  try {
    return decodeURIComponent(cookieToken.trim())
  } catch {
    return cookieToken.trim()
  }
}

export async function getCurrentUserWithReason(): Promise<AuthResult> {
  try {
    const env = await getEnv()
    const headerStore = await headers()
    const cookieStore = await cookies()
    const teamDomain = env.CF_ACCESS_TEAM_DOMAIN?.trim()
    const expectedAud = env.CF_ACCESS_AUD?.trim()

    if (teamDomain && expectedAud) {
      const token = readAccessToken(headerStore, cookieStore)
      if (!token) {
        return { user: null, reason: 'missing_token' }
      }

      const { payload, reason } = await verifyAccessJwt(token, teamDomain, expectedAud)
      if (!payload) {
        console.error('[auth] Access JWT verification failed:', reason)
        return { user: null, reason: reason ?? 'verify_failed' }
      }

      const email = payload.email?.trim().toLowerCase()
      if (!email) {
        console.error('[auth] Access JWT missing email claim')
        return { user: null, reason: 'missing_email' }
      }

      const user = await upsertAccessUser({ email, fullName: payload.name ?? null })
      return { user }
    }

    // Local development fallback only when Cloudflare Access is not configured
    if (process.env.NODE_ENV !== 'production') {
      const devEmail =
        headerStore.get('cf-access-authenticated-user-email') ||
        env.DEV_USER_EMAIL ||
        process.env.DEV_USER_EMAIL
      if (devEmail) {
        const user = await upsertAccessUser({ email: devEmail })
        return { user }
      }
    }

    return { user: null, reason: 'access_not_configured' }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[auth] getCurrentUser error:', msg)
    return { user: null, reason: `error:${msg.slice(0, 120)}` }
  }
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const { user } = await getCurrentUserWithReason()
  return user
}
