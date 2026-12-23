import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Shield } from 'lucide-react'
import { getCurrentUserWithReason, isAccessConfigured } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Logo } from '@/components/ui/logo'

export const dynamic = 'force-dynamic'

export default async function LoginPage() {
  const { user, reason } = await getCurrentUserWithReason()
  if (user) {
    redirect('/dashboard')
  }

  const configured = await isAccessConfigured()

  return (
    <div className="min-h-dvh flex items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-6">
            <Logo href="/" size="lg" />
          </div>
          <h1 className="text-xl font-semibold text-slate-900">
            Sign in with Cloudflare Access
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Authentication is managed by Cloudflare Zero Trust.
          </p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm p-6 sm:p-8 border border-slate-200 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-full bg-blue-50 ring-1 ring-blue-100 flex items-center justify-center">
            <Shield className="w-6 h-6 text-blue-600" />
          </div>

          {configured ? (
            <>
              <p className="text-sm text-slate-600">
                Continue to authenticate through your Cloudflare Access policy.
              </p>
              {reason && reason !== 'missing_token' && (
                <p className="text-xs font-mono text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-3 py-2 break-all">
                  Access verification status: {reason}
                </p>
              )}
              <Button
                asChild
                className="w-full h-11 font-medium bg-blue-600 hover:bg-blue-700 shadow-sm"
              >
                <a href="/dashboard">Continue to Dashboard</a>
              </Button>
            </>
          ) : (
            <p className="text-sm text-slate-600">
              Cloudflare Access is not yet configured for this deployment. Set{' '}
              <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                CF_ACCESS_TEAM_DOMAIN
              </code>{' '}
              and{' '}
              <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                CF_ACCESS_AUD
              </code>{' '}
              and protect{' '}
              <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                /dashboard
              </code>
              ,{' '}
              <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                /forms/*
              </code>
              , and{' '}
              <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                /settings
              </code>{' '}
              in Cloudflare Zero Trust.
            </p>
          )}

          <Button asChild variant="outline" className="w-full h-11">
            <Link href="/">Back to Home</Link>
          </Button>
        </div>
      </div>
    </div>
  )
}
