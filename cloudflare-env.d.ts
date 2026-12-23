import type { D1Database, R2Bucket, Fetcher } from '@cloudflare/workers-types'

declare global {
  interface CloudflareEnv {
    DB: D1Database
    UPLOADS: R2Bucket
    ASSETS: Fetcher
    WORKER_SELF_REFERENCE: Fetcher
    R2_PUBLIC_URL?: string
    CF_ACCESS_TEAM_DOMAIN?: string
    CF_ACCESS_AUD?: string
    DEV_USER_EMAIL?: string
  }
}

export {}
