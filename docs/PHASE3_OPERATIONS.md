# Phase 3 Operations

> **Current implementation note:** This phase document originated when
> scheduled GitHub Actions workers were planned. The current schedules are
> Vercel Cron routes in `vercel.json`; the operations below describe the
> current setup. See [current architecture](../ARCHITECTURE.md) and
> [deployment notes](PHASE4_DEPLOYMENT.md).

## Scheduled ingestion

Vercel Cron invokes `/api/cron/ingest` at 07:00 UTC, as configured in
`vercel.json`. The route checks `CRON_SECRET` and calls the ingestion worker.
The saved user setting enforces a 12- or 24-hour minimum interval; manual
refresh runs immediately. The worker fetches feeds with bounded concurrency,
deduplicates canonical URLs across sources, and persists each article
separately with `pending` status. It does not call AI. The reader’s individual
**AI Summary** action sends the saved article to the server-side provider and
stores the validated result in Supabase. Daily Briefing also makes an explicit
on-demand AI request. The worker records feed health and continues after an
individual source failure.

Configure these server-side environment variables in Vercel (and locally as
needed):

- `DATABASE_URL`: server-side Supabase PostgreSQL connection string for the worker.
- `CRON_SECRET`: protects scheduled ingestion and cleanup routes.

Optional environment variables:

- `DEFAULT_LANGUAGE` (`vi` by default), used to initialize saved preferences.
- `MAX_ARTICLES_PER_RUN` (`50` total new articles across all feeds by default;
  divided evenly unless feed-specific allocations are configured)
- `FEED_FETCH_CONCURRENCY` (`4`) bounds parallel feed requests.

The saved **Settings → AI Provider** choice is used for on-demand summaries and
briefings. Store `GEMINI_API_KEY` and `GROQ_API_KEY` as Vercel server environment
variables, not Actions secrets. Settings checks provider authentication and
lists the models available to that account. If the selected service is not
configured or a request fails, another configured provider may be tried. Daily
briefings are generated on demand from all articles matching the selected time
range and categories, using multiple bounded AI batches. They are not persisted
as briefing history in this phase; provider usage depends on the number of
matching articles.

The schedule is UTC and execution timing depends on the Vercel plan. Local
manual ingestion uses `npm run ingest` and the same database/worker limits.

The worker closes `running` ingestion records older than 30 minutes as failed
before starting a new run. Since ingestion no longer calls AI, provider
credentials and AI rate limits cannot prevent RSS article metadata from being
stored.

## Article retention

Vercel Cron invokes `/api/cron/cleanup` daily at 08:30 UTC; the route checks
`CRON_SECRET` and applies cleanup. The local `npm run cleanup` command is
preview-only by default; run `npm run cleanup -- --apply` to delete after
reviewing the preview.

Retention defaults to 45 days and accepts only whole days from 30 through 60. The saved `UserPreference.retentionDays` value takes precedence over `RETENTION_DAYS`. Eligibility is based on `firstSeenAt`; cleanup deletes only rows where `bookmarked` is false and `bookmarkNote` is null. The worker counts candidates before applying the same delete filter. Tests exercise the cutoff and preserved-row predicates without connecting to a database.

## Workflow safety

GitHub Actions currently runs CI verification; it does not schedule ingestion
or cleanup. Cron routes do not run migrations. Apply reviewed, versioned
migrations manually to a development database before production. The current
application uses credentials-based authentication and user-scoped API access;
Supabase RLS policies are not configured.
