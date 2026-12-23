import { notFound, redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth'
import { getUserFormById, listFormResponses } from '@/lib/db'
import { ResponsesDashboard } from '@/components/responses/responses-dashboard'

export const dynamic = 'force-dynamic'

interface ResponsesPageProps {
  params: Promise<{ id: string }>
}

export default async function ResponsesPage({ params }: ResponsesPageProps) {
  const { id } = await params
  const user = await getCurrentUser()

  if (!user) {
    redirect('/login')
  }

  const form = await getUserFormById(id, user.id)

  if (!form) {
    notFound()
  }

  const responses = await listFormResponses(id)

  return <ResponsesDashboard form={form} responses={responses} />
}
