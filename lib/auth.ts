import { cookies } from 'next/headers'
import { getEnv } from './cloudflare'

export const SESSION_COOKIE_NAME = 'openform_session'
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 days
const PBKDF2_ITERATIONS = 100_000

export interface AuthUser {
  id: string
  email: string
  full_name: string | null
  avatar_url: string | null
  created_at: string
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function fromHex(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16)
  }
  return bytes
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i]
  }
  return diff === 0
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  )
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    key,
    256
  )
  return `pbkdf2:${PBKDF2_ITERATIONS}:${toHex(salt)}:${toHex(new Uint8Array(bits))}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(':')
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false
  const iterations = parseInt(parts[1], 10)
  const salt = fromHex(parts[2])
  const expected = fromHex(parts[3])
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  )
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    key,
    256
  )
  return timingSafeEqual(new Uint8Array(bits), expected)
}

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return toHex(new Uint8Array(digest))
}

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const env = await getEnv()
  const rawBytes = crypto.getRandomValues(new Uint8Array(32))
  const token = toHex(rawBytes)
  const tokenHash = await hashToken(token)
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS)

  await env.DB.prepare(
    'INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)'
  )
    .bind(crypto.randomUUID(), userId, tokenHash, expiresAt.toISOString())
    .run()

  return { token, expiresAt }
}

export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: expiresAt,
  })
}

export async function clearSession(): Promise<void> {
  const cookieStore = await cookies()
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value
  if (token) {
    try {
      const env = await getEnv()
      const tokenHash = await hashToken(token)
      await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run()
    } catch {
      // Ignore DB cleanup errors on logout
    }
  }
  cookieStore.delete(SESSION_COOKIE_NAME)
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value
    if (!token) return null

    const env = await getEnv()
    const tokenHash = await hashToken(token)
    const now = new Date().toISOString()

    const row = await env.DB.prepare(
      `SELECT u.id, u.email, u.full_name, u.avatar_url, u.created_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?
       LIMIT 1`
    )
      .bind(tokenHash, now)
      .first<AuthUser>()

    return row ?? null
  } catch {
    return null
  }
}

export async function upsertOAuthUser(params: {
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
    const fullName = params.fullName ?? existing.full_name
    const avatarUrl = params.avatarUrl ?? existing.avatar_url
    await env.DB.prepare(
      'UPDATE users SET full_name = ?, avatar_url = ?, updated_at = ? WHERE id = ?'
    )
      .bind(fullName, avatarUrl, now, existing.id)
      .run()
    return { ...existing, full_name: fullName, avatar_url: avatarUrl }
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
