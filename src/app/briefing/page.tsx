"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, CheckCircle2, ChevronDown, CircleAlert, Clock3, ExternalLink, Loader2, Newspaper, Rss, Settings, ShieldAlert, Sparkles, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { useLanguage } from "@/components/LanguageProvider";

type BriefingArticle = {
  id: string;
  title: string;
  url: string;
  publisher: string;
  publishers?: string[];
  category: string;
  displayDate: string | null;
  dateLabel: string;
  summary: string;
  relevanceScore: number;
  relevanceExplanation: string;
  impact: "critical" | "medium" | "low";
  tags: string[];
};
type Source = { category: string };
type RefreshReport = {
  sourcesChecked: number;
  itemsFetched: number;
  newArticles: number;
  failedSources: string[];
};

const RANGES = [
  { hours: 12, label: "12h" },
  { hours: 24, label: "24h" },
  { hours: 48, label: "48h" },
  { hours: 72, label: "3d" },
  { hours: 168, label: "7d" },
];
const IMPACTS = [
  { value: "critical", label: "Critical", Icon: CircleAlert, tone: "text-red-400 border-red-500/30 bg-red-500/10" },
  { value: "medium", label: "Medium", Icon: ShieldAlert, tone: "text-amber-400 border-amber-500/30 bg-amber-500/10" },
  { value: "low", label: "Low", Icon: Zap, tone: "text-sky-400 border-sky-500/30 bg-sky-500/10" },
] as const;

