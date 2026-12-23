import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/lib/auth'
import { deleteUserForm, updateUserForm } from '@/lib/db'
import type { FormStatus, QuestionConfig, ThemePreset } from '@/lib/database.types'

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser()
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { id } = await context.params
    const body = (await request.json()) as {
      title?: string
      description?: string | null
      slug?: string
      status?: FormStatus
      theme?: ThemePreset
      questions?: QuestionConfig[]
      thank_you_message?: string
    }

    if (body.slug !== undefined && !body.slug.trim()) {
      return NextResponse.json({ error: 'Form URL cannot be empty' }, { status: 400 })
    }

    const result = await updateUserForm(id, user.id, body)
    if (result.slugConflict) {
      return NextResponse.json(
        { error: 'That form URL is already taken', code: 'SLUG_CONFLICT' },
        { status: 409 }
      )
    }
    if (!result.updated) {
      return NextResponse.json({ error: 'Form not found' }, { status: 404 })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Update form error:', error)
    return NextResponse.json({ error: 'Failed to update form' }, { status: 500 })
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser()
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { id } = await context.params
    const deleted = await deleteUserForm(id, user.id)
    if (!deleted) {
      return NextResponse.json({ error: 'Form not found' }, { status: 404 })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Delete form error:', error)
    return NextResponse.json({ error: 'Failed to delete form' }, { status: 500 })
  }
}
