"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownWideNarrow, ArrowLeft, BookOpen, ChevronDown, Clock, Code2, ExternalLink, GitFork, Github, Loader2, Plus, RefreshCw, Rss, Scale, Search, Settings, Sparkles, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { useLanguage } from "@/components/LanguageProvider";
import { rssPlainText } from "@/lib/rss/displayContent";
import { toast } from "sonner";

type ConnectorConfig = {
  id: string;
  name: string;
  enabled: boolean;
  config: { query: string; topic: string; language: string; sort: "stars" | "forks" | "updated"; resultLimit: number };
  lastSyncedAt: string | null;
  lastRun: { status: string; startedAt: string; fetchedCount: number; errorMessage: string | null } | null;
};
type Project = {
  id: string; fullName: string; canonicalUrl: string; description: string | null; language: string | null;
  stars: number; forks: number; topics: string[]; upstreamUpdatedAt: string | null; lastSyncedAt: string;
};
type ProjectResponse = { data: Project[]; languages: string[] };
type TrendingPeriod = "daily" | "weekly" | "monthly";
type TrendingLanguage = { displayName: string; slug: string };
type TrendingRepository = {
  id: string;
  fullName: string;
  canonicalUrl: string;
  description: string | null;
  imageUrl: string;
  imageAlt: string;
  ownerAvatarUrl: string;
  rank: number;
};
type TrendingResponse = {
  data: TrendingRepository[];
  languages: TrendingLanguage[];
  feedUrl: string;
  generatedAt: string | null;
};
type SourceLibraryEntry = {
  id: string;
  publisher: string;
  title: string;
  url: string;
  category: string;
  isSubscribed: boolean;
};
type SourceLibraryResponse = {
  data?: SourceLibraryEntry[];
  canAddSources?: boolean;
  error?: string;
};
const NEW_PUBLISHER_VALUE = "new-publisher";
type TrendingRepositoryMetadata = {
  description: string | null;
  homepage: string | null;
  language: string | null;
  stars: number;
  forks: number;
  topics: string[];
  license: string | null;
  ownerLogin: string | null;
  ownerAvatarUrl: string | null;
  updatedAt: string | null;
};
type TrendingRepositoryDetails = {
  overview: string | null;
  summary: string | null;
  imageUrl: string | null;
  imageAlt: string | null;
  publishedAt: string | null;
  generatedAt: string | null;
  metadata: TrendingRepositoryMetadata | null;
};
type TrendingRepositorySummary = {
  summary: string;
  relevanceScore: number;
  relevanceExplanation: string;
  tags: string[];
};

