import { NextRequest, NextResponse } from 'next/server'
import { getEnv } from '@/lib/cloudflare'
import { createSession, hashPassword, setSessionCookie, verifyPassword } from '@/lib/auth'

interface UserRow {
  id: string
  email: string
  password_hash: string | null
  full_name: string | null
  avatar_url: string | null
  created_at: string
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      email?: string
      password?: string
      fullName?: string
      mode?: 'login' | 'signup'
    }

    const email = body.email?.trim().toLowerCase()
    const password = body.password ?? ''
    const mode = body.mode ?? 'login'

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Please enter a valid email address' }, { status: 400 })
    }
    if (password.length < 8) {
      return NextResponse.json(
        { error: 'Password must be at least 8 characters' },
        { status: 400 }
      )
    }

    const env = await getEnv()
    const existing = await env.DB.prepare(
      'SELECT id, email, password_hash, full_name, avatar_url, created_at FROM users WHERE email = ? LIMIT 1'
    )
      .bind(email)
      .first<UserRow>()

    if (mode === 'signup') {
      if (existing) {
        return NextResponse.json(
          { error: 'An account with this email already exists. Please sign in.' },
          { status: 409 }
        )
      }

      const id = crypto.randomUUID()
      const passwordHash = await hashPassword(password)
      const now = new Date().toISOString()
      const fullName = body.fullName?.trim() || null

      await env.DB.prepare(
        'INSERT INTO users (id, email, password_hash, full_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
        .bind(id, email, passwordHash, fullName, now, now)
        .run()

      const { token, expiresAt } = await createSession(id)
      await setSessionCookie(token, expiresAt)

      return NextResponse.json({
        user: { id, email, full_name: fullName, avatar_url: null, created_at: now },
      })
    }

    // Login mode
    if (!existing) {
      return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 })
    }
    if (!existing.password_hash) {
      return NextResponse.json(
        { error: 'This account uses Google sign-in. Please continue with Google.' },
        { status: 401 }
      )
    }

    const valid = await verifyPassword(password, existing.password_hash)
    if (!valid) {
      return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 })
    }

    const { token, expiresAt } = await createSession(existing.id)
    await setSessionCookie(token, expiresAt)

    return NextResponse.json({
      user: {
        id: existing.id,
        email: existing.email,
        full_name: existing.full_name,
        avatar_url: existing.avatar_url,
        created_at: existing.created_at,
      },
    })
  } catch (error) {
    console.error('Auth error:', error)
    return NextResponse.json({ error: 'Authentication failed' }, { status: 500 })
  }
}
