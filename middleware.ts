import { NextResponse, type NextRequest } from 'next/server'
import { CF_ACCESS_COOKIE_NAME, CF_ACCESS_HEADER_NAME } from '@/lib/auth'

export function middleware(request: NextRequest) {
  const hasAccessToken = Boolean(
    request.headers.get(CF_ACCESS_HEADER_NAME) ||
      request.cookies.get(CF_ACCESS_COOKIE_NAME)?.value
  )
  const pathname = request.nextUrl.pathname

  const protectedRoutes = ['/dashboard', '/forms', '/settings']
  const isProtectedRoute = protectedRoutes.some((route) => pathname.startsWith(route))

  if (isProtectedRoute && !hasAccessToken && process.env.NODE_ENV === 'production') {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.searchParams.set('redirect', pathname)
    return NextResponse.redirect(url)
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