type SearchConfig = ConnectorConfig["config"];
const EMPTY_CONFIG: SearchConfig = { query: "", topic: "", language: "", sort: "stars", resultLimit: 30 };
const formatCount = (count: number) => new Intl.NumberFormat(undefined, { notation: count >= 10_000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(count);

function compactProjectText(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  const end = value.lastIndexOf(" ", maxLength);
  return `${value.slice(0, end > 0 ? end : maxLength).trimEnd()}…`;
}

function TrendingRepositoryDialog({
  repository,
  period,
  language,
  spokenLanguage,
  generatedAt,
  onClose,
}: {
  repository: TrendingRepository;
  period: TrendingPeriod;
  language: string;
  spokenLanguage: "any" | "en";
  generatedAt: string | null;
  onClose: () => void;
}) {
  const { language: systemLanguage, t } = useLanguage();
  const [details, setDetails] = useState<TrendingRepositoryDetails | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(true);
  const [contentError, setContentError] = useState("");
  const [summary, setSummary] = useState<TrendingRepositorySummary | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [summaryError, setSummaryError] = useState("");
  const [overviewExpanded, setOverviewExpanded] = useState(false);

  const loadRepositoryDetails = useCallback(async () => {
    try {
      const params = new URLSearchParams({ fullName: repository.fullName, period, language, spokenLanguage });
      const response = await fetch(`/api/projects/trending/repository?${params}`, { cache: "no-store" });
      const payload = await response.json() as { data?: TrendingRepositoryDetails; error?: string };
      if (!response.ok || !payload.data) {
        throw new Error(payload.error ?? "Could not load repository details.");
      }
      setDetails(payload.data);
      setSummary(null);
      setSummaryError("");
    } catch (cause) {
      setContentError(cause instanceof Error ? cause.message : "Could not load repository details.");
    } finally {
      setLoadingDetails(false);
    }
  }, [repository.fullName, period, language, spokenLanguage]);

  useEffect(() => {
    const timer = setTimeout(() => void loadRepositoryDetails(), 0);
    return () => clearTimeout(timer);
  }, [loadRepositoryDetails]);

  const generateSummary = async () => {
    const content = rssPlainText([
      details?.overview,
      details?.metadata?.description,
      details?.summary,
      repository.description,
    ].filter(Boolean).join("\n\n")).slice(0, 3_000);
    if (!content) {
      setSummaryError("There is no project overview to summarize.");
      return;
    }

    setLoadingSummary(true);
    setSummaryError("");
    try {
      const response = await fetch("/api/projects/trending/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: repository.fullName, content }),
      });
      const payload = await response.json() as { data?: TrendingRepositorySummary; error?: string };
      if (!response.ok || !payload.data) {
        throw new Error(payload.error ?? "Could not summarize this repository.");
      }
      setSummary(payload.data);
    } catch (cause) {
      setSummaryError(cause instanceof Error ? cause.message : "Could not summarize this repository.");
    } finally {
      setLoadingSummary(false);
    }
  };

  const metadata = details?.metadata;
  const previewImage = details?.imageUrl || repository.imageUrl || metadata?.ownerAvatarUrl;
  const feedGeneratedAt = details?.generatedAt || generatedAt;
  const overview = rssPlainText(details?.overview);
  const projectDescription = metadata?.description
    ? rssPlainText(metadata.description)
    : overview ? "" : rssPlainText(repository.description);
  const compactDescription = compactProjectText(projectDescription, 360);
  const overviewPreview = overviewExpanded ? overview : compactProjectText(overview, 850);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-[calc(100vw-1rem)] overflow-y-auto p-3 sm:w-[90vw] sm:max-w-4xl sm:p-5">
        <DialogHeader className="pr-8">
          <DialogDescription>{t("GitHub Trending RSS")} · {t(period)} · {t("Rank")} #{repository.rank}</DialogDescription>
          <DialogTitle className="break-all text-xl">{repository.fullName}</DialogTitle>
        </DialogHeader>
        <article className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 px-2.5 py-1 text-emerald-600"><Github size={14} />GitHub</span>
            <span className="inline-flex items-center gap-1"><Clock size={14} />{t("Feed generated")} {feedGeneratedAt ? new Date(feedGeneratedAt).toLocaleString(systemLanguage === "vi" ? "vi-VN" : "en-US") : t("date unavailable")}</span>
            {details && <span>{details.publishedAt ? `${t("RSS entry published")} ${new Date(details.publishedAt).toLocaleDateString(systemLanguage === "vi" ? "vi-VN" : "en-US")}` : t("RSS publication date unavailable")}</span>}
            {metadata?.updatedAt && <span className="inline-flex items-center gap-1"><RefreshCw size={13} />{t("Updated")} {new Date(metadata.updatedAt).toLocaleDateString(systemLanguage === "vi" ? "vi-VN" : "en-US")}</span>}
          </div>
          {previewImage && (
            <div className="flex w-full justify-center">
              <div className="relative aspect-[16/7] w-full max-w-5xl overflow-hidden rounded-xl border border-border bg-gradient-to-br from-primary/5 via-muted/40 to-background sm:aspect-video">
                <Image
                  src={previewImage}
                  alt={details?.imageAlt || repository.imageAlt}
                  fill
                  unoptimized
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 90vw, 896px"
                  className="object-contain object-center p-2"
                  onError={(event) => {
                    if (event.currentTarget.src !== repository.ownerAvatarUrl) {
                      event.currentTarget.src = repository.ownerAvatarUrl;
                    } else {
                      event.currentTarget.style.visibility = "hidden";
                    }
                  }}
                />
              </div>
            </div>
          )}
          {metadata && (
            <section className="space-y-4 rounded-2xl border border-border bg-gradient-to-br from-primary/5 via-muted/20 to-transparent p-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-border bg-background/80 p-3 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="rounded-lg bg-amber-500/10 p-2 text-amber-600"><Star size={17} /></span>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{t("Community")}</span>
                  </div>
                  <p className="mt-3 flex items-baseline gap-1.5"><strong className="text-2xl font-extrabold tracking-tight text-foreground">{formatCount(metadata.stars)}</strong><span className="text-xs text-muted-foreground">stars</span></p>
                </div>
                <div className="rounded-xl border border-border bg-background/80 p-3 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="rounded-lg bg-primary/10 p-2 text-primary"><GitFork size={17} /></span>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{t("Activity")}</span>
                  </div>
                  <p className="mt-3 flex items-baseline gap-1.5"><strong className="text-2xl font-extrabold tracking-tight text-foreground">{formatCount(metadata.forks)}</strong><span className="text-xs text-muted-foreground">forks</span></p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {metadata.language && <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background/70 px-2.5 py-1.5 text-xs font-medium"><Code2 size={13} className="text-primary" />{metadata.language}</span>}
                {metadata.license && <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background/70 px-2.5 py-1.5 text-xs font-medium"><Scale size={13} className="text-primary" />{metadata.license}</span>}
                {metadata.ownerLogin && <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background/70 px-2.5 py-1.5 text-xs font-medium"><Github size={13} className="text-primary" />{metadata.ownerLogin}</span>}
              </div>
              {metadata.topics.length > 0 && <div className="flex flex-wrap gap-1.5">{metadata.topics.map((topic) => <span key={topic} className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">{topic}</span>)}</div>}
              {metadata.homepage && <a href={metadata.homepage} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-lg bg-primary/10 px-3 py-2 text-sm font-semibold text-primary transition-colors hover:bg-primary/15"><ExternalLink size={14} />{t("Visit project website")}</a>}
            </section>
          )}
          <Button onClick={() => void generateSummary()} disabled={loadingSummary || loadingDetails || Boolean(summary)} className="w-full">
            {loadingSummary ? <Loader2 size={16} className="mr-2 animate-spin" /> : <Sparkles size={16} className="mr-2" />}
            {summary ? t("AI summary ready") : loadingSummary ? t("Generating summary…") : t("Generate AI summary")}
          </Button>
          {summaryError && <p role="alert" className="text-sm text-destructive">{summaryError}</p>}
          {summary && (
            <section className="rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/10 via-primary/5 to-transparent p-4 sm:p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-primary"><Sparkles size={14} />{t("AI Summary")}</h2>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{summary.summary}</p>
              <p className="mt-3 border-t border-primary/10 pt-3 text-xs text-muted-foreground">
                {t("Relevance")} {summary.relevanceScore}/10 · {summary.relevanceExplanation}
              </p>
              {summary.tags.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{summary.tags.map((tag) => <span key={tag} className="rounded-full bg-primary/10 px-2 py-1 text-xs text-primary">{tag}</span>)}</div>}
            </section>
          )}
          {compactDescription && (
            <section className="rounded-2xl border border-primary/15 bg-gradient-to-br from-primary/5 via-background to-muted/30 p-4 sm:p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold"><Rss size={15} className="text-primary" />{t("Project description")}</h2>
              <p className="mt-2 break-words text-sm leading-6 text-foreground/85">{compactDescription}</p>
            </section>
          )}
          <section className="overflow-hidden rounded-2xl border border-border bg-card">
            <div className="flex flex-col gap-3 border-b border-border bg-muted/30 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold"><BookOpen size={15} className="text-primary" />{t("README overview")}</h2>
                <p className="mt-1 text-xs text-muted-foreground">{t("A concise introduction extracted from the project README.")}</p>
              </div>
              <Button size="sm" variant="outline" onClick={() => { setLoadingDetails(true); setContentError(""); void loadRepositoryDetails(); }} disabled={loadingDetails} className="shrink-0">
                {loadingDetails ? <Loader2 size={14} className="mr-1.5 animate-spin" /> : <RefreshCw size={14} className="mr-1.5" />}
                {loadingDetails ? t("Loading details…") : t("Refresh details")}
              </Button>
            </div>
            <div className="space-y-3 p-4 sm:p-5">
              {contentError && <p role="alert" className="text-sm text-destructive">{contentError}</p>}
              {loadingDetails && !details && <div className="h-20 animate-pulse rounded-lg bg-muted" />}
              {overview ? (
                <>
                  <p className="max-w-4xl break-words text-sm leading-7 text-foreground/85">{overviewPreview}</p>
                  {overview.length > 850 && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setOverviewExpanded((expanded) => !expanded)}>
                      {overviewExpanded ? t("Show less") : t("Read more")}
                    </Button>
                  )}
                </>
              ) : !loadingDetails ? (
                <p className="text-sm text-muted-foreground">{t("No README overview is available in this trending feed.")}</p>
              ) : null}
              {!metadata && !loadingDetails && (
                <p role="status" className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-muted-foreground">
                  {t("GitHub did not return repository statistics; this may be temporary or rate-limited. The README preview is still available.")}
                </p>
              )}
              <p className="text-xs text-muted-foreground">{t("Setup instructions and code examples are omitted.")}</p>
            </div>
          </section>
          <a href={repository.canonicalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium text-primary hover:bg-muted">
            <ExternalLink size={14} />{t("Read full README on GitHub")}
          </a>
          <p className="flex items-center gap-1 text-xs text-muted-foreground"><BookOpen size={13} />{t("The AI summary uses this overview and is generated on demand; it is not saved.")}</p>
        </article>
      </DialogContent>
    </Dialog>
  );
}

export default function ProjectsPage() {
  const { language: systemLanguage, t } = useLanguage();
  const [view, setView] = useState<"search" | "trending" | "library">("search");
  const [connectors, setConnectors] = useState<ConnectorConfig[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [languages, setLanguages] = useState<string[]>([]);
  const [trendingRepositories, setTrendingRepositories] = useState<TrendingRepository[]>([]);
  const [trendingLanguages, setTrendingLanguages] = useState<TrendingLanguage[]>([]);
  const [trendingPeriod, setTrendingPeriod] = useState<TrendingPeriod>("daily");
  const [trendingLanguage, setTrendingLanguage] = useState("all");
  const [trendingSpokenLanguage, setTrendingSpokenLanguage] = useState<"any" | "en">("any");
  const [trendingFeedUrl, setTrendingFeedUrl] = useState("");
  const [trendingGeneratedAt, setTrendingGeneratedAt] = useState<string | null>(null);
  const [trendingLoading, setTrendingLoading] = useState(false);
  const [trendingError, setTrendingError] = useState("");
  const [selectedTrendingRepository, setSelectedTrendingRepository] = useState<TrendingRepository | null>(null);
  const [sourceLibrary, setSourceLibrary] = useState<SourceLibraryEntry[]>([]);
  const [sourceLibraryLoading, setSourceLibraryLoading] = useState(false);
  const [sourceLibraryError, setSourceLibraryError] = useState("");
  const [updatingLibraryId, setUpdatingLibraryId] = useState<string | null>(null);
  const [librarySearch, setLibrarySearch] = useState("");
  const [libraryPublisherFilter, setLibraryPublisherFilter] = useState("");
  const [collapsedLibraryPublishers, setCollapsedLibraryPublishers] = useState<Set<string>>(() => new Set());
  const [canAddLibrarySources, setCanAddLibrarySources] = useState(false);
  const [addLibraryDialogOpen, setAddLibraryDialogOpen] = useState(false);
  const [savingLibrarySource, setSavingLibrarySource] = useState(false);
  const [publisherSelection, setPublisherSelection] = useState("");
  const [newPublisherName, setNewPublisherName] = useState("");
  const [newLibrarySource, setNewLibrarySource] = useState({ title: "", url: "" });
  const [config, setConfig] = useState(EMPTY_CONFIG);
  const [name, setName] = useState("GitHub discovery");
  const [editingId, setEditingId] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [search, setSearch] = useState("");
  const [language, setLanguage] = useState("");
  const [sort, setSort] = useState("stars");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const libraryPublishers = useMemo(
    () => [...new Set(sourceLibrary.map((entry) => entry.publisher.trim()).filter(Boolean))]
      .sort((left, right) => left.localeCompare(right)),
    [sourceLibrary]
  );
  const filteredLibraryEntries = useMemo(() => {
    const query = librarySearch.trim().toLowerCase();
    return sourceLibrary.filter((entry) => {
      if (libraryPublisherFilter && entry.publisher !== libraryPublisherFilter) return false;
      if (!query) return true;
      return `${entry.publisher} ${entry.title} ${entry.category} ${entry.url}`.toLowerCase().includes(query);
    });
  }, [libraryPublisherFilter, librarySearch, sourceLibrary]);
  const libraryPublisherGroups = useMemo(() => {
    const groups = new Map<string, SourceLibraryEntry[]>();
    for (const entry of filteredLibraryEntries) {
      const entries = groups.get(entry.publisher) ?? [];
      entries.push(entry);
      groups.set(entry.publisher, entries);
    }
    return [...groups.entries()].sort(([left], [right]) => left.localeCompare(right));
  }, [filteredLibraryEntries]);
  const allLibraryPublishersCollapsed = libraryPublishers.length > 0
    && libraryPublishers.every((publisher) => collapsedLibraryPublishers.has(publisher));

  const loadProjects = useCallback(async (filters = { search, language, sort }) => {
    const params = new URLSearchParams();
    if (filters.search) params.set("q", filters.search);
    if (filters.language) params.set("language", filters.language);
    params.set("sort", filters.sort);
    const response = await fetch(`/api/projects?${params}`);
    const payload = await response.json() as ProjectResponse & { error?: string };
    if (!response.ok) throw new Error(payload.error ?? "Could not load projects.");
    setProjects(payload.data);
    setLanguages(payload.languages);
  }, [search, language, sort]);

  const loadConnectors = useCallback(async () => {
    const response = await fetch("/api/connectors");
    const payload = await response.json() as { data?: ConnectorConfig[]; error?: string };
    if (!response.ok) throw new Error(payload.error ?? "Could not load connectors.");
    setConnectors(payload.data ?? []);
  }, []);

  const loadTrending = async (
    period = trendingPeriod,
    language = trendingLanguage,
    spokenLanguage = trendingSpokenLanguage,
  ) => {
    setTrendingLoading(true);
    setTrendingError("");
    setTrendingRepositories([]);
    setTrendingFeedUrl("");
    setTrendingGeneratedAt(null);
    try {
      const params = new URLSearchParams({ period, language, spokenLanguage });
      const response = await fetch(`/api/projects/trending?${params}`);
      const payload = await response.json() as TrendingResponse & { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Could not load GitHub Trending RSS.");
      setTrendingRepositories(payload.data);
      setTrendingLanguages(payload.languages);
      setTrendingFeedUrl(payload.feedUrl);
      setTrendingGeneratedAt(payload.generatedAt);
    } catch (cause) {
      setTrendingError(cause instanceof Error ? cause.message : "Could not load GitHub Trending RSS.");
    } finally {
      setTrendingLoading(false);
    }
  };

  const loadSourceLibrary = useCallback(async () => {
    setSourceLibraryLoading(true);
    setSourceLibraryError("");
    try {
      const response = await fetch("/api/source-library", { cache: "no-store" });
      const payload = await response.json() as SourceLibraryResponse;
      if (!response.ok || !payload.data) {
        throw new Error(payload.error ?? "Could not load the RSS source library.");
      }
      setSourceLibrary(payload.data);
      setCanAddLibrarySources(payload.canAddSources === true);
    } catch (cause) {
      setSourceLibraryError(cause instanceof Error ? cause.message : "Could not load the RSS source library.");
    } finally {
      setSourceLibraryLoading(false);
    }
  }, []);

  const toggleLibrarySubscription = async (entry: SourceLibraryEntry) => {
    setUpdatingLibraryId(entry.id);
    setSourceLibraryError("");
    try {
      const response = await fetch(`/api/source-library/${entry.id}`, {
        method: entry.isSubscribed ? "DELETE" : "POST",
      });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Could not update this RSS subscription.");
      setSourceLibrary((current) => current.map((item) => item.id === entry.id
        ? { ...item, isSubscribed: !entry.isSubscribed }
        : item));
      if (entry.isSubscribed) {
        toast.success(t("RSS source removed from your feeds"));
      } else {
        try {
          const ingestionResponse = await fetch("/api/ingestion/refresh", { method: "POST" });
          const ingestionPayload = await ingestionResponse.json() as { error?: string; requestedAt?: string };
          if (!ingestionResponse.ok || !ingestionPayload.requestedAt) {
            throw new Error(ingestionPayload.error ?? "Could not start RSS ingestion.");
          }
          toast.success(t("RSS source added and ingestion started"));
        } catch (cause) {
          const ingestionError = cause instanceof Error ? cause.message : "Could not start RSS ingestion.";
          const message = `${t("RSS source was added, but ingestion could not be started")}: ${ingestionError}`;
          setSourceLibraryError(message);
          toast.error(message);
        }
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not update this RSS subscription.";
      setSourceLibraryError(message);
      toast.error(message);
    } finally {
      setUpdatingLibraryId(null);
    }
  };

  const addLibrarySource = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingLibrarySource(true);
    setSourceLibraryError("");
    try {
      const response = await fetch("/api/source-library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...newLibrarySource,
          publisher: publisherSelection === NEW_PUBLISHER_VALUE ? newPublisherName : publisherSelection.replace(/^existing:/, ""),
        }),
      });
      const payload = await response.json() as { data?: SourceLibraryEntry; error?: string };
      if (!response.ok || !payload.data) {
        throw new Error(payload.error ?? "Could not add this RSS source.");
      }
      const addedEntry = payload.data;
      setSourceLibrary((current) => [...current, addedEntry]);
      setPublisherSelection("");
      setNewPublisherName("");
      setNewLibrarySource({ title: "", url: "" });
      setAddLibraryDialogOpen(false);
      toast.success(t("RSS source added to shared library"));
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not add this RSS source.";
      setSourceLibraryError(message);
      toast.error(message);
    } finally {
      setSavingLibrarySource(false);
    }
  };

  const refresh = useCallback(async () => {
    setError("");
    setLoading(true);
    try { await Promise.all([loadProjects(), loadConnectors()]); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load Discover."); }
    finally { setLoading(false); }
  }, [loadConnectors, loadProjects]);

  useEffect(() => {
    const timer = setTimeout(() => void refresh(), 0);
    return () => clearTimeout(timer);
  }, [refresh]);

  const saveConnector = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true); setError(""); setMessage("");
    try {
      const response = await fetch(editingId ? `/api/connectors/${editingId}` : "/api/connectors", { method: editingId ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, config }) });
      const payload = await response.json() as { data?: ConnectorConfig; error?: string };
      if (!response.ok || !payload.data) throw new Error(payload.error ?? "Could not save connector.");
      if (editingId) setConnectors((current) => current.map((item) => item.id === editingId ? { ...item, name, config } : item));
      else setConnectors((current) => [...current, payload.data!]);
      setEditingId(null);
      setName("GitHub discovery");
      setConfig(EMPTY_CONFIG);
      setMessage(editingId ? "GitHub search updated." : "GitHub search saved. Start a sync to load projects.");
      toast.success(editingId ? "GitHub search updated" : "GitHub search saved");
    } catch (cause) { const message = cause instanceof Error ? cause.message : "Could not save connector."; setError(message); toast.error(message); }
    finally { setSaving(false); }
  };

  const editConnector = (connector: ConnectorConfig) => {
    setEditingId(connector.id);
    setName(connector.name);
    setConfig({ ...EMPTY_CONFIG, ...connector.config });
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const syncConnector = async (connectorId: string) => {
    setSyncing(connectorId); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/connectors/${connectorId}/sync`, { method: "POST" });
      const payload = await response.json() as { data?: { fetched: number; inserted: number; updated: number }; error?: string };
      if (!response.ok) throw new Error(payload.error ?? "GitHub sync failed.");
      setMessage(`GitHub sync complete: ${payload.data?.fetched ?? 0} repositories · ${payload.data?.inserted ?? 0} new · ${payload.data?.updated ?? 0} updated.`);
      toast.success("GitHub sync completed");
      await Promise.all([loadProjects(), loadConnectors()]);
    } catch (cause) { const message = cause instanceof Error ? cause.message : "GitHub sync failed."; setError(message); toast.error(message); await loadConnectors(); }
    finally { setSyncing(null); }
  };

  const toggleConnector = async (connector: ConnectorConfig) => {
    try {
      const response = await fetch(`/api/connectors/${connector.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: !connector.enabled }) });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Could not update connector.");
      await loadConnectors();
      toast.success(`Search ${connector.enabled ? "disabled" : "enabled"}`);
    } catch (cause) { const message = cause instanceof Error ? cause.message : "Could not update connector."; setError(message); toast.error(message); }
  };

  const deleteConnector = async (connector: ConnectorConfig) => {
    if (!window.confirm(`Remove “${connector.name}” and its saved projects?`)) return;
    try {
      const response = await fetch(`/api/connectors/${connector.id}`, { method: "DELETE" });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Could not remove connector.");
      await Promise.all([loadConnectors(), loadProjects()]);
      toast.success(`Search “${connector.name}” removed`);
    } catch (cause) { const message = cause instanceof Error ? cause.message : "Could not remove connector."; setError(message); toast.error(message); }
  };

  const activeFilters = useMemo(() => [search, language, sort].join("|"), [search, language, sort]);
  useEffect(() => {
    const timer = setTimeout(() => { if (!loading) void loadProjects().catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load projects.")); }, 250);
    return () => clearTimeout(timer);
  }, [activeFilters]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-10 border-b border-border/70 bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-3 sm:px-5 py-3">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3"><Link href="/" className="rounded-lg p-2 text-muted-foreground hover:bg-muted" aria-label={t("Back to FastNews")}><ArrowLeft size={18} /></Link><div className="min-w-0"><Breadcrumbs items={[{ label: "FastNews", href: "/" }, { label: "Discover", href: "/discover/connectors" }, { label: "Projects" }]} loading={loading} /></div></div>
          <nav className="flex flex-wrap items-center gap-1 sm:gap-2"><Link href="/discover/connectors" className="rounded-lg px-2 sm:px-3 py-2 text-xs sm:text-sm text-muted-foreground hover:bg-muted">{t("Connectors")}</Link><Link href="/" className="rounded-lg px-2 sm:px-3 py-2 text-xs sm:text-sm text-muted-foreground hover:bg-muted">{t("News Feed")}</Link><Link href="/settings" className="rounded-lg px-2 sm:px-3 py-2 text-xs sm:text-sm text-muted-foreground hover:bg-muted">{t("Settings")}</Link></nav>
        </div>
      </header>
      <div className="mx-auto grid max-w-7xl gap-6 px-3 py-5 sm:gap-8 sm:px-5 sm:py-8 lg:grid-cols-[300px_1fr]">
        <aside className="space-y-5">
          <div><p className="text-xs font-semibold uppercase tracking-wider text-primary">{t("Discover")}</p><h1 className="mt-1 text-2xl font-bold">{t("Projects")}</h1><p className="mt-2 text-sm text-muted-foreground">{t("Search public repositories or browse GitHub Trending RSS.")}</p></div>
          <section id="add-connector" className="rounded-2xl border border-border bg-card p-4">
            <h2 className="flex items-center gap-2 font-semibold"><Github size={17} />{t("Add GitHub search")}</h2>
            <p className="mt-1 text-xs text-muted-foreground">{t("Searches public repositories only. Up to 50 results are saved per sync.")}</p>
            <form ref={formRef} className="mt-4 space-y-3" onSubmit={(event) => void saveConnector(event)}>
              <label className="block text-xs font-medium">{t("Search name")}<Input className="mt-1" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required /></label>
              <label className="block text-xs font-medium">{t("GitHub query")}<Input className="mt-1" placeholder={t("e.g. stars:>1000")} value={config.query} onChange={(event) => setConfig((current) => ({ ...current, query: event.target.value }))} maxLength={180} /></label>
              <div className="grid grid-cols-2 gap-2"><label className="block text-xs font-medium">{t("Topic")}<Input className="mt-1" placeholder="machine-learning" value={config.topic} onChange={(event) => setConfig((current) => ({ ...current, topic: event.target.value }))} maxLength={50} /></label><label className="block text-xs font-medium">{t("Language")}<Input className="mt-1" placeholder="Python" value={config.language} onChange={(event) => setConfig((current) => ({ ...current, language: event.target.value }))} maxLength={40} /></label></div>
              <div className="grid grid-cols-2 gap-2"><label className="block text-xs font-medium">{t("Rank by")}<select value={config.sort} onChange={(event) => setConfig((current) => ({ ...current, sort: event.target.value as typeof current.sort }))} className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm"><option value="stars">{t("Stars")}</option><option value="forks">{t("Forks")}</option><option value="updated">{t("Recently updated")}</option></select></label><label className="block text-xs font-medium">{t("Result count")}<select value={config.resultLimit} onChange={(event) => setConfig((current) => ({ ...current, resultLimit: Number(event.target.value) }))} className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm">{[10, 20, 30, 50].map((count) => <option key={count} value={count}>{count}</option>)}</select></label></div>
              <Button type="submit" disabled={saving} className="w-full">{saving ? <Loader2 size={15} className="mr-2 animate-spin" /> : <Plus size={15} className="mr-2" />}{editingId ? t("Update search") : t("Save search")}</Button>
              {editingId && <Button type="button" variant="ghost" className="w-full" onClick={() => { setEditingId(null); setName("GitHub discovery"); setConfig(EMPTY_CONFIG); }}>{t("Cancel editing")}</Button>}
            </form>
          </section>
          <section className="space-y-2">
            <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">{t("Saved searches")}</h2><Button variant="ghost" size="icon" aria-label={t("Refresh projects")} onClick={() => void refresh()}><RefreshCw size={15} /></Button></div>
            {connectors.length === 0 ? <p className="rounded-xl border border-dashed border-border p-3 text-xs text-muted-foreground">{t("Save a search above to get started.")}</p> : connectors.map((connector) => <div key={connector.id} className="rounded-xl border border-border bg-card p-3"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate text-sm font-medium">{connector.name}</p><p className="mt-0.5 truncate text-xs text-muted-foreground">{connector.config.query || t("All public repos")}{connector.config.topic && ` · ${t("topic")}:${connector.config.topic}`}{connector.config.language && ` · ${connector.config.language}`}</p></div><div className="flex"><button onClick={() => editConnector(connector)} aria-label={`${t("Edit")} ${connector.name}`} className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"><Settings size={14} /></button><button onClick={() => void deleteConnector(connector)} aria-label={`${t("Remove")} ${connector.name}`} className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-destructive"><Trash2 size={14} /></button></div></div><div className="mt-3 flex items-center justify-between gap-2"><button onClick={() => void toggleConnector(connector)} className={`text-xs ${connector.enabled ? "text-emerald-600" : "text-muted-foreground"}`}>{connector.enabled ? t("Enabled") : t("Disabled")}</button><Button size="sm" variant="outline" disabled={!connector.enabled || syncing === connector.id} onClick={() => void syncConnector(connector.id)}>{syncing === connector.id ? <Loader2 size={13} className="mr-1 animate-spin" /> : <RefreshCw size={13} className="mr-1" />}{t("Sync")}</Button></div><p className="mt-2 text-[11px] text-muted-foreground">{connector.lastRun ? `${t(connector.lastRun.status)} · ${new Date(connector.lastRun.startedAt).toLocaleString(systemLanguage === "vi" ? "vi-VN" : "en-US")}` : t("Not synced yet")}</p>{connector.lastRun?.status === "failed" && <p className="mt-1 text-xs text-destructive">{t(connector.lastRun.errorMessage ?? "")}</p>}</div>)}
          </section>
        </aside>
        <section className="min-w-0">
          <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label={t("Discovery modes")}>
            <button type="button" role="tab" aria-selected={view === "search"} onClick={() => setView("search")} className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${view === "search" ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}><Github size={15} />{t("Repository search")}</button>
            <button type="button" role="tab" aria-selected={view === "trending"} onClick={() => { setView("trending"); void loadTrending(); }} className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${view === "trending" ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}><Rss size={15} />{t("Trending RSS")}</button>
            <button type="button" role="tab" aria-selected={view === "library"} onClick={() => { setView("library"); void loadSourceLibrary(); }} className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${view === "library" ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}><BookOpen size={15} />{t("RSS Library")}</button>
          </div>
          {view === "search" ? (
            <>
              <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between"><div><h2 className="text-xl font-bold">{t("Repository discovery")}</h2><p className="mt-1 text-sm text-muted-foreground">{t("GitHub Search results are ranked by the selected criterion, not a trending feed.")}</p></div><div className="text-xs text-muted-foreground">{projects.length} {t("saved projects")}</div></div>
              <div className="grid gap-2 py-4 sm:grid-cols-[1fr_180px_180px]"><div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" aria-label={t("Search saved projects")} placeholder={t("Search repositories")} value={search} onChange={(event) => setSearch(event.target.value)} /></div><select aria-label={t("Filter by language")} value={language} onChange={(event) => setLanguage(event.target.value)} className="h-10 rounded-md border border-input bg-background px-3 text-sm"><option value="">{t("All languages")}</option>{languages.map((item) => <option key={item} value={item}>{item}</option>)}</select><select aria-label={t("Sort projects")} value={sort} onChange={(event) => setSort(event.target.value)} className="h-10 rounded-md border border-input bg-background px-3 text-sm"><option value="stars">{t("Most stars")}</option><option value="updated">{t("Recently updated")}</option><option value="name">{t("Name A–Z")}</option></select></div>
              {message && <p className="mb-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-sm text-emerald-700" role="status">{t(message)}</p>}{error && <p className="mb-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{t(error)}</p>}
              {loading ? <div className="grid gap-3 md:grid-cols-2">{Array.from({ length: 6 }, (_, index) => <div key={index} className="h-40 animate-pulse rounded-2xl border border-border bg-muted/40" />)}</div> : projects.length === 0 ? <div className="rounded-2xl border border-dashed border-border px-6 py-16 text-center"><Github className="mx-auto text-muted-foreground" size={30} /><h3 className="mt-3 font-semibold">{t("No projects saved yet")}</h3><p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{t("Add a GitHub search and sync it to discover repositories. Search the saved projects here after the first sync.")}</p></div> : <div className="grid gap-3 md:grid-cols-2">{projects.map((project) => <article key={project.id} className="flex min-h-40 flex-col rounded-2xl border border-border bg-card p-4 transition-shadow hover:shadow-md"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><a href={project.canonicalUrl} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1.5 font-semibold text-primary hover:underline"><span className="truncate">{project.fullName}</span><ExternalLink size={13} className="shrink-0" /></a><p className="mt-2 line-clamp-2 min-h-10 text-sm text-muted-foreground">{project.description || t("No description provided.")}</p></div></div><div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground"><span className="inline-flex items-center gap-1"><Star size={13} className="text-amber-500" />{formatCount(project.stars)}</span><span className="inline-flex items-center gap-1"><ArrowDownWideNarrow size={13} />{formatCount(project.forks)} {t("forks")}</span>{project.language && <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-primary" />{project.language}</span>}{project.upstreamUpdatedAt && <span>{t("Updated")} {new Date(project.upstreamUpdatedAt).toLocaleDateString(systemLanguage === "vi" ? "vi-VN" : "en-US")}</span>}</div>{project.topics.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{project.topics.slice(0, 5).map((topic) => <span key={topic} className="rounded-full bg-primary/8 px-2 py-0.5 text-[10px] text-primary">{topic}</span>)}</div>}</article>)}</div>}
            </>
          ) : view === "trending" ? (
            <>
              <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
                <div><h2 className="text-xl font-bold">{t("GitHub Trending RSS")}</h2><p className="mt-1 text-sm text-muted-foreground">{t("Browse trending repositories from the daily feeds generated by the linked open-source project.")}</p></div>
                {trendingFeedUrl && <a href={trendingFeedUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">{t("Open RSS feed")}<ExternalLink size={13} /></a>}
              </div>
              <div className="grid gap-3 py-4 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block text-xs font-medium">{t("Trending period")}<select value={trendingPeriod} onChange={(event) => { const next = event.target.value as TrendingPeriod; setTrendingPeriod(next); void loadTrending(next, trendingLanguage, trendingSpokenLanguage); }} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="daily">{t("Daily")}</option><option value="weekly">{t("Weekly")}</option><option value="monthly">{t("Monthly")}</option></select></label>
                <label className="block text-xs font-medium">{t("Repository language")}<select value={trendingLanguage} onChange={(event) => { const next = event.target.value; setTrendingLanguage(next); void loadTrending(trendingPeriod, next, trendingSpokenLanguage); }} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="all">{t("All languages")}</option>{trendingLanguages.filter((item) => item.slug !== "all").map((item) => <option key={item.slug} value={item.slug}>{item.displayName}</option>)}</select></label>
                <label className="block text-xs font-medium">{t("README language")}<select value={trendingSpokenLanguage} onChange={(event) => { const next = event.target.value as "any" | "en"; setTrendingSpokenLanguage(next); void loadTrending(trendingPeriod, trendingLanguage, next); }} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="any">{t("Any language")}</option><option value="en">{t("English")}</option></select></label>
                <Button type="button" variant="outline" disabled={trendingLoading} onClick={() => void loadTrending()} className="self-end">{trendingLoading ? <Loader2 size={15} className="mr-2 animate-spin" /> : <RefreshCw size={15} className="mr-2" />}{t("Refresh feed")}</Button>
              </div>
              {trendingGeneratedAt && <p className="mb-3 text-xs text-muted-foreground">{t("Feed generated")} {new Date(trendingGeneratedAt).toLocaleString(systemLanguage === "vi" ? "vi-VN" : "en-US")} · {t("source refreshes daily")}.</p>}
              {trendingError && <p className="mb-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{t(trendingError)}</p>}
              {trendingLoading ? <div className="grid gap-3 md:grid-cols-2">{Array.from({ length: 6 }, (_, index) => <div key={index} className="h-32 animate-pulse rounded-2xl border border-border bg-muted/40" />)}</div> : trendingRepositories.length === 0 ? <div className="rounded-2xl border border-dashed border-border px-6 py-16 text-center"><Rss className="mx-auto text-muted-foreground" size={30} /><h3 className="mt-3 font-semibold">{t("No trending repositories found")}</h3><p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{t("The selected RSS feed did not contain any valid GitHub repositories. Try another language or period.")}</p></div> : <div className="grid gap-3 md:grid-cols-2">{trendingRepositories.map((repository) => <article key={repository.id} className="rounded-2xl border border-border bg-card p-0 transition-shadow hover:shadow-md"><button type="button" onClick={() => setSelectedTrendingRepository(repository)} aria-label={`${t("View details for")} ${repository.fullName}`} className="flex min-h-36 w-full flex-col p-4 text-left focus-visible:outline-2 focus-visible:outline-primary"><span className="relative mb-3 block aspect-video w-full overflow-hidden rounded-lg border border-border bg-muted/40"><Image src={repository.imageUrl} alt={repository.imageAlt} fill unoptimized sizes="(max-width: 768px) 100vw, 50vw" className="object-contain object-center" onError={(event) => { if (event.currentTarget.src !== repository.ownerAvatarUrl) event.currentTarget.src = repository.ownerAvatarUrl; else event.currentTarget.style.visibility = "hidden"; }} /></span><span className="flex w-full items-start justify-between gap-3"><span className="min-w-0 font-semibold text-primary">{repository.fullName}</span><span className="shrink-0 rounded-full bg-primary/10 px-2 py-1 text-xs font-medium text-primary">#{repository.rank}</span></span><span className="mt-2 line-clamp-3 text-sm text-muted-foreground">{repository.description || t("No description provided.")}</span></button></article>)}</div>}
            </>
          ) : (
            <>
              <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h2 className="text-xl font-bold">{t("RSS source library")}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{t("Add curated RSS sources to your own feeds. Your subscriptions are private to your account.")}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {canAddLibrarySources && (
                    <Button type="button" onClick={() => { setSourceLibraryError(""); setAddLibraryDialogOpen(true); }} className="self-start sm:self-auto">
                      <Plus size={15} className="mr-2" />{t("Add source")}
                    </Button>
                  )}
                  <Button type="button" variant="outline" disabled={sourceLibraryLoading} onClick={() => void loadSourceLibrary()} className="self-start sm:self-auto">
                    {sourceLibraryLoading ? <Loader2 size={15} className="mr-2 animate-spin" /> : <RefreshCw size={15} className="mr-2" />}
                    {t("Refresh library")}
                  </Button>
                </div>
              </div>
              <p className="py-3 text-xs text-muted-foreground">{t("Removing a source stops future ingestion. Its saved articles stay in your account.")}</p>
              {sourceLibraryError && <p className="mb-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{t(sourceLibraryError)}</p>}
              {sourceLibraryLoading && sourceLibrary.length === 0 ? (
                <div className="grid gap-3 md:grid-cols-2">{Array.from({ length: 3 }, (_, index) => <div key={index} className="h-28 animate-pulse rounded-2xl border border-border bg-muted/40" />)}</div>
              ) : sourceLibrary.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border px-6 py-16 text-center"><Rss className="mx-auto text-muted-foreground" size={30} /><p className="mt-3 text-sm text-muted-foreground">{t("No sources are available in the library yet.")}</p></div>
              ) : (
                <div className="space-y-4 pt-4">
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
                    <div className="relative">
                      <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        aria-label={t("Search RSS library")}
                        placeholder={t("Search publishers, feeds, or URLs")}
                        value={librarySearch}
                        onChange={(event) => setLibrarySearch(event.target.value)}
                        className="pl-9"
                      />
                    </div>
                    <select
                      aria-label={t("Filter by publisher")}
                      value={libraryPublisherFilter}
                      onChange={(event) => setLibraryPublisherFilter(event.target.value)}
                      className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                    >
                      <option value="">{t("All publishers")}</option>
                      {libraryPublishers.map((publisher) => <option key={publisher} value={publisher}>{publisher}</option>)}
                    </select>
                  </div>
                  {libraryPublisherGroups.length > 0 && (
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setCollapsedLibraryPublishers((current) => {
                            const next = new Set(current);
                            for (const publisher of libraryPublishers) {
                              if (allLibraryPublishersCollapsed) next.delete(publisher);
                              else next.add(publisher);
                            }
                            return next;
                          });
                        }}
                      >
                        <ChevronDown size={14} className={`mr-1.5 transition-transform ${allLibraryPublishersCollapsed ? "-rotate-90" : "rotate-180"}`} />
                        {t(allLibraryPublishersCollapsed ? "Expand all publishers" : "Collapse all publishers")}
                      </Button>
                    </div>
                  )}
                  {libraryPublisherGroups.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
                      {t("No RSS sources match your filters.")}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {libraryPublisherGroups.map(([publisher, entries], index) => {
                        const collapsed = collapsedLibraryPublishers.has(publisher);
                        const groupId = `rss-library-publisher-${index}`;
                        return (
                          <section key={publisher} aria-label={publisher}>
                            <button
                              type="button"
                              aria-expanded={!collapsed}
                              onClick={() => setCollapsedLibraryPublishers((current) => {
                                const next = new Set(current);
                                if (next.has(publisher)) next.delete(publisher);
                                else next.add(publisher);
                                return next;
                              })}
                              className="flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-left hover:bg-muted/40"
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <ChevronDown size={15} className={`shrink-0 transition-transform ${collapsed ? "-rotate-90" : ""}`} />
                                <span className="truncate text-sm font-semibold">{publisher}</span>
                              </span>
                              <span className="shrink-0 text-xs text-muted-foreground">{entries.length} {t("feeds")}</span>
                            </button>
                            {!collapsed && (
                              <div id={groupId} className="mt-3 grid gap-3 md:grid-cols-2">
                                {entries.map((entry) => (
                                  <article key={entry.id} className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-card p-4">
                                    <div className="min-w-0">
                                      <h4 className="font-medium">{entry.title}</h4>
                                      <p className="mt-1 text-xs text-muted-foreground">{t(entry.category)}</p>
                                      <a href={entry.url} target="_blank" rel="noopener noreferrer" className="mt-1 block break-all text-xs text-muted-foreground hover:text-primary">{entry.url}</a>
                                    </div>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant={entry.isSubscribed ? "outline" : "default"}
                                      disabled={updatingLibraryId === entry.id}
                                      onClick={() => void toggleLibrarySubscription(entry)}
                                      className="self-start"
                                    >
                                      {updatingLibraryId === entry.id
                                        ? <Loader2 size={14} className="mr-1.5 animate-spin" />
                                        : entry.isSubscribed ? <Trash2 size={14} className="mr-1.5" /> : <Plus size={14} className="mr-1.5" />}
                                      {t(entry.isSubscribed ? "Remove from my feeds" : "Add to my feeds")}
                                    </Button>
                                  </article>
                                ))}
                              </div>
                            )}
                          </section>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
      {selectedTrendingRepository && (
        <TrendingRepositoryDialog
          key={selectedTrendingRepository.id}
          repository={selectedTrendingRepository}
          period={trendingPeriod}
          language={trendingLanguage}
          spokenLanguage={trendingSpokenLanguage}
          generatedAt={trendingGeneratedAt}
          onClose={() => setSelectedTrendingRepository(null)}
        />
      )}
      <Dialog open={addLibraryDialogOpen} onOpenChange={setAddLibraryDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Add RSS source to shared library")}</DialogTitle>
            <DialogDescription>{t("This source will be shared with all users. You can subscribe to it after adding.")}</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={(event) => void addLibrarySource(event)}>
            <label className="block text-xs font-medium">
              {t("Publisher")}
              <select
                className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={publisherSelection}
                onChange={(event) => setPublisherSelection(event.target.value)}
                required
              >
                <option value="" disabled>{t("Select a publisher")}</option>
                {libraryPublishers.length > 0 && (
                  <optgroup label={t("Current publishers")}>
                    {libraryPublishers.map((publisher) => (
                      <option key={publisher} value={`existing:${publisher}`}>{publisher}</option>
                    ))}
                  </optgroup>
                )}
                <option value={NEW_PUBLISHER_VALUE}>{t("Add a new publisher")}</option>
              </select>
            </label>
            {publisherSelection === NEW_PUBLISHER_VALUE && (
              <label className="block text-xs font-medium">
                {t("New publisher name")}
                <Input
                  className="mt-1"
                  value={newPublisherName}
                  onChange={(event) => setNewPublisherName(event.target.value)}
                  maxLength={100}
                  required
                />
              </label>
            )}
            <label className="block text-xs font-medium">
              {t("Feed title")}
              <Input
                className="mt-1"
                value={newLibrarySource.title}
                onChange={(event) => setNewLibrarySource((current) => ({ ...current, title: event.target.value }))}
                maxLength={200}
                required
              />
            </label>
            <label className="block text-xs font-medium">
              {t("RSS URL")}
              <Input
                className="mt-1"
                type="url"
                value={newLibrarySource.url}
                onChange={(event) => setNewLibrarySource((current) => ({ ...current, url: event.target.value }))}
                maxLength={2048}
                required
              />
            </label>
            <p className="text-xs text-muted-foreground">{t("The URL must be a public HTTP or HTTPS address without embedded credentials.")}</p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={savingLibrarySource} onClick={() => setAddLibraryDialogOpen(false)}>
                {t("Cancel")}
              </Button>
              <Button type="submit" disabled={savingLibrarySource}>
                {savingLibrarySource ? <Loader2 size={14} className="mr-1.5 animate-spin" /> : <Plus size={14} className="mr-1.5" />}
                {t("Add source")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </main>
  );
}
