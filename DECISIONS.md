# Technical Decisions

This file records choices supported by the current code, repository guidance,
and history. Alternatives or original rationale are marked unknown rather than
inferred. Revisit the decisions marked **Discuss before changing** with the
project owner before introducing an incompatible design.

## Current decisions

### Store operational request history with Prisma

Use the existing PostgreSQL database and a shared history module. This avoids
introducing a separate logging service. History is best effort and excludes
request payloads. See `ARCHITECTURE.md` for coverage.

### Next.js App Router with server-side APIs

- **Choice:** Next.js 16 App Router for UI and API routes, with server-side
  database/provider access.
- **Evidence:** `src/app/`, `src/app/api/`, `package.json`, and the README.
- **Why:** The project is documented for Vercel deployment and server-side
  handling of credentials. Any additional original rationale is unknown.
- **Alternatives considered:** Not recorded.
- **Discuss before changing:** Framework/runtime or moving secrets/database
  access into browser code.

### PostgreSQL through Prisma

- **Choice:** PostgreSQL, documented deployment on Supabase, Prisma 7 with the
  PostgreSQL driver adapter and versioned migrations.
- **Evidence:** `prisma/schema.prisma`, `prisma/migrations/`,
  `src/lib/prisma.ts`, and `prisma/prisma.config.ts`.
- **Why:** Supabase PostgreSQL is the documented system of record. The original
  tradeoff analysis is not recorded.
- **Alternatives considered:** Not recorded.
- **Discuss before changing:** Database engine, persistence model, or migration
  strategy. Always review production data impact first.

### Vercel Cron for scheduled ingestion and cleanup

- **Choice:** `/api/cron/ingest` at 07:00 UTC and `/api/cron/cleanup` at
  08:30 UTC, as configured in `vercel.json`; both require Cron authorization.
- **Evidence:** `vercel.json`, the route handlers, and deployment docs.
  GitHub Actions currently contains CI verification, not ingestion/cleanup
  schedules.
- **Why:** Matches the current Vercel deployment path; historical phase notes
  describe an earlier GitHub Actions plan.
- **Alternatives considered:** GitHub Actions appears in earlier plans but is
  not the current scheduled implementation.
- **Discuss before changing:** Scheduling platform, cadence, or adding an
  always-on worker.

### Keep ingestion separate from AI summarization

- **Choice:** RSS ingestion stores bounded, canonicalized metadata without
  waiting on AI. Article summaries and briefings call AI on demand.
- **Evidence:** `scripts/ingest.ts`, article summary and briefing routes,
  `README.md`, and tests.
- **Why:** Feed capture can complete independently of provider availability;
  original decision discussion is not recorded.
- **Alternatives considered:** Earlier phase plans include AI work during
  ingestion; that is not the current flow.
- **Discuss before changing:** Reintroducing AI as a prerequisite to storing
  RSS articles or changing the persisted article lifecycle.

### Cache detailed article overviews, not publisher text

- **Choice:** Generate a longer, paraphrased article overview only after an
  explicit reader action. Save the overview and its URL-validated relevant
  image metadata separately from the concise AI explanation; do not persist
  fetched publisher text. Return the saved result on later requests and only
  regenerate it after an explicit reader action.
- **Evidence:** Article content and summary routes, reader UI, and project
  memory documentation.
- **Why:** Avoid presenting confusing publisher-page markup as an article,
  preserve the existing saved explanation, and avoid repeating AI usage while
  still not storing publisher text.
- **Alternatives considered:** Replacing or overwriting the existing saved
  explanation, showing the raw publisher page, or re-generating the overview
  every time it is opened.
- **Discuss before changing:** Persisting fetched publisher text or replacing
  the concise explanation with the detailed view.

### User isolation through authenticated API queries

- **Choice:** NextAuth credentials/JWT sessions; server APIs enforce ownership
  using `userId`. Supabase RLS policies are not configured.
