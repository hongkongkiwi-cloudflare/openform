# OpenForm

A beautiful, open-source TypeForm alternative. Create engaging forms with a one-question-at-a-time experience.

![OpenForm Logo](logo.jpg)

## Features

- **6 beautiful themes** - Midnight, Ocean, Sunset, Forest, Lavender, Minimal
- **Keyboard navigation** - Navigate with Enter, arrow keys, and scroll wheel
- **Mobile-first forms** - Responsive form-taking experience
- **Secure authentication** - Google OAuth and Magic Link
- **Response dashboard** - View, search, filter, and export to CSV
- **13 question types** - Text, multiple choice, rating, file upload, and more

## Question types

| Type | Description |
|------|-------------|
| Short text | Single line text input |
| Long text | Multi-line textarea |
| Dropdown | Select one option |
| Checkboxes | Select multiple options |
| Email | Email with validation |
| Phone | Phone number input |
| Number | Numeric input |
| Date | Date picker |
| Rating | Star rating (1-5) |
| Opinion scale | Numeric scale (1-10) |
| Yes/No | Binary choice |
| File upload | Images and PDFs |
| Website URL | URL with validation |

## Tech stack

- **Framework**: Next.js 16 (App Router) via `@opennextjs/cloudflare`
- **Compute**: Cloudflare Workers
- **Database**: Cloudflare D1 (SQLite)
- **Auth**: Cloudflare Access (Zero Trust JWT verification; shared internal workspace)
- **Styling**: Tailwind CSS + shadcn/ui
- **Animations**: Framer Motion
- **File storage**: Cloudflare R2 (native Worker binding)

## Getting started

### Prerequisites

- Node.js 20+
- A Cloudflare account (with Wrangler authenticated)

### 1. Clone and install

```bash
git clone https://github.com/hongkongkiwi-cloudflare/openform.git
cd openform
npm install
```

### 2. Provision Cloudflare resources

Create a D1 database and R2 bucket, then update `wrangler.jsonc` with your `database_id`:

```bash
npx wrangler d1 create openform-db
npx wrangler r2 bucket create openform-uploads
```

### 3. Apply D1 migrations

```bash
# Local development database
npm run db:migrate:local

# Remote production database
npm run db:migrate
```

### 4. Configure Cloudflare Access

In Cloudflare Zero Trust → **Access** → **Applications**, create a Self-Hosted application protecting your admin paths (keep `/f/*`, `/api/upload`, `/api/files/*`, and `/api/forms/*/responses` public if external respondents submit forms):

- Protected paths: `/`, `/login`, `/dashboard`, `/forms/*`, `/settings`
- Allow policy: add your internal team members' emails

Then set the Access team domain and Application Audience (AUD) tag as Worker secrets:

```bash
npx wrangler secret put CF_ACCESS_TEAM_DOMAIN
npx wrangler secret put CF_ACCESS_AUD
```

All authenticated Cloudflare Access members share the same workspace (forms & responses) while keeping individual Access identities. For local dev without Access, set `DEV_USER_EMAIL=you@example.com` in `.dev.vars`.

### 5. Local preview & deployment

```bash
# Local development
npm run dev

# Preview in Cloudflare Workers runtime
npm run preview

# Deploy to Cloudflare Workers
npm run deploy
```

## Project structure

```
openform/
├── app/
│   ├── (auth)/           # Auth pages (login)
│   ├── (dashboard)/      # Protected dashboard pages
│   │   ├── dashboard/    # Forms list
│   │   ├── forms/        # Form builder and responses
│   │   └── settings/     # User settings
│   ├── api/              # API routes
│   ├── auth/             # Auth callback
│   └── f/[slug]/         # Public form pages
├── components/
│   ├── dashboard/        # Dashboard components
│   ├── form-builder/     # Form builder components
│   ├── form-player/      # Form player components
│   ├── responses/        # Response dashboard
│   └── ui/               # shadcn/ui components
├── lib/
│   ├── supabase/         # Supabase clients
│   ├── database.types.ts # TypeScript types
│   ├── questions.ts      # Question type definitions
│   └── themes.ts         # Theme configurations
└── supabase/
    └── schema.sql        # Database schema
```

## License

MIT License - feel free to use this for any project.

## Contributing

Contributions are welcome. Please open an issue or pull request.
