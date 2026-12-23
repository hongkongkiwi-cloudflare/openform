import { NextRequest, NextResponse } from 'next/server'
import { getEnv } from '@/lib/cloudflare'

const ALLOWED_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'application/pdf',
]

const MAX_SIZE = 10 * 1024 * 1024 // 10MB

export async function POST(request: NextRequest) {
  try {
    const env = await getEnv()
    if (!env.UPLOADS) {
      return NextResponse.json(
        { error: 'File storage is not configured.', configured: false },
        { status: 503 }
      )
    }

    const formData = await request.formData()
    const file = formData.get('file') as File | null

    if (!file) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 })
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json(
        { error: 'Invalid file type. Allowed: JPEG, PNG, GIF, WebP, PDF' },
        { status: 400 }
      )
    }

    if (file.size > MAX_SIZE) {
      return NextResponse.json(
        { error: 'File too large. Maximum size is 10MB' },
        { status: 400 }
      )
    }

    const timestamp = Date.now()
    const randomId = crypto.randomUUID().slice(0, 8)
    const sanitizedName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_')
    const key = `uploads/${timestamp}-${randomId}-${sanitizedName}`

    const arrayBuffer = await file.arrayBuffer()
    await env.UPLOADS.put(key, arrayBuffer, {
      httpMetadata: {
        contentType: file.type,
      },
    })

    const publicUrl = env.R2_PUBLIC_URL
      ? `${env.R2_PUBLIC_URL.replace(/\/$/, '')}/${key}`
      : `/api/files/${key}`

    return NextResponse.json({
      success: true,
      url: publicUrl,
      key,
      file: {
        name: file.name,
        type: file.type,
        size: file.size,
      },
    })
  } catch (error) {
    console.error('Upload error:', error)
    return NextResponse.json({ error: 'Failed to upload file' }, { status: 500 })
  }
}

export async function GET() {
  try {
    const env = await getEnv()
    return NextResponse.json({ configured: Boolean(env.UPLOADS) })
  } catch {
    return NextResponse.json({ configured: false })
  }
}
