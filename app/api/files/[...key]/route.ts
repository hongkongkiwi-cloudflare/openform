import { NextRequest, NextResponse } from 'next/server'
import { getEnv } from '@/lib/cloudflare'

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ key: string[] }> }
) {
  try {
    const { key } = await context.params
    const objectKey = key.join('/')
    if (!objectKey || objectKey.includes('..') || !objectKey.startsWith('uploads/')) {
      return NextResponse.json({ error: 'Invalid file path' }, { status: 400 })
    }

    const env = await getEnv()
    const object = await env.UPLOADS.get(objectKey)
    if (!object) {
      return NextResponse.json({ error: 'File not found' }, { status: 404 })
    }

    const headers = new Headers()
    headers.set('Content-Type', object.httpMetadata?.contentType || 'application/octet-stream')
    headers.set('Cache-Control', 'public, max-age=31536000, immutable')
    headers.set('X-Content-Type-Options', 'nosniff')

    return new NextResponse(object.body as BodyInit, { headers })
  } catch (error) {
    console.error('File fetch error:', error)
    return NextResponse.json({ error: 'Failed to fetch file' }, { status: 500 })
  }
}
