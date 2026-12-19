# Project Status and Tasks

Status is based on the tracked implementation and repository documentation
available when this file was written. It is not a production deployment report.

## Completed milestones

- Next.js reader, authentication/setup/registration, and user-owned sources,
  categories, preferences, and ingestion runs.
- RSS parsing/ingestion with URL safety checks, canonical URL deduplication,
  bounded concurrency/budgets, feed health, and run diagnostics.
- Bookmark/note-preserving retention cleanup.
- On-demand concise article explanations and separate cached detailed story
  overviews with validated publisher images, plus briefings through the
  Gemini/Groq provider abstraction, mock mode, and provider credential settings.
- Authenticated AI chat grounded in recent saved-feed articles, including
  optional selected-article context; chat transcripts are not persisted.
- Three-panel reader, keyboard controls, settings, and Vercel Cron routes.
- Public GitHub repository connector, project discovery, and daily metrics.
- Curated RSS library in Discover with publisher-grouped feeds and
  per-user subscribe/unsubscribe controls that preserve saved articles;
  admins can add validated public feeds to the shared catalog.
- CI workflow and Jest tests are present.

These features are present in code/docs; this does not assert that every check
passes or that the production deployment is configured.

## Outstanding / not implemented

- API request history currently has no automatic retention policy. Review
  storage growth before enabling a cleanup policy.

- GitHub releases, generic JSON/REST connectors, private repositories, and
  scheduled project sync are explicitly not implemented.
- Daily Briefing output is on demand and has no persisted briefing history.
- Confirm production database migration state, backup/restore procedure,
  deployment secrets, and Vercel Cron health before relying on them.
- Confirm whether Docker Compose and its Redis service are still supported;
  their current operational role is unknown.

## Bugs and technical debt

- No verified bug list was found in the repository documentation; this is not
  evidence that no bugs exist.
- Supabase RLS is not configured in the schema/setup described here. User
  isolation depends on server API authentication and ownership-scoped queries.
- Historical phase and operations docs include superseded descriptions; use
  root project memory and the current README for present behavior. The
  directly relevant architecture/operations docs have been updated to clarify
  this.
- Production database state, backup configuration, and live deployment
  behavior have not been verified.

## Release and working-tree status

Repository code and commit history do not establish what is deployed. Check
`git status` before editing or committing; this status note does not include
unreviewed working-tree changes.

## Recommended next steps

1. Confirm production deployment target, migration status, backup/restore
   readiness, and Cron health.
2. Run the relevant repository checks for any code changes before treating
   them as complete.
3. Choose whether any unimplemented connector/briefing features are still
   desired; no priority or delivery date is established here.

## Checks

This documentation update has no application-code validation result. Consult
[`README.md`](README.md) and [`docs/DEVELOPMENT_NOTES.md`](docs/DEVELOPMENT_NOTES.md)
for the repository's available test, lint, type-check, Prisma, and build
commands.
