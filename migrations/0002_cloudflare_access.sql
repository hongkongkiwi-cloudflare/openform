-- Remove legacy password/session auth table (auth now handled by Cloudflare Access)
DROP TABLE IF EXISTS sessions;
