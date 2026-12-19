# Project Context

## Purpose

FastNews (repository: `ai-news-summary`) is a personal, multi-user news reader
for software engineering, AI/LLMs, data science, 3D printing, CAD, and maker
projects. It began from the MIT-licensed Feed2040 reader; see
[`README.md`](README.md) and [`docs/REFERENCE_REPOSITORIES.md`](docs/REFERENCE_REPOSITORIES.md)
for provenance.

## Current features

- Credentials-based account setup, login, registration, and per-user feeds,
  categories, preferences, and ingestion history.
- RSS/Atom source management, a three-panel article reader, search/filtering,
  bookmarks/notes, keyboard navigation, feed health, and run diagnostics.
- Settings → Runs also shows recent authenticated API outcomes and per-feed
  ingestion diagnostics. See `ARCHITECTURE.md` for coverage.
- Ingestion adds SBS News, the Sydney Morning Herald, The Age, and 7NEWS under
  an Australian News category; Settings can add or organize the bundle sooner.
  Each feed retains its own article records. The reader groups matching
  headlines or URLs and shows the contributing publishers together.
- RSS ingestion stores article metadata, publisher excerpts, and an optional
  featured-image URL; the reader presents image-led cards and automatically
  fetches readable publisher text when an article has a missing or short RSS preview.
  Raw publisher HTML is not shown in the reader, and fetched text is not
  persisted. The concise AI explanation and the separate, longer, non-verbatim
  story overview are generated on request and saved to the article; the detailed
  overview is stored with its validated relevant publisher images when
  available. Either result can be explicitly regenerated, and the detailed
  overview does not replace the concise explanation. Daily
  Briefing is generated on request for saved-feed articles matching the selected
  time/category range, with an optional feed refresh (or a submitted article URL).
  Briefings are not archived.
- Settings for a separate system language (English by default) for the UI and AI
  chat, summary language, AI provider/model and credentials, retention,
  ingestion frequency/budget, and GitHub RSS enrichment.
- AI chat answers questions about recent saved-feed news and can include a
  selected article as context. It uses the configured Gemini/Groq provider,
  renders Markdown tables, and offers clickable follow-up questions; conversation
  transcripts are not persisted.
- Discover → Projects searches public GitHub repositories and stores project
  metadata and daily star/fork snapshots, and can display live daily, weekly,
  or monthly GitHub Trending RSS entries separately from news articles. Each
  entry opens a detail modal with a bounded README overview, a centered README
  image (or owner-avatar fallback), prominent stars/forks, GitHub metadata, and
  an on-demand AI summary; neither the entry nor summary is saved. Setup
  instructions and code examples remain on GitHub. Its RSS Library combines
  built-in feeds with shared entries added by admins; subscriptions are
  user-specific, and unsubscribing stops future ingestion while retaining
  that user's saved articles.
- Vercel Cron routes run scheduled ingestion and retention cleanup.

## Technology

- Next.js 16 App Router, React 19, TypeScript (strict mode), Tailwind CSS.
- PostgreSQL (documented deployment uses Supabase) through Prisma 7 and
  `@prisma/adapter-pg`.
- NextAuth credentials provider with JWT sessions; password hashes use
  `bcryptjs`.
- Gemini and Groq through `src/lib/aiProvider.ts`, with deterministic mock
  mode. Tests use Jest; ESLint handles linting; GitHub Actions currently runs
  CI verification.
- Vercel deployment and Cron are the documented primary hosted path. Docker
  files also exist; the support status of the Docker Compose Redis service is
  unverified.

## Requirements and constraints

- Keep database and provider credentials server-side. Per-user provider keys
  are encrypted at rest using AES-256-GCM and a key derived from the stable
  `AUTH_SECRET` (legacy `NEXTAUTH_SECRET` is also supported).
- Authenticate API access and scope user-owned data to the session user.
  Supabase RLS policies are not configured; do not assume database-level RLS.
- Validate external URLs and keep RSS/article fetching SSRF-resistant. Treat
  feed and article content as untrusted.
- Ingestion must be bounded and idempotent. Do not make AI calls a prerequisite
  for persisting RSS metadata.
- Retention defaults to 45 days, supports 30–60 days, and preserves bookmarked
  articles and articles with notes.
- Use reviewed, version-controlled Prisma migrations. Never apply destructive
  changes to a persistent database without understanding their impact.
- Do not add a new paid service, always-on service, or core architecture
  dependency without a clear need and approval.

## Unknown or unverified

- Whether the tracked migrations have been applied to any live Supabase
  database, and the state of production backups, deployment secrets, or Cron.
- Whether the Docker Compose stack is a supported deployment target; its
  current file includes local PostgreSQL and Redis services.
- No authoritative bug tracker or confirmed current bug list was established
  while preparing this context. See [`TASKS.md`](TASKS.md) for known gaps and
  the working-tree status at capture time.

## Further reading

- Setup and user behavior: [`README.md`](README.md)
- Current component boundaries and data flow: [`ARCHITECTURE.md`](ARCHITECTURE.md)
- Operational and deployment detail: [`docs/PHASE4_DEPLOYMENT.md`](docs/PHASE4_DEPLOYMENT.md)
- Detailed architecture and security notes: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
