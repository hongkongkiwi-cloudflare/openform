import { notFound, redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth'
import { getUserFormById } from '@/lib/db'
import { FormBuilder } from '@/components/form-builder/form-builder'

export const dynamic = 'force-dynamic'

interface EditFormPageProps {
  params: Promise<{ id: string }>
}

export default async function EditFormPage({ params }: EditFormPageProps) {
  const { id } = await params
  const user = await getCurrentUser()

  if (!user) {
    redirect('/login')
  }

  const form = await getUserFormById(id, user.id)

  if (!form) {
    notFound()
  }

  return <FormBuilder form={form} />
}
