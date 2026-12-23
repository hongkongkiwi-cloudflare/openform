import type { D1Database, R2Bucket, Fetcher } from '@cloudflare/workers-types'

declare global {
  interface CloudflareEnv {
    DB: D1Database
    UPLOADS: R2Bucket
    ASSETS: Fetcher
    WORKER_SELF_REFERENCE: Fetcher
    R2_PUBLIC_URL?: string
    GOOGLE_CLIENT_ID?: string
    GOOGLE_CLIENT_SECRET?: string
  }
}

export {}
