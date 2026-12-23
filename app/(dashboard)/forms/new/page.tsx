import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth'
import { createForm } from '@/lib/db'

export const dynamic = 'force-dynamic'

function generateSlug(): string {
  const random = Math.random().toString(36).substring(2, 10)
  return `form-${random}`
}

export default async function NewFormPage() {
  const user = await getCurrentUser()
  if (!user) {
    redirect('/login')
  }

  const formId = crypto.randomUUID()
  const slug = generateSlug()

  try {
    await createForm({
      id: formId,
      userId: user.id,
      title: 'Untitled Form',
      slug,
      status: 'draft',
      theme: 'minimal',
      questions: [],
      thankYouMessage: 'Thank you for your response!',
    })
  } catch (error) {
    console.error('Error creating form:', error)
    redirect('/dashboard')
  }

  redirect(`/forms/${formId}/edit`)
}
