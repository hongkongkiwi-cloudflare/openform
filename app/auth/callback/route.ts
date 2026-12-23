import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { getEnv } from '@/lib/cloudflare'
import { createSession, setSessionCookie, upsertOAuthUser } from '@/lib/auth'

const OAUTH_STATE_COOKIE = 'openform_oauth_state'

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const state = searchParams.get('state')

  const cookieStore = await cookies()
  const storedState = cookieStore.get(OAUTH_STATE_COOKIE)?.value
  cookieStore.delete(OAUTH_STATE_COOKIE)

  if (!code || !state || !storedState || state !== storedState) {
    return NextResponse.redirect(`${origin}/login?error=auth_callback_error`)
  }

  try {
    const env = await getEnv()
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      return NextResponse.redirect(`${origin}/login?error=google_not_configured`)
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: `${origin}/auth/callback`,
        grant_type: 'authorization_code',
      }),
    })

    if (!tokenRes.ok) {
      return NextResponse.redirect(`${origin}/login?error=auth_callback_error`)
    }

    const tokenData = (await tokenRes.json()) as { access_token?: string }
    if (!tokenData.access_token) {
      return NextResponse.redirect(`${origin}/login?error=auth_callback_error`)
    }

    const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    })
    if (!profileRes.ok) {
      return NextResponse.redirect(`${origin}/login?error=auth_callback_error`)
    }

    const profile = (await profileRes.json()) as {
      email?: string
      name?: string
      picture?: string
    }
    if (!profile.email) {
      return NextResponse.redirect(`${origin}/login?error=auth_callback_error`)
    }

    const user = await upsertOAuthUser({
      email: profile.email,
      fullName: profile.name ?? null,
      avatarUrl: profile.picture ?? null,
    })

    const { token, expiresAt } = await createSession(user.id)
    await setSessionCookie(token, expiresAt)

    return NextResponse.redirect(`${origin}/dashboard`)
  } catch (error) {
    console.error('OAuth callback error:', error)
    return NextResponse.redirect(`${origin}/login?error=auth_callback_error`)
  }
}
