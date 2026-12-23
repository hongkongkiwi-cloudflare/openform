import { notFound } from 'next/navigation'
import { getPublishedFormBySlug } from '@/lib/db'
import { FormPlayer } from '@/components/form-player/form-player'

export const dynamic = 'force-dynamic'

interface FormPageProps {
  params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: FormPageProps) {
  const { slug } = await params
  const form = await getPublishedFormBySlug(slug)

  if (!form) {
    return { title: 'Form Not Found - OpenForm' }
  }

  return {
    title: `${form.title} - OpenForm`,
    description: form.description || 'Fill out this form on OpenForm',
  }
}

export default async function FormPage({ params }: FormPageProps) {
  const { slug } = await params
  const form = await getPublishedFormBySlug(slug)

  if (!form) {
    notFound()
  }

  return <FormPlayer form={form} />
}
