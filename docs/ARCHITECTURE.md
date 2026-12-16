# Architecture Overview

## High‑Level Diagram
```mermaid
flowchart TD
    subgraph Frontend[Next.js UI (Vercel)]
        UI[News Feed, Discover Projects & Settings]
    end
    subgraph API[Serverless API (Vercel)]
        Handlers[API Route Handlers]
        Prisma[Prisma Client]
    end
    subgraph DB[Supabase PostgreSQL]
        Tables[Articles, RSS Sources, Users, Projects, Connector Configs, Snapshots, Runs]
    end
    subgraph Worker[Vercel Cron Worker]
        Ingest[Ingestion Script]
        Cleanup[Retention Script]
    end
    UI --> Handlers
    GitHub[GitHub REST Search API] --> Handlers
    TrendingRSS[GitHub Trending RSS] --> Handlers
    Handlers --> Prisma
    Prisma --> Tables
    Ingest --> Tables
    Cleanup --> Tables
    Handlers --> |on-demand calls| Gemini/Groq
    classDef cloud fill:#f0f9ff,stroke:#333,stroke-width:1px;
    class Frontend,API,Worker cloud;
```

## Data Flow
1. **User visits the Vercel‑hosted UI** → UI fetches articles via API routes (`/api/articles`).
2. **API routes** use Prisma to read/write Supabase tables. Authentication and
   user ownership are enforced in the server-side application; Supabase RLS
   policies are not configured.
   - On-demand article summaries and Daily Briefing generation use the same
     server-side Gemini/Groq provider wrapper and the saved provider/model
     preference; API keys are never returned to the browser.
3. **Vercel Cron** invokes the ingestion route at 07:00 UTC on the Hobby plan. Settings chooses a 12- or 24-hour minimum interval between scheduled runs; manual refresh bypasses that cadence:
   - Fetches RSS/Atom feeds through the SSRF-hardened fetcher and parses feed
     metadata and excerpts; it does not fetch full article pages.
   - Canonicalizes article URLs and checks the database's unique canonical URL
     constraint so reruns and concurrent inserts do not create duplicates.
   - Fetches feeds concurrently with a configured bound, then deduplicates
     candidates across all feeds using canonical URLs.
   - Persists new article metadata as pending. Ingestion does not make AI calls,
     so provider errors and quotas cannot block RSS article storage.
   - Records feed health and ingestion diagnostics.
4. **Retention job** (also a Vercel Cron route) deletes non‑bookmarked articles older than the configured retention window.
5. **AI Provider Wrapper** abstracts Gemini, Groq, and deterministic mock mode,
   handling timeouts, provider fallback, retry guidance, and exponential back‑off.

## Component Boundaries
| Component | Responsibility | Deployment | Key Tech |
|-----------|----------------|------------|----------|
| Frontend UI | Three-panel feed reader, on-demand summaries, briefing filters, settings | Vercel (static + serverless) | Next.js 16, React 19, Tailwind, shadcn/ui |
| API Handlers | CRUD for articles, sources, settings | Vercel serverless functions | Next.js API routes, Prisma |
| Database | Persistent storage | Supabase (managed PostgreSQL) | Prisma schema; multi-user records, application-level ownership checks, no RLS policies |
| Ingestion Worker | Scheduled RSS fetch, deduplication, article metadata storage | Vercel Cron (Node runtime) | Node/TS, rss-parser |
| Retention Job | Periodic cleanup of old, un‑bookmarked articles | Vercel Cron | Prisma, date‑fns |
| AI Provider Layer | Unified interface to Gemini, Groq, and mock mode | On-demand API routes | TypeScript, fetch, timeout/retry logic |
| Connector Registry | Versioned connector contract, validation and domain capabilities | Next.js server routes | TypeScript, Zod |
| GitHub connector | Bounded public repository discovery and normalization | Next.js server routes | GitHub REST Search API |
| GitHub Trending RSS | On-demand repository discovery, bounded README overview, repository metadata, and transient AI summaries | Authenticated Next.js routes | SSRF-hardened RSS parser, GitHub REST API, and existing AI provider abstraction |
| Project domain | Per-user current project state and daily star/fork snapshots | Supabase PostgreSQL | Prisma |

## Connector and domain boundaries
- `ConnectorConfig` stores user-owned criteria and flags; connector implementations are registered in code, not stored as executable user content.
- `Project` is a separate domain with a stable `(connectorConfigId, externalId)` key. Daily metrics are upserted by UTC date, preserving prior days.
- `/api/connectors` and `/api/projects` enforce session ownership. GitHub requests use a fixed HTTPS host, public-only query, bounded result count, a 10-second timeout, and one bounded retry for transient responses.
- A server-only `GITHUB_TOKEN` is optional and only increases the shared GitHub API quota. It is never sent to the browser.
- The Projects page also reads daily, weekly, or monthly feeds from [GitHub Trending RSS](https://mshibanami.github.io/GitHubTrendingRSS/). It validates the upstream manifest and repository links, fetches through the SSRF-hardened RSS parser, and does not persist the live entries.
- Trending cards use a representative README image with a GitHub owner-avatar fallback. The detail modal centers the image and presents stars/forks as prominent stats alongside language, topics, license, homepage, and update date. It extracts a bounded overview before setup/usage sections. AI summaries use only the overview and feed description with the user's configured provider and language; summaries are not persisted. Full setup instructions and code examples remain on GitHub.
- Generic JSON/REST connector, releases, scheduled project sync, and private repository access are not implemented. A future REST connector must add strict endpoint/SSRF validation, safe auth storage, mappings and pagination limits before enabling arbitrary endpoints.
- Existing RSS ingestion, Article persistence, temporary URL reading and RSS-only Daily Briefing remain independent of Projects.

## Security Boundaries
- **User preferences** (summary language, retention, ingestion interval and budget, AI provider and model) are editable in Settings and stored per user in Supabase. Gemini and Groq keys entered there are encrypted with AES-256-GCM before storage; the server derives the encryption key from `AUTH_SECRET`, which must be preserved across deploys and backups. Matching `.env` credentials remain available as deployment-level defaults and fallbacks.
- **Secrets** (`DATABASE_URL`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `CRON_SECRET`) are server-only Vercel environment variables and are never returned to the browser.
- **Authentication** uses server-side NextAuth credentials and per-user ownership checks on the implemented API routes. Supabase RLS policies are not configured; database access is mediated by the server-side Prisma connection.
- **Input validation**: RSS URLs are validated against a whitelist of `http/https` schemes, private‑IP blocks are blocked, and article content is sanitized before rendering.
- **Rate‑limit handling**: AI wrapper honors provider `Retry-After` guidance for 429 responses and applies bounded exponential backoff for transient server errors. RSS ingestion splits the configured total new-article budget across feeds.

---
*All architectural decisions reflect the constraints in the AGENTS.md and aim for a fully serverless, low‑cost MVP.*
