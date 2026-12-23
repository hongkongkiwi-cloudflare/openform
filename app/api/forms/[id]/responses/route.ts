import { NextRequest, NextResponse } from 'next/server'
import { createFormResponse } from '@/lib/db'
import type { Json } from '@/lib/database.types'

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params
    const body = (await request.json()) as { answers?: Record<string, Json> }

    if (!body.answers || typeof body.answers !== 'object' || Array.isArray(body.answers)) {
      return NextResponse.json({ error: 'Invalid answers payload' }, { status: 400 })
    }

    const result = await createFormResponse(id, body.answers)
    if (!result) {
      return NextResponse.json(
        { error: 'Form not found or not accepting responses' },
        { status: 404 }
      )
    }

    return NextResponse.json({ id: result.id }, { status: 201 })
  } catch (error) {
    console.error('Submit response error:', error)
    return NextResponse.json({ error: 'Failed to submit response' }, { status: 500 })
  }
}
