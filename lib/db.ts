import { getEnv } from './cloudflare'
import type { Form, Response as FormResponse, QuestionConfig, FormStatus, ThemePreset, Json } from './database.types'

interface RawFormRow {
  id: string
  user_id: string
  title: string
  description: string | null
  slug: string
  status: FormStatus
  theme: ThemePreset
  questions: string
  thank_you_message: string
  created_at: string
  updated_at: string
}

interface RawResponseRow {
  id: string
  form_id: string
  answers: string
  submitted_at: string
}

function parseForm(row: RawFormRow): Form {
  let questions: QuestionConfig[] = []
  try {
    questions = JSON.parse(row.questions) as QuestionConfig[]
  } catch {
    questions = []
  }
  return {
    ...row,
    questions,
  }
}

function parseResponse(row: RawResponseRow): FormResponse {
  let answers: Record<string, Json> = {}
  try {
    answers = JSON.parse(row.answers) as Record<string, Json>
  } catch {
    answers = {}
  }
  return {
    ...row,
    answers,
  }
}

export async function listUserForms(userId: string): Promise<Form[]> {
  const env = await getEnv()
  const { results } = await env.DB.prepare(
    'SELECT * FROM forms WHERE user_id = ? ORDER BY updated_at DESC'
  )
    .bind(userId)
    .all<RawFormRow>()
  return results.map(parseForm)
}

export async function getResponseCountsForForms(formIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>()
  if (formIds.length === 0) return counts

  const env = await getEnv()
  const placeholders = formIds.map(() => '?').join(', ')
  const { results } = await env.DB.prepare(
    `SELECT form_id, COUNT(*) AS count FROM responses WHERE form_id IN (${placeholders}) GROUP BY form_id`
  )
    .bind(...formIds)
    .all<{ form_id: string; count: number }>()

  for (const row of results) {
    counts.set(row.form_id, Number(row.count))
  }
  return counts
}

export async function createForm(params: {
  id: string
  userId: string
  title?: string
  slug: string
  status?: FormStatus
  theme?: ThemePreset
  questions?: QuestionConfig[]
  thankYouMessage?: string
}): Promise<Form> {
  const env = await getEnv()
  const now = new Date().toISOString()
  const title = params.title ?? 'Untitled Form'
  const status = params.status ?? 'draft'
  const theme = params.theme ?? 'minimal'
  const questions = params.questions ?? []
  const thankYouMessage = params.thankYouMessage ?? 'Thank you for your response!'

  await env.DB.prepare(
    `INSERT INTO forms (id, user_id, title, description, slug, status, theme, questions, thank_you_message, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      params.id,
      params.userId,
      title,
      null,
      params.slug,
      status,
      theme,
      JSON.stringify(questions),
      thankYouMessage,
      now,
      now
    )
    .run()

  return {
    id: params.id,
    user_id: params.userId,
    title,
    description: null,
    slug: params.slug,
    status,
    theme,
    questions,
    thank_you_message: thankYouMessage,
    created_at: now,
    updated_at: now,
  }
}

export async function getUserFormById(formId: string, userId: string): Promise<Form | null> {
  const env = await getEnv()
  const row = await env.DB.prepare(
    'SELECT * FROM forms WHERE id = ? AND user_id = ? LIMIT 1'
  )
    .bind(formId, userId)
    .first<RawFormRow>()
  return row ? parseForm(row) : null
}

export async function getPublishedFormBySlug(slug: string): Promise<Form | null> {
  const env = await getEnv()
  const row = await env.DB.prepare(
    "SELECT * FROM forms WHERE slug = ? AND status = 'published' LIMIT 1"
  )
    .bind(slug)
    .first<RawFormRow>()
  return row ? parseForm(row) : null
}

export async function updateUserForm(
  formId: string,
  userId: string,
  updates: {
    title?: string
    description?: string | null
    slug?: string
    status?: FormStatus
    theme?: ThemePreset
    questions?: QuestionConfig[]
    thank_you_message?: string
  }
): Promise<{ updated: boolean; slugConflict?: boolean }> {
  const env = await getEnv()
  const existing = await getUserFormById(formId, userId)
  if (!existing) return { updated: false }

  const nextTitle = updates.title !== undefined ? updates.title : existing.title
  const nextDescription = updates.description !== undefined ? updates.description : existing.description
  const nextSlug = updates.slug !== undefined ? updates.slug : existing.slug
  const nextStatus = updates.status !== undefined ? updates.status : existing.status
  const nextTheme = updates.theme !== undefined ? updates.theme : existing.theme
  const nextQuestions = updates.questions !== undefined ? updates.questions : existing.questions
  const nextThankYou = updates.thank_you_message !== undefined ? updates.thank_you_message : existing.thank_you_message
  const now = new Date().toISOString()

  try {
    const res = await env.DB.prepare(
      `UPDATE forms
       SET title = ?, description = ?, slug = ?, status = ?, theme = ?, questions = ?, thank_you_message = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    )
      .bind(
        nextTitle,
        nextDescription,
        nextSlug,
        nextStatus,
        nextTheme,
        JSON.stringify(nextQuestions),
        nextThankYou,
        now,
        formId,
        userId
      )
      .run()

    return { updated: (res.meta?.changes ?? 0) > 0 }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    if (msg.includes('UNIQUE constraint failed')) {
      return { updated: false, slugConflict: true }
    }
    throw error
  }
}

export async function deleteUserForm(formId: string, userId: string): Promise<boolean> {
  const env = await getEnv()
  const res = await env.DB.prepare('DELETE FROM forms WHERE id = ? AND user_id = ?')
    .bind(formId, userId)
    .run()
  return (res.meta?.changes ?? 0) > 0
}

export async function listFormResponses(formId: string): Promise<FormResponse[]> {
  const env = await getEnv()
  const { results } = await env.DB.prepare(
    'SELECT * FROM responses WHERE form_id = ? ORDER BY submitted_at DESC'
  )
    .bind(formId)
    .all<RawResponseRow>()
  return results.map(parseResponse)
}

export async function createFormResponse(
  formId: string,
  answers: Record<string, Json>
): Promise<{ id: string } | null> {
  const env = await getEnv()
  // Only accept responses for published forms
  const publishedForm = await env.DB.prepare(
    "SELECT id FROM forms WHERE id = ? AND status = 'published' LIMIT 1"
  )
    .bind(formId)
    .first<{ id: string }>()

  if (!publishedForm) return null

  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await env.DB.prepare(
    'INSERT INTO responses (id, form_id, answers, submitted_at) VALUES (?, ?, ?, ?)'
  )
    .bind(id, formId, JSON.stringify(answers), now)
    .run()

  return { id }
}

export async function deleteUserResponse(responseId: string, userId: string): Promise<boolean> {
  const env = await getEnv()
  const res = await env.DB.prepare(
    `DELETE FROM responses
     WHERE id = ?
       AND EXISTS (SELECT 1 FROM forms WHERE forms.id = responses.form_id AND forms.user_id = ?)`
  )
    .bind(responseId, userId)
    .run()
  return (res.meta?.changes ?? 0) > 0
}
