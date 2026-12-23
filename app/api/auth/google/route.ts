import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { getEnv } from '@/lib/cloudflare'

const OAUTH_STATE_COOKIE = 'openform_oauth_state'

export async function GET(request: NextRequest) {
  const env = await getEnv()
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return NextResponse.redirect(new URL('/login?error=google_not_configured', request.url))
  }

  const state = crypto.randomUUID()
  const cookieStore = await cookies()
  cookieStore.set(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 600,
  })

  const redirectUri = `${new URL(request.url).origin}/auth/callback`
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  })

  return NextResponse.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`)
}