export default function BriefingPage({ embedded = false, onBackToFeeds }: { embedded?: boolean; onBackToFeeds?: () => void }) {
  const { language, t } = useLanguage();
  const [articles, setArticles] = useState<BriefingArticle[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedImpacts, setSelectedImpacts] = useState<string[]>(["critical", "medium", "low"]);
  const [hours, setHours] = useState(24);
  const [refreshFeeds, setRefreshFeeds] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanned, setScanned] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [omitted, setOmitted] = useState(0);
  const [refresh, setRefresh] = useState<RefreshReport | null>(null);
  const [providerInfo, setProviderInfo] = useState<{ provider: string | null; model: string | null } | null>(null);
  const [articleUrl, setArticleUrl] = useState("");
  const [briefingMode, setBriefingMode] = useState<"feeds" | "url">("feeds");

  useEffect(() => {
    fetch("/api/sources")
      .then(async (response) => response.ok ? response.json() : { data: [] })
      .then((body) => {
        const unique = [...new Set<string>((body.data || []).map((source: Source) => source.category))];
        setCategories(unique.sort((a, b) => a.localeCompare(b)));
      })
      .catch(() => setCategories([]));
  }, []);

  const visibleArticles = useMemo(
    () => articles.filter((article) => selectedImpacts.includes(article.impact)),
    [articles, selectedImpacts]
  );

  async function generateBriefing() {
    setLoading(true);
    setError(null);
    setRefresh(null);
    setProviderInfo(null);
    setOmitted(0);
    setArticles([]);
    setTruncated(false);
    try {
      const response = await fetch("/api/briefing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hours, categories: selectedCategories, refreshFeeds }),
      });
      const body = await response.json();
      if (body.refresh) setRefresh(body.refresh);
      if (!response.ok) throw new Error(body.error || "Briefing generation failed");
      setArticles(body.data || []);
      setScanned(body.scanned || 0);
      setTruncated(Boolean(body.truncated));
      setOmitted(Number(body.omitted) || 0);
      setProviderInfo({ provider: body.provider ?? null, model: body.model ?? null });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Briefing generation failed");
      setArticles([]);
    } finally {
      setLoading(false);
    }
  }

  async function generateUrlBriefing() {
    const url = articleUrl.trim();
    if (!url) {
      setError("Enter an article URL first");
      return;
    }

    setLoading(true);
    setError(null);
    setRefresh(null);
    setProviderInfo(null);
    setOmitted(0);
    try {
      const response = await fetch("/api/briefing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "URL briefing generation failed");
      setArticles(body.data || []);
      setScanned(body.scanned || 0);
      setTruncated(false);
      setOmitted(0);
      setProviderInfo({ provider: body.provider ?? null, model: body.model ?? null });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "URL briefing generation failed");
      setArticles([]);
    } finally {
      setLoading(false);
    }
  }

  function toggleItem(value: string, current: string[], set: (next: string[]) => void) {
    set(current.includes(value) ? current.filter((item) => item !== value) : [...current, value]);
  }

  const counts = Object.fromEntries(IMPACTS.map(({ value }) => [
    value,
    articles.filter((article) => article.impact === value).length,
  ]));

  return (
    <div className={embedded ? "flex h-full min-h-0 flex-col overflow-hidden bg-background" : "flex h-dvh flex-col overflow-hidden bg-background"}>
      {!embedded && <header className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary"><Sparkles size={18} /></div>
          <div><Breadcrumbs items={[{ label: "FastNews", href: "/" }, { label: t("Daily Briefing") }]} loading={loading} loadingText={t("Loading briefing data…")} /><p className="mt-1 text-xs text-muted-foreground">{t("Recent stories scored by relevance and urgency")}</p></div>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Link href="/" className="inline-flex h-8 items-center rounded-md border border-input bg-background px-3 text-xs font-medium hover:bg-muted"><ArrowLeft size={14} className="mr-1.5" /><Rss size={14} className="mr-1.5" />{t("All Feeds")}</Link>
          <Link href="/settings" className="inline-flex h-8 items-center rounded-md border border-input bg-background px-3 text-xs font-medium hover:bg-muted"><Settings size={14} className="mr-1.5" />{t("Settings")}</Link>
        </div>
      </header>}

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl space-y-3 p-3 sm:space-y-6 sm:p-5 md:p-8">
          {embedded && <div className="flex flex-wrap items-center justify-between gap-2"><Breadcrumbs items={[{ label: "FastNews", href: "/" }, { label: t("Daily Briefing") }]} loading={loading} loadingText={t("Loading briefing data…")} />{onBackToFeeds && <Button variant="outline" size="sm" onClick={onBackToFeeds}><ArrowLeft size={14} />{t("All Feeds")}</Button>}</div>}
          <section className="rounded-xl border border-border bg-card p-3 sm:rounded-2xl sm:p-5 md:p-6">
            <div className="mb-3 flex rounded-lg border border-border bg-muted/40 p-1 sm:mb-5">
              <button
                type="button"
                onClick={() => setBriefingMode("feeds")}
                aria-pressed={briefingMode === "feeds"}
                className={cn("flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-colors", briefingMode === "feeds" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
              >
                <Rss size={15} className="mr-2 inline" />{t("Saved feeds")}
              </button>
              <button
                type="button"
                onClick={() => setBriefingMode("url")}
                aria-pressed={briefingMode === "url"}
                className={cn("flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-colors", briefingMode === "url" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
              >
                <ExternalLink size={15} className="mr-2 inline" />{t("From URL")}
              </button>
            </div>
            {briefingMode === "feeds" ? (
              <>
                <div className="mb-3 flex items-center gap-2 text-sm font-semibold"><Sparkles size={16} className="text-primary" />{t("Generate from saved RSS feeds")}</div>
                <div className="grid grid-cols-2 gap-2 sm:max-w-xl">
                  <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5"><Clock3 size={13} />{t("Range")}</span>
                    <select value={hours} onChange={(event) => setHours(Number(event.target.value))} className="h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground">
                      {RANGES.map((range) => <option key={range.hours} value={range.hours}>{range.label}</option>)}
                    </select>
                  </label>
                  <details className="relative min-w-0 text-xs text-muted-foreground">
                    <summary className="cursor-pointer list-none">
                      <span className="mb-1 block">{t("Categories")}</span>
                      <span className="flex h-9 items-center justify-between gap-1 rounded-md border border-input bg-background px-2 text-sm text-foreground">
                        <span className="truncate">{selectedCategories.length ? selectedCategories.length + " " + t("Selected") : t("All categories")}</span><ChevronDown size={14} />
                      </span>
                    </summary>
                    <div className="absolute right-0 z-10 mt-1 w-56 space-y-1 rounded-lg border border-border bg-popover p-2 text-popover-foreground shadow-md">
                      <button type="button" onClick={() => setSelectedCategories([])} className="w-full rounded px-2 py-1.5 text-left hover:bg-muted">{t("All categories")}</button>
                      {categories.map((category) => <label key={category} className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-muted"><input type="checkbox" checked={selectedCategories.includes(category)} onChange={() => toggleItem(category, selectedCategories, setSelectedCategories)} className="accent-primary" />{category}</label>)}
                    </div>
                  </details>
                </div>
                <label className="mt-3 flex items-start gap-2 text-sm">
                  <input type="checkbox" checked={refreshFeeds} onChange={(event) => setRefreshFeeds(event.target.checked)} className="mt-1 accent-primary" />
                  <span>{t("Refresh feeds first")}<span className="block text-xs text-muted-foreground">{t("Otherwise, the briefing uses articles already saved in the reader.")}</span></span>
                </label>
                <div className="mt-3 flex items-center gap-3 border-t border-border pt-3">
                  <Button onClick={() => void generateBriefing()} disabled={loading} className="flex-1">
                    {loading ? <Loader2 size={15} className="mr-2 animate-spin" /> : <Sparkles size={15} className="mr-2" />}
                    {loading ? t("Fetching feeds and generating…") : t("Generate Briefing")}
                  </Button>
                  <span className="hidden text-xs text-muted-foreground sm:inline">{t("Summarizes all articles in range; provider usage depends on feed volume")}</span>
                </div>
              </>
            ) : (
              <>
                <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><ExternalLink size={16} className="text-primary" />{t("Generate from one article URL")}</div>
                <p className="mb-4 text-xs text-muted-foreground">{t("Paste a public news article URL. The article is fetched, cleaned, and summarized without refreshing your saved feeds.")}</p>
                <label htmlFor="briefing-url" className="sr-only">{t("Article URL")}</label>
                <input
                  id="briefing-url"
                  type="url"
                  value={articleUrl}
                  onChange={(event) => setArticleUrl(event.target.value)}
                  placeholder="https://example.com/article"
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <Button onClick={() => void generateUrlBriefing()} disabled={loading || !articleUrl.trim()} className="mt-4 w-full">
                  {loading ? <Loader2 size={15} className="mr-2 animate-spin" /> : <Sparkles size={15} className="mr-2" />}
                  {loading ? t("Fetching article and generating…") : t("Generate Briefing from URL")}
                </Button>
              </>
            )}
          </section>

          <section aria-label={t("Briefing results")} className="space-y-4">
            {articles.length > 0 && <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2"><Newspaper size={18} className="text-primary" /><h2 className="font-semibold">{t("Briefing results")}</h2><span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{scanned} {t("scanned")} · {articles.length} {t("summarized")}</span></div>
              <div className="flex flex-wrap gap-2">{IMPACTS.map(({ value, label, Icon, tone }) => <button key={value} onClick={() => toggleItem(value, selectedImpacts, setSelectedImpacts)} aria-pressed={selectedImpacts.includes(value)} className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium", tone, !selectedImpacts.includes(value) && "opacity-45") }><Icon size={13} />{t(label)}<span>{counts[value]}</span></button>)}</div>
            </div>}
            {truncated && <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-600 dark:text-amber-300"><AlertTriangle size={14} className="mr-2 inline" />{omitted} matching article{omitted === 1 ? "" : "s"} could not be summarized. Check provider availability or rate limits, then retry.</p>}
            {refresh && <div role="status" className="rounded-lg border border-border bg-muted/20 p-3 text-xs text-muted-foreground">
              Checked {refresh.sourcesChecked} selected feed{refresh.sourcesChecked === 1 ? "" : "s"}; fetched {refresh.itemsFetched} RSS item{refresh.itemsFetched === 1 ? "" : "s"}; saved {refresh.newArticles} new article{refresh.newArticles === 1 ? "" : "s"}.
              {refresh.failedSources.length > 0 && <span className="mt-1 block text-amber-600 dark:text-amber-300">Could not refresh: {refresh.failedSources.join(", " )}</span>}
              {providerInfo?.provider && <span className="mt-1 block">Briefing generated with {providerInfo.provider}{providerInfo.model ? ` · ${providerInfo.model}` : ""}.</span>}
            </div>}
            {error && <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"><AlertTriangle size={15} className="mr-2 inline" />{t(error)}</div>}
            {!loading && articles.length === 0 && !error && <div className="flex flex-col items-center rounded-2xl border border-dashed border-border py-16 text-center"><Newspaper size={32} className="mb-3 text-muted-foreground" /><h2 className="font-semibold">{t("No briefing generated")}</h2><p className="mt-1 text-sm text-muted-foreground">{t("Choose categories and a time range, then generate a briefing from their feeds.")}</p>{refresh && <p className="mt-2 max-w-xl text-xs text-muted-foreground">{t("The selected feeds were checked. Articles are included by publication date, GitHub update date, or first received date; try a wider range if none match.")}</p>}</div>}
            {!loading && articles.length > 0 && visibleArticles.length === 0 && <p className="rounded-xl border border-border p-8 text-center text-sm text-muted-foreground">{t("Turn on at least one impact filter to see matching stories.")}</p>}
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {visibleArticles.map((article) => {
                const config = IMPACTS.find((item) => item.value === article.impact) ?? IMPACTS[2];
                const Icon = config.Icon;
                return <article key={article.id} className={cn("rounded-xl border border-l-4 border-border bg-card p-4 transition-colors hover:bg-muted/20", article.impact === "critical" ? "border-l-red-500" : article.impact === "medium" ? "border-l-amber-500" : "border-l-sky-500")}>
                  <div className="flex items-start gap-2.5"><Icon size={16} className={cn("mt-0.5 shrink-0", config.tone.split(" ")[0])} /><div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold leading-snug">{article.title}</h3><span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase", config.tone)}>{config.label}</span></div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground"><span>{article.publishers?.join(" · ") || article.publisher}</span><span>·</span><span>{article.category}</span>{article.displayDate && <><span>·</span><span>{t(article.dateLabel)} {new Date(article.displayDate).toLocaleString(language === "vi" ? "vi-VN" : "en-US")}</span></>}</div>
                    <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{article.summary}</p>
                    <p className="mt-2 text-xs text-foreground/80"><CheckCircle2 size={13} className="mr-1.5 inline text-primary" />{article.relevanceExplanation}</p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">{article.tags.slice(0, 5).map((tag) => <span key={tag} className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">#{tag}</span>)}                    <a href={article.url} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"><ExternalLink size={12} />{t("Source")}</a></div>
                  </div></div>
                </article>;
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