- **Evidence:** `src/auth.ts`, `src/lib/api-auth.ts`, route handlers, and schema.
- **Why:** Current app-managed authentication and ownership checks are in use;
  why RLS was not enabled is unknown.
- **Alternatives considered:** Supabase Auth/RLS rationale is not recorded.
- **Discuss before changing:** Authentication provider, ownership model, or
  database access boundary. Do not assume RLS exists.

### Separate GitHub Projects from news Articles

- **Choice:** Store public repository search results in `Project`, with
  `ConnectorConfig`, `ConnectorSyncRun`, and dated metric snapshots; do not
  place them in News Feed or Daily Briefing.
- **Evidence:** Prisma schema, connector registry, project APIs, README, and
  architecture docs.
- **Why:** Projects have different identity and historical metrics from RSS
  articles; explicit original tradeoff analysis is not recorded.
- **Alternatives considered:** Treating connector results as articles is not
  implemented and no evaluation is recorded.
- **Discuss before changing:** Merging these data domains or introducing
  arbitrary user-defined connector code/endpoints.

### Shared RSS catalog with per-user subscriptions

- **Choice:** Keep initial curated feeds as code definitions and store
  administrator-added feeds in a shared `RssLibrarySource` table. Represent
  each user's subscription as a separate user-owned `Source` row. Removing a
  catalog feed deactivates only that user's row; ingestion stops, but saved
  articles remain available.
- **Evidence:** `src/lib/rssSourceLibrary.ts`, the source-library API routes,
  `RssLibrarySource` and `Source` in `prisma/schema.prisma`, and the ingestion
  worker.
- **Why:** Reuse the existing per-user RSS ingestion model while preventing
  one user's subscription changes from affecting another user or deleting
  saved articles. Restrict global catalog edits to administrators.
- **Alternatives considered:** Allowing every user to edit the shared catalog
  or maintaining separate private catalogs.
- **Discuss before changing:** Allowing non-admin global additions or deleting
  saved article history when unsubscribing.

### Keep AI chat grounded in saved feeds without storing transcripts

- **Choice:** General `/chat` answers from up to 20 relevant user-owned feed
  articles within seven days (or 24 hours for daily-news questions). When
  launched for a story, chat uses that article and matching publisher coverage.
  Conversation state stays in the page and is not stored in PostgreSQL.
- **Evidence:** `/api/chat`, `src/app/chat/`, and the Prisma schema.
- **Why:** Reuse the configured AI providers and saved feed data without
  introducing a new service, database migration, or transcript-retention
  policy.
- **Alternatives considered:** Persisted chat history is not implemented.
- **Discuss before changing:** Persisting conversations or fetching arbitrary
  external sources as part of chat.

### Preserve user data during retention cleanup

- **Choice:** 45-day default, valid range 30–60 days; cleanup excludes
  bookmarked articles and articles with notes.
- **Evidence:** `src/lib/retention.ts`, preferences schema, cleanup worker, and
  tests.
- **Why:** Explicit project data-retention requirements.
- **Alternatives considered:** None recorded.
- **Discuss before changing:** Retention defaults/range or deletion predicates.

### Encrypt saved provider credentials server-side

- **Choice:** AES-256-GCM encryption with a derived key based on stable
  `AUTH_SECRET` (legacy `NEXTAUTH_SECRET` fallback).
- **Evidence:** `src/lib/providerCredentialCrypto.ts`, credential APIs, and
  deployment docs.
- **Why:** Keep user provider keys out of browser responses and encrypted at
  rest. The derivation and cipher are concrete code choices; alternatives are
  not recorded.
- **Discuss before changing:** Key derivation, encryption format, secret
  rotation, or compatibility with existing stored credentials.

## Unverified decisions and deployment facts

- Whether production is Vercel, Docker, or both, and whether the Docker Compose
  Redis service is still required.
- Whether any live database has applied the full migration history.
- Whether Supabase backups/RLS policies are configured outside this repository.
- See [`TASKS.md`](TASKS.md) for implementation gaps and current verification
  limits.
