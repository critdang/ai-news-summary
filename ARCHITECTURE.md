# Architecture

This is the concise, current map of the implementation. For deployment steps,
see [`docs/PHASE4_DEPLOYMENT.md`](docs/PHASE4_DEPLOYMENT.md); for additional
security and domain notes, see [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Repository map

```text
src/app/                 Next.js pages, layouts, and API route handlers
src/app/api/             Auth, feed, article, settings, cron, and connector APIs
src/components/          Reader, layout, settings, auth, and UI components
src/lib/                 Prisma, auth, AI, RSS, connectors, validation, helpers
src/lib/connectors/      Connector types, registry, and GitHub implementation
prisma/schema.prisma     PostgreSQL data model
prisma/migrations/       Versioned SQL migrations
scripts/                 RSS ingestion and retention cleanup entry points
config/                  Example RSS source configuration
docs/                    Setup, operations, architecture, and phase records
.github/workflows/       CI verification workflow
public/                  Static assets, PWA icons, and service worker
```

The root is the Next.js application root. The main UI routes include `/`,
`/briefing`, `/settings`, `/discover/projects`, `/discover/connectors`, and
`/login`, `/register`, `/setup`.

## API groups

Authenticated application handlers use `src/lib/requestHistory.ts` to save
method, route template, outcome, status, duration and a short diagnostic message
in `ApiRequestHistory`. The history endpoint excludes itself. Authentication
handlers and unauthenticated calls are excluded. Ingestion records each feed and
the per-user job outcome through `requestHistoryStore.ts`, including scheduled
runs. Settings → Runs displays the latest 50 entries for the signed-in user.
History writes are best effort and do not block the underlying operation on
storage failure. Request bodies, query strings and headers are not stored.

- **Authentication/setup:** `/api/auth/*`, `/api/auth/register`, `/api/setup`
- **Reader data:** `/api/articles/*`, `/api/sources/*`, `/api/source-library/*`, `/api/categories/*`,
  `/api/preferences`, `/api/runs`, `/api/health`
- **On-demand work:** `/api/briefing`, `/api/chat`, `/api/ingestion/refresh`,
  `/api/provider-credentials`
- **Projects/connectors:** `/api/connectors/*`, `/api/projects`
- **GitHub Trending RSS:** `/api/projects/trending/*`
- **Scheduled jobs:** `/api/cron/ingest`, `/api/cron/cleanup`

## Components and boundaries

- **UI:** Next.js App Router pages and React components. User-facing data
  access is through server API routes.
- **Authentication/API:** `src/auth.ts` configures NextAuth credentials and
  JWT sessions. Most data APIs call `authenticatedUser()` and constrain
  database reads/writes by `userId`. Setup is available only before the first
  account exists.
- **Persistence:** `src/lib/prisma.ts` creates Prisma with the PostgreSQL
  adapter and `DATABASE_URL`. The Prisma schema has no configured RLS; access
  isolation is implemented in server-side application queries.
- **RSS ingestion:** `scripts/ingest.ts` is used by both the local CLI and
  `/api/cron/ingest`. It reads each user's sources/preferences, fetches feeds
  with bounded concurrency, reads active user subscriptions only, canonicalizes
  and deduplicates URLs within each source, stores
  metadata, bounded publisher excerpts, and optional featured-image URLs, and
  refreshes available RSS text, publication dates, images, and GitHub metadata
  for existing articles without replacing user notes, bookmarks, or saved AI
  summaries. It records run/feed-health results. Individual feed failures do
  not stop other feeds. Aborted feed requests receive one retry, and new run
  errors include the source name. This path does not call AI.
- **Australian News sources:** Ingestion ensures each user has SBS News, the
  Sydney Morning Herald, The Age, and 7NEWS under one category; Settings can
  add or organize the bundle immediately. Source setup recognizes canonical
  feed URL variants. Syndicated articles remain separate per source.
- **RSS source library:** `/api/source-library` combines built-in definitions
  with admin-added `RssLibrarySource` rows and returns subscription status
  scoped to the authenticated user. Only a current database admin may add a
  shared entry. `/api/source-library/[id]` activates or deactivates only that
  user's Source row. Inactive sources are excluded from future ingestion and
  feed health but their articles remain in the account.
- **Article content:** `/api/articles/[id]/content` authenticates and scopes
  lookups to the current user, then uses the SSRF-safe scraper for publisher
  content and a bounded list of URL-validated images from the cleaned article
  body. The reader automatically loads content for missing or short RSS
  previews, but does not display raw publisher HTML; fetched text is not
  persisted. An explicit AI action can generate a bounded, non-verbatim
  detailed overview, save it with its validated relevant publisher-image
  metadata, and return the saved result on later requests. For GitHub repository
  articles the endpoint also returns a bounded README overview split into
  purpose, capabilities, and operation, excluding setup sections; the reader
  uses the RSS description as a visible fallback when a README overview is
  unavailable.
- **GitHub Blog:** Scheduled ingestion ensures one canonical per-user source
  exists; section RSS aliases normalize to that same feed. The reader filters
  its articles into topic views using permalink paths, so articles stay stored
  once under the canonical source.
- **Retention:** `scripts/cleanup.ts` is used by local cleanup and
  `/api/cron/cleanup`. The Cron route applies cleanup; local invocation previews
  unless `--apply` is passed. Eligibility preserves bookmarks and notes.
- **AI:** `src/lib/aiProvider.ts` provides Gemini, Groq, and mock modes with
  validated summary output, timeouts, bounded retries, and provider fallback.
  Article summaries are generated on request using bounded full publisher text
  when the reader has it; source text is not persisted, and saved summaries can
  be explicitly regenerated. A separate detailed-story mode uses up to 30,000
  characters and saves a paraphrased overview plus URL-validated relevant image
  metadata in nullable article fields without changing the existing summary.
  Later requests return this cached result unless regeneration is explicit.
  The briefing API performs bounded on-demand work.
  `/api/chat` accepts a bounded
  conversation, retrieves up to 20 relevant user-owned articles from the last
  seven days (or 24 hours for questions about daily news). It reserves room for
  alternate publisher accounts. Story-focused chat includes matching coverage
  of the selected story. Chat transcripts
  are held in page memory only and are not persisted. Providers return a
  validated Markdown answer with three follow-up questions; Markdown is
  sanitized before display, and suggestions submit through the same chat flow.
  Credentials are not returned to the UI.
- **Connectors/Projects:** `src/lib/connectors/registry.ts` registers the
  GitHub public repository connector. Connector config and sync APIs validate
  user ownership. `/api/projects/trending` reads a fixed upstream RSS service
  on demand; those live results are not persisted. Projects and daily metrics
  are separate from `Article`.

## Data model

The primary Prisma models are:

- `User`, `UserPreference`
- `Category`, `Source`, `Article`
- `RssLibrarySource` (shared catalog entries added by admins)
- `IngestionRun`, `FeedHealth`
- `ConnectorConfig`, `ConnectorSyncRun`
- `Project`, `ProjectMetricSnapshot`

`Article` is unique by `(sourceId, canonicalUrl)`. `Source.libraryId` links an
optional user-owned source row to a stable catalog entry ID;
`Source.isActive` controls ingestion without deleting saved articles. Sources,
categories, preferences, and runs can be scoped to a user; project/connector
records have explicit user ownership. `Project` has a unique
`(connectorConfigId, externalId)` key and snapshots are unique by
`(projectId, capturedAt)`.

## Main data flows

1. **Reader:** browser UI → authenticated Next.js API → Prisma → PostgreSQL.
   `storyGrouping.ts` groups matching URLs or normalized headlines within
   48 hours across publishers before pagination. Each publisher retains its
   own article, bookmark and notes. Briefings use the same grouping.
   Publication sorting places undated articles after dated articles, with
   GitHub update and received dates used to order undated entries. Mobile
   category filters expand on demand alongside search and sorting. Bookmark
   filters and labeled paging controls remain visible. Summary status filtering
   remains available through the articles API.
   Article, source, category, preference, bookmark, health, and run APIs are
   under `src/app/api/`.
2. **Scheduled RSS:** Vercel Cron invokes `/api/cron/ingest` at 07:00 UTC. The
   route checks `CRON_SECRET` authorization and calls `runIngestion()`. Saved
   user frequency settings prevent too-frequent scheduled work; manual refresh
   is separate. Feed URLs are fetched by the SSRF-hardened RSS parser and
   persisted as pending article metadata.
3. **Article summary:** authenticated summary API loads an article owned by
   the session user, calls the configured provider, validates the response,
   then stores summary, relevance, tags, and processing state.
4. **Briefing:** `/api/briefing` accepts bounded time/category selections or a
   URL. The UI uses saved articles by default and can optionally refresh selected
   feeds first. It queries matching active-feed articles (using RSS
   publication, GitHub update, or first-received dates), summarizes them in
   bounded AI batches of up to five, and returns results. Incomplete batch
   responses trigger provider fallback. Briefing history is not persisted.
5. **GitHub Projects:** authenticated connector sync → fixed GitHub REST
   Search API host → normalized public repository metadata → user-owned
   `Project` and UTC-dated metric snapshot records. `GITHUB_TOKEN` is optional
   and server-only. The separate `/api/projects/trending` route reads
   GitHub Trending RSS on demand and returns validated repository links without
   persisting them. The authenticated detail route exposes a bounded README
   overview, a representative image and GitHub metadata; the summary route
   generates a transient AI summary from that overview and feed description.
   Full setup instructions and code examples remain on GitHub.
6. **RSS library:** authenticated library request → built-in definitions,
   admin-added shared catalog rows, and the signed-in user's source rows.
   Admin additions validate public feed URLs. Subscribe creates or reactivates
   that user's source; unsubscribe deactivates it without deleting saved
   articles.
7. **Cleanup:** Vercel Cron invokes `/api/cron/cleanup` at 08:30 UTC. It
   removes eligible expired rows according to per-user retention preferences,
   excluding bookmarked articles and articles with notes.
8. **AI chat:** `/chat` sends a bounded conversation to `/api/chat`. General
   chat gets recent feed context scoped to the session user; story chat uses
   only its selected, user-owned article. Both call the configured
   Gemini/Groq/mock provider.

## Important safeguards

- RSS fetching uses URL validation and `safeFetchText`, which resolves public
  DNS addresses, pins the connection, revalidates redirects, applies timeouts,
  and caps response size.
- Library subscriptions are user-scoped; unsubscribing does not remove shared
  catalog definitions or another user's subscription, and retains saved
  articles.
- Shared catalog additions are admin-only and reject private/internal or
  credential-bearing URLs; actual fetching still uses the SSRF-hardened RSS
  parser.
- Chat prompts treat feed titles and article text as untrusted data and limit
  conversation length and retrieved context.
- The scheduled routes are protected by `CRON_SECRET`; user data APIs use
  session authentication and per-user query constraints.
- Provider keys saved in preferences are encrypted server-side. Keep
  `AUTH_SECRET` stable to retain the ability to decrypt them.
- Use versioned Prisma migrations. Migration connection configuration prefers
  `DIRECT_URL`, falling back to `DATABASE_URL`.

## Deployment notes and boundaries

`vercel.json` is the current source for the two Cron schedules. GitHub Actions
is used for CI only; older phase notes that describe scheduled GitHub Actions
are historical. Dockerfile/Compose artifacts are present, but their continued
support and the Compose Redis service's role in the current app are unverified.

The implemented connector is public GitHub repository search; a separate
on-demand view reads public repositories from
[GitHub Trending RSS](https://mshibanami.github.io/GitHubTrendingRSS/).
Trending entries are not persisted. Releases, generic JSON/REST connectors,
private repository access, and scheduled project sync are not implemented.
Briefings are on demand and are not archived.
