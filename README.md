# AI News Summary

A personal news reader for software engineering, AI/LLMs, data science, 3D printing, CAD, and maker projects. This repository contains the application at its root so changes are tracked together with its project documentation.

## Current direction

- Next.js reader and server routes, deployed on Vercel.
- Supabase PostgreSQL for article and source data.
- A short-lived ingestion worker and retention cleanup scheduled with Vercel Cron.
- Server-side AI provider integration; credentials stay in server-side environment variables.
- Multi-user credentials login with per-user feeds, folders, preferences, and ingestion history.
- No always-on server or Redis requirement.

Phase and setup details are in [the project blueprint](docs/PROJECT_BLUEPRINT.md), [architecture](docs/ARCHITECTURE.md), [development notes](docs/DEVELOPMENT_NOTES.md), and [Phase 2 MVP notes](docs/PHASE2_MVP.md). The four-repository source, dependency, and license review is recorded in [the reference audit](docs/REFERENCE_REPOSITORIES.md).

## Local development

Requirements: Node.js 22.9 or later and npm.

```sh
npm ci
cp .env.example .env
npm run dev
```

Configure the values in `.env` for the services you use, including a random `AUTH_SECRET` (for example, `openssl rand -base64 32`). Never commit populated credentials. Database and AI credentials belong only in server-side or Vercel environment variables; they must not be exposed to browser code.

For a local production-mode run, configure `.env` first, then build before starting the production server:

```sh
npm run build
npm start
```

`npm start` serves an existing production build; it does not create one. Use `npm run dev` for local development.

After configuring the database, apply migrations with `node --env-file-if-exists=.env ./node_modules/prisma/build/index.js migrate deploy --config prisma/prisma.config.ts`. The first visit opens `/setup`; create the initial admin account there. That first account adopts existing categories, feeds, preferences, and ingestion history. Later users can register from `/register`; their data is isolated from other accounts.

Available project commands:

```sh
npm test -- --runInBand
npm run lint
npx tsc --noEmit --incremental false
npx next build --webpack
```

`npm run ingest` fetches configured RSS sources, deduplicates items, and stores each article separately without making AI calls. Article summaries are generated and saved only when requested from the reader; Daily Briefing is also generated on demand. On the Vercel Hobby plan, Cron checks once daily at 07:00 UTC while manual refresh runs immediately. `npm run cleanup` only previews eligible expired rows; use `npm run cleanup -- --apply` to delete eligible rows. Cleanup retains bookmarked articles and any article with a note. Review database migrations before applying them to a persistent database.

In Settings, the global new-article limit is the total budget across all feeds
per RSS run. The worker divides it evenly by default. Set a custom allocation under
**Sources** for preferred feeds; the remaining budget is divided among feeds on
automatic allocation. Apply pending Prisma
migrations before using new database fields.

In the reader, press `J`/`K` to move between articles, `/` to focus search, `B` to toggle the selected bookmark, and `Escape` to close the article panel.

Use the floating **Ask AI** button to ask about recent saved-feed news, or choose **Ask AI about this story** while reading an article for a story-focused chat. Story chats use the selected article and matching coverage from other publishers; general chat uses up to 20 relevant saved articles from the last 7 days (or the last 24 hours for daily-news questions). Answers support formatted Markdown, including readable tables, and offer clickable follow-up questions. Both use the configured AI provider. Feed content is treated as untrusted data. Conversations are kept in the current page only and are not saved.

The article list shows a publisher image when the feed provides one. When an RSS preview is missing or short, the reader automatically tries to fetch readable publisher text, but does not display the raw publisher page; fetched text is never stored. The concise AI explanation is generated only when requested from up to 12,000 characters of readable text when available, saved to the article, and can be explicitly regenerated. Use **Generate detailed story** for a separate, longer paraphrased overview based on up to 30,000 characters, with relevant validated publisher images when available. The detailed story and its image metadata are also saved, so reopening the article does not make another AI request; use **Regenerate detailed story** to explicitly replace it. The detailed story does not replace the concise explanation. If readable text is unavailable, the overview uses a sufficiently informative RSS preview or reports that there is not enough source material. The original article link remains available. When you select a GitHub repository story, its **Project overview** uses the repository README to explain **what it is, what it does, and how it works**, while filtering navigation and setup instructions. If the README cannot be read, the feed description remains visible. Australian News feeds from SBS News, the Sydney Morning Herald, The Age, and 7NEWS are added to each account on its next ingestion under one category; you can also add or organize them immediately from **Settings → Nguồn RSS**. Each publisher retains its own article. The reader and briefings group matching URLs or headlines from the same 48-hour window and show the contributing publishers together. Scheduled ingestion automatically adds the canonical GitHub Blog feed to each account if it is not already present. GitHub's section-specific RSS URLs redirect to that same feed, so the 11 **GitHub Blog topics** filters in All Feeds browse those sections from one source without duplicating articles. You can also add it from **Settings → Nguồn RSS** and use **Refresh** to fetch posts immediately.

The reader uses three panels for feed navigation, article selection, and reading. The interface defaults to English; choose English or Vietnamese under **Settings → Reading preferences**. This system-language preference controls the interface and AI chat replies, independently of the summary language used for article summaries and briefings. Daily Briefing opens inside the home reader and summarizes all matching articles from the selected time range across saved feeds, with Critical, Medium, and Low relevance filters. Articles without an RSS publication date use their GitHub update date or first-received date for range matching. Briefings are generated on demand and are not archived yet; AI provider usage depends on the number of matching articles. The refresh button starts the same server-side ingestion worker used by Vercel Cron, updates available RSS text and images on existing articles, and reloads the feed when the run succeeds. Choose the provider/model for on-demand AI work under **Settings → AI Provider**; the settings page checks the key and model against the provider API. RSS ingestion does not use AI credentials.

Vercel deployment, Cron schedules, reader settings, and operational checks are documented in [Phase 4 deployment](docs/PHASE4_DEPLOYMENT.md).

**Discover → Projects** supports user-owned GitHub repository searches and a separate live Trending RSS view. Search results can be synced to persist project metadata and daily UTC star/fork snapshots. The RSS view reads daily, weekly, or monthly repositories by language from [GitHub Trending RSS](https://mshibanami.github.io/GitHubTrendingRSS/); the source regenerates feeds daily, and those entries are not persisted as projects or News Feed articles. Trending cards show a README image when available and fall back to the repository owner's avatar. Open a repository to see a bounded README overview, GitHub metadata (stars, forks, language, topics, license, homepage, and update date), and an on-demand AI summary using only that overview and the feed description. Setup instructions and code examples are left on GitHub; summaries are not saved. The **RSS Library** tab groups built-in and admin-added shared feeds by publisher, including 7NEWS and VnExpress. Users subscribe independently; removing a feed stops future ingestion but preserves saved articles. Administrators can add validated public feeds through the library modal. An optional server-only `GITHUB_TOKEN` raises the shared GitHub API quota for searches; the RSS view does not use it. Releases and generic JSON/REST sources are not yet implemented; see [architecture](docs/ARCHITECTURE.md).

## Attribution and license

The reader started from [Feed2040](https://github.com/0xhav0c/Feed2040), distributed under MIT. Its original `LICENSE` is retained in this repository. The other three MIT-licensed projects were reviewed as references; their implementation code was not copied into this project. See the reference audit for details.
