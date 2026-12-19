"use client";

/**
 * src/app/settings/page.tsx — Settings page.
 *
 * Add/edit RSS sources, view ingestion run status and feed health.
 * Single-user: no authentication required.
 */

import { useState, useEffect, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  Rss,
  Plus,
  Trash2,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Database,
  RefreshCw,
  Settings as SettingsIcon,
  SlidersHorizontal,
  Sparkles,
  Cpu,
  Bot,
  Laptop,
  FolderOpen,
  Pencil,
  KeyRound,
  Eye,
  EyeOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { allocateSourceArticleLimits } from "@/lib/sourceLimits";
import { AI_MODELS } from "@/lib/preferences";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ThemeToggle } from "@/components/ThemeToggle";
import { ConnectorSourceManager } from "@/components/settings/ConnectorSourceManager";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { useLanguage } from "@/components/LanguageProvider";
import { isSystemLanguage, type SystemLanguage } from "@/lib/i18n";
import { GITHUB_BLOG_FEED, isGitHubBlogFeedUrl } from "@/lib/githubBlogFeeds";
import {
  AUSTRALIAN_NEWS_CATEGORY,
  AUSTRALIAN_NEWS_FEEDS,
  isAustralianNewsFeedUrl,
} from "@/lib/australianNewsFeeds";
import { canonicalizeUrl } from "@/lib/urlUtils";
import { toast } from "sonner";

type Source = {
  id: string;
  title: string;
  url: string;
  category: string;
  categoryId: string;
  categoryColor?: string | null;
  lastFetched: Date | null;
  errorCount: number;
  fetchError: string | null;
  maxArticlesPerRun: number | null;
  _count: { articles: number };
  health: { consecutiveFailures: number; lastSuccess: Date | null; lastError: string | null } | null;
};

type Run = {
  id: string;
  status: string;
  startedAt: Date;
  completedAt: Date | null;
  articleCount: number;
  newCount: number;
  errorCount: number;
  errorMessage: string | null;
  sourcesProcessed: number;
};

type RequestHistoryItem = {
  id: string;
  method: string;
  route: string;
  outcome: "success" | "partial" | "failed" | "skipped";
  statusCode: number | null;
  durationMs: number;
  message: string | null;
  createdAt: string;
};

type Preferences = {
  language: string;
  systemLanguage: SystemLanguage;
  retentionDays: number;
  maxArticlesPerRun: number;
  ingestionIntervalHours: 12 | 24;
  aiProvider: "gemini" | "groq" | "mock";
  aiModel: string;
  githubEnrichmentEnabled: boolean;
};

type ProviderStatus = {
  state: "available" | "missing_key" | "invalid_key" | "unreachable";
  models: string[];
};

type ProviderStatuses = Record<"gemini" | "groq" | "mock", ProviderStatus>;
type ProviderCredentialState = Record<"gemini" | "groq", boolean>;
type Folder = { id: string; name: string; slug: string; color: string | null; _count?: { sources: number } };

const INITIAL_PROVIDER_STATUSES: ProviderStatuses = {
  gemini: { state: "unreachable", models: [] },
  groq: { state: "unreachable", models: [] },
  mock: { state: "available", models: ["mock"] },
};

function providerStatusLabel(status: ProviderStatus, t: (message: string) => string): string {
  if (status.state === "available") return t("Connected");
  if (status.state === "missing_key") return t("Unavailable · API key missing");
  if (status.state === "invalid_key") return t("Unavailable · API key rejected");
  return t("Could not check connection");
}

function formatRelative(date: Date | null, language: SystemLanguage): string | null {
  if (!date) return "—";
  const d = new Date(date);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const relativeTime = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
  if (diffMins < 1) return relativeTime.format(0, "minute");
  if (diffMins < 60) return relativeTime.format(-diffMins, "minute");
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return relativeTime.format(-diffHours, "hour");
  const diffDays = Math.floor(diffHours / 24);
  return relativeTime.format(-diffDays, "day");
}

export default function SettingsPage() {
  const { setLanguage, t } = useLanguage();
  const [activeTab, setActiveTab] = useState("sources");
  const [sources, setSources] = useState<Source[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [folderDialogOpen, setFolderDialogOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderColor, setNewFolderColor] = useState("#6366f1");
  const [savingFolder, setSavingFolder] = useState(false);
  const [savingFolderId, setSavingFolderId] = useState<string | null>(null);
  const [folderDrafts, setFolderDrafts] = useState<Record<string, { name: string; color: string }>>({});
  const [runs, setRuns] = useState<Run[]>([]);
  const [requestHistory, setRequestHistory] = useState<RequestHistoryItem[]>([]);
  const [historyError, setHistoryError] = useState(false);
  const [lastSuccessfulUpdate, setLastSuccessfulUpdate] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<Preferences>({
    language: "vi",
    systemLanguage: "en",
    retentionDays: 45,
    maxArticlesPerRun: 20,
    ingestionIntervalHours: 12,
    aiProvider: "groq",
    aiModel: "openai/gpt-oss-20b",
    githubEnrichmentEnabled: true,
  });
  const [providerStatuses, setProviderStatuses] = useState<ProviderStatuses>(INITIAL_PROVIDER_STATUSES);
  const [providerCredentials, setProviderCredentials] = useState<ProviderCredentialState>({ gemini: false, groq: false });
  const [providerKeyDrafts, setProviderKeyDrafts] = useState({ gemini: "", groq: "" });
  const [showProviderKey, setShowProviderKey] = useState(false);
  const [savingProviderKey, setSavingProviderKey] = useState<"gemini" | "groq" | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [providerKeyMessage, setProviderKeyMessage] = useState<string | null>(null);
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [preferencesMessage, setPreferencesMessage] = useState<string | null>(null);
  const [refreshingPreferences, setRefreshingPreferences] = useState(false);
  const [sourceLimitDrafts, setSourceLimitDrafts] = useState<Record<string, string>>({});
  const [savingSourceLimit, setSavingSourceLimit] = useState<string | null>(null);
  const [sourceLimitMessages, setSourceLimitMessages] = useState<Record<string, string>>({});
  const router = useRouter();
  const sourceAllocations = useMemo(
    () => allocateSourceArticleLimits(sources, preferences.maxArticlesPerRun),
    [sources, preferences.maxArticlesPerRun]
  );
  const hasGitHubBlogFeed = sources.some((source) => isGitHubBlogFeedUrl(source.url));
  const australianNewsSourcesByUrl = new Map(
    sources
      .filter((source) => isAustralianNewsFeedUrl(source.url))
      .map((source) => [canonicalizeUrl(source.url), source]),
  );
  const configuredAustralianNewsCount = AUSTRALIAN_NEWS_FEEDS.filter((feed) => {
    const source = australianNewsSourcesByUrl.get(canonicalizeUrl(feed.url));
    return source?.category === AUSTRALIAN_NEWS_CATEGORY;
  }).length;
  const hasAustralianNewsBundle = configuredAustralianNewsCount === AUSTRALIAN_NEWS_FEEDS.length;
  const selectedProviderStatus = providerStatuses[preferences.aiProvider];
  const selectedCredentialProvider = preferences.aiProvider === "gemini" ? "gemini" : "groq";
  const selectedModelAvailable = selectedProviderStatus.state === "available"
    && selectedProviderStatus.models.includes(preferences.aiModel);
  const fallbackProvider = preferences.aiProvider === "groq" ? "gemini" : "groq";
  const fallbackModel = preferences.aiProvider === "mock"
    ? undefined
    : AI_MODELS[fallbackProvider].find((model) => providerStatuses[fallbackProvider].models.includes(model));

  // Add source form
  const [newUrl, setNewUrl] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [adding, setAdding] = useState(false);
  const [addingGitHubBlogFeed, setAddingGitHubBlogFeed] = useState(false);
  const [addingAustralianNewsFeeds, setAddingAustralianNewsFeeds] = useState(false);

  const fetchSources = useCallback(async () => {
    try {
      const res = await fetch("/api/sources");
      if (!res.ok) throw new Error("Failed to load sources");
      const data = await res.json();
      setSources(data.data);
      setSourceLimitDrafts(Object.fromEntries(
        data.data.map((source: Source) => [source.id, source.maxArticlesPerRun == null ? "" : String(source.maxArticlesPerRun)])
      ));
    } catch {
      /* ignore */
    }
  }, []);

  const fetchFolders = useCallback(async () => {
    try {
      const res = await fetch("/api/categories");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load folders");
      const nextFolders = data.data as Folder[];
      setFolders(nextFolders);
      setFolderDrafts(Object.fromEntries(nextFolders.map((folder) => [folder.id, {
        name: folder.name,
        color: folder.color || "#6366f1",
      }])));
      if (nextFolders.length) setNewCategory((current) => current || nextFolders[0].name);
    } catch {
      /* Keep source management available if folder loading fails. */
    }
  }, []);

  const fetchRuns = useCallback(async () => {
    try {
      const res = await fetch("/api/runs");
      if (!res.ok) throw new Error("Failed to load runs");
      const data = await res.json();
      setRuns(data.data);
      setLastSuccessfulUpdate(data.lastSuccessfulUpdate);
    } catch {
      setError("Could not load ingestion history. Please try reloading the page.");
    }
  }, []);

  const fetchRequestHistory = useCallback(async () => {
    try {
      const response = await fetch("/api/request-history", { cache: "no-store" });
      if (!response.ok) throw new Error("History unavailable");
      const body = await response.json();
      setRequestHistory(body.data);
      setHistoryError(false);
    } catch {
      setHistoryError(true);
    }
  }, []);

  const fetchPreferences = useCallback(async (): Promise<Preferences | null> => {
    try {
      const res = await fetch("/api/preferences", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load preferences");
      const data = await res.json();
      setProviderStatuses(data.providerStatus ?? INITIAL_PROVIDER_STATUSES);
      setProviderCredentials(data.providerCredentials ?? { gemini: false, groq: false });
      const loaded = data.data as Preferences;
      if (!isSystemLanguage(loaded.systemLanguage)) {
        throw new Error("The system language preference is invalid");
      }
      const statuses = data.providerStatus ?? INITIAL_PROVIDER_STATUSES;
      const providerUnavailable = statuses[loaded.aiProvider].state !== "available";
      const configuredFallback: "gemini" | "groq" = loaded.aiProvider === "groq" ? "gemini" : "groq";
      const fallbackAvailable = statuses[configuredFallback].state === "available";
      const effective = providerUnavailable && fallbackAvailable
        ? {
            ...loaded,
            aiProvider: configuredFallback,
            aiModel: AI_MODELS[configuredFallback][0],
          }
        : loaded;
      setPreferences(effective);
      return effective;
    } catch {
      setError("Could not load preferences. Please try reloading the page.");
      return null;
    }
  }, []);

  useEffect(() => {
    // Data fetching on mount triggers state updates via the fetch helpers;
    // this is the standard React data-fetching pattern.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    Promise.all([fetchSources(), fetchRuns(), fetchRequestHistory(), fetchPreferences(), fetchFolders()]).finally(() => setInitialLoading(false));
  }, [fetchSources, fetchRuns, fetchRequestHistory, fetchPreferences, fetchFolders]);

  const handleCreateFolder = async (event: React.FormEvent) => {
    event.preventDefault();
    setSavingFolder(true);
    setError(null);
    try {
      const res = await fetch("/api/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newFolderName, color: newFolderColor }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not create folder");
      setNewCategory(data.data.name);
      setNewFolderName("");
      await fetchFolders();
      toast.success(`Folder “${data.data.name}” created`);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not create folder";
      setError(message);
      toast.error(message);
    } finally {
      setSavingFolder(false);
    }
  };

  const handleSaveFolder = async (folder: Folder) => {
    const draft = folderDrafts[folder.id];
    if (!draft) return;
    setSavingFolderId(folder.id);
    setError(null);
    try {
      const res = await fetch(`/api/categories/${folder.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not update folder");
      if (newCategory === folder.name) setNewCategory(data.data.name);
      await fetchFolders();
      await fetchSources();
      toast.success(`Folder “${data.data.name}” updated`);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not update folder";
      setError(message);
      toast.error(message);
    } finally {
      setSavingFolderId(null);
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setPreferencesMessage(null);
    setSavingPreferences(true);
    try {
      const res = await fetch("/api/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(preferences),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save settings");
      if (!isSystemLanguage(data.data.systemLanguage)) {
        throw new Error("The system language preference returned by the server is invalid");
      }
      setPreferences(data.data);
      setLanguage(data.data.systemLanguage);
      setPreferencesMessage(t("Settings saved. RSS scheduling and future ingestion runs will use these preferences."));
      toast.success(t("Settings saved"));
    } catch (err) {
      const message = err instanceof Error ? err.message : t("Could not save settings");
      setError(message);
      toast.error(message);
    } finally {
      setSavingPreferences(false);
    }
  };

  const handleToggleGitHubEnrichment = async () => {
    const nextPreferences = { ...preferences, githubEnrichmentEnabled: !preferences.githubEnrichmentEnabled };
    setPreferences(nextPreferences);
    setError(null);
    setSavingPreferences(true);
    try {
      const res = await fetch("/api/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextPreferences),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not update GitHub enrichment");
      setPreferences(data.data);
      toast.success(`GitHub enrichment ${data.data.githubEnrichmentEnabled ? "enabled" : "disabled"}`);
    } catch (cause) {
      setPreferences(preferences);
      const message = cause instanceof Error ? cause.message : "Could not update GitHub enrichment";
      setError(message);
      toast.error(message);
    } finally {
      setSavingPreferences(false);
    }
  };

  const handleSaveProviderKey = async (provider: "gemini" | "groq", clear = false) => {
    setError(null);
    setProviderKeyMessage(null);
    setSavingProviderKey(provider);
    try {
      const res = await fetch("/api/provider-credentials", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(clear ? { provider, clear: true } : { provider, apiKey: providerKeyDrafts[provider] }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save API key");
      setProviderKeyDrafts((current) => ({ ...current, [provider]: "" }));
      setProviderCredentials((current) => ({ ...current, [provider]: data.configured }));
      setProviderKeyMessage(`${provider === "groq" ? "Groq" : "Gemini"} key ${clear ? "removed" : "saved"}.`);
      await fetchPreferences();
      toast.success(`${provider === "groq" ? "Groq" : "Gemini"} API key ${clear ? "removed" : "saved"}`);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not save API key";
      setError(message);
      toast.error(message);
    } finally {
      setSavingProviderKey(null);
    }
  };

  const handleRefreshPreferences = async () => {
    setError(null);
    setPreferencesMessage(null);
    setRefreshingPreferences(true);
    const saved = await fetchPreferences();
    if (saved) {
      setPreferencesMessage(`${t("Saved settings loaded. Budget: ")}${saved.maxArticlesPerRun} ${t("articles per run")} · RSS every ${saved.ingestionIntervalHours} ${t("hours")}.`);
    }
    setRefreshingPreferences(false);
  };

  const handleSaveSourceLimit = async (source: Source) => {
    const draft = sourceLimitDrafts[source.id] ?? "";
    const value = draft.trim() === "" ? null : Number(draft);
    if (value !== null && (!Number.isInteger(value) || value < 1 || value > 50)) {
      setError("Per-source limit must be from 1 to 50, or blank to use the global limit.");
      return;
    }

    setError(null);
    setSavingSourceLimit(source.id);
    setSourceLimitMessages((current) => ({ ...current, [source.id]: "" }));
    try {
      const res = await fetch(`/api/sources/${source.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maxArticlesPerRun: value }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save source limit");
      setSources((current) => current.map((item) => item.id === source.id
        ? { ...item, maxArticlesPerRun: data.data.maxArticlesPerRun }
        : item));
      setSourceLimitMessages((current) => ({ ...current, [source.id]: value === null ? "Using global limit" : "Saved" }));
      toast.success(`Article limit saved for “${source.title}”`);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not save source limit";
      setError(message);
      toast.error(message);
    } finally {
      setSavingSourceLimit(null);
    }
  };

  const handleAddSource = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setAdding(true);
    try {
      const res = await fetch("/api/sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: newUrl.trim(),
          title: newTitle.trim() || undefined,
          category: newCategory.trim() || "Uncategorized",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to add source");
      setNewUrl("");
      setNewTitle("");
      setNewCategory("");
      await fetchSources();
      toast.success(`Source “${data.data.title}” added`);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to add source";
      setError(message);
      toast.error(message);
    } finally {
      setAdding(false);
    }
  };

  const handleAddGitHubBlogFeed = async () => {
    setError(null);
    setAddingGitHubBlogFeed(true);
    try {
      const res = await fetch("/api/sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(GITHUB_BLOG_FEED),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to add GitHub Blog feed");
      await Promise.all([fetchSources(), fetchFolders()]);
      toast.success(`“${data.data.title}” is now in your feeds`);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Failed to add GitHub Blog feed";
      setError(message);
      toast.error(message);
    } finally {
      setAddingGitHubBlogFeed(false);
    }
  };

  const handleAddAustralianNewsFeeds = async () => {
    setError(null);
    setAddingAustralianNewsFeeds(true);
    let addedCount = 0;
    let movedCount = 0;
    const failures: string[] = [];

    try {
      const categoryResponse = await fetch("/api/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: AUSTRALIAN_NEWS_CATEGORY }),
      });
      const categoryData = await categoryResponse.json() as {
        data?: { id?: string };
        error?: string;
      };
      if (!categoryResponse.ok || !categoryData.data?.id) {
        throw new Error(categoryData.error || "Could not create the Australian News category");
      }
      const categoryId = categoryData.data.id;

      for (const feed of AUSTRALIAN_NEWS_FEEDS) {
        try {
          const existingSource = australianNewsSourcesByUrl.get(canonicalizeUrl(feed.url));
          let sourceId = existingSource?.id;
          let sourceCategoryId = existingSource?.categoryId;
          if (!sourceId) {
            const response = await fetch("/api/sources", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                url: feed.url,
                title: feed.title,
                category: AUSTRALIAN_NEWS_CATEGORY,
              }),
            });
            const data = await response.json() as {
              data?: { id?: string; categoryId?: string };
              error?: string;
            };
            if (!response.ok || !data.data?.id || !data.data.categoryId) {
              throw new Error(data.error || "Could not add this feed");
            }
            if (response.status === 201) addedCount += 1;
            sourceId = data.data.id;
            sourceCategoryId = data.data.categoryId;
          }

          if (!sourceCategoryId) throw new Error("The feed has no category");
          if (sourceCategoryId !== categoryId) {
            const response = await fetch(`/api/sources/${sourceId}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ categoryId }),
            });
            const data = await response.json() as { error?: string };
            if (!response.ok) throw new Error(data.error || "Could not move feed to its category");
            movedCount += 1;
          }
        } catch (cause) {
          const detail = cause instanceof Error ? cause.message : "Unknown error";
          failures.push(`${feed.title}: ${detail}`);
        }
      }

      await Promise.all([fetchSources(), fetchFolders()]);
      if (failures.length > 0) {
        const message = `Australian News setup incomplete. Added ${addedCount}, moved ${movedCount}. ${failures.join("; ")}`;
        setError(message);
        toast.error(message);
      } else {
        const message = hasAustralianNewsBundle
          ? "Australian News feeds are already set up. Refresh All Feeds to fetch articles."
          : `Australian News ready: added ${addedCount}, moved ${movedCount}. Refresh All Feeds to fetch articles.`;
        toast.success(message);
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not set up Australian News feeds";
      setError(message);
      toast.error(message);
    } finally {
      setAddingAustralianNewsFeeds(false);
    }
  };

  const handleDeleteSource = async () => {
    if (
      !window.confirm(
        t("Deleting this source will delete its articles. Are you sure?")
      )
    )
      return;
    // No DELETE route yet; show informative error.
    setError("Deleting a source is not supported in this MVP yet.");
  };

  const statusColor = (status: string) => {
    switch (status) {
      case "completed": return "bg-green-500/10 text-green-500 border-green-500/20";
      case "partial": return "bg-amber-500/10 text-amber-500 border-amber-500/20";
      case "failed": return "bg-destructive/10 text-destructive border-destructive/20";
      default: return "bg-muted text-muted-foreground border-muted/30";
    }
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header className="flex-shrink-0 border-b border-border bg-background/50 backdrop-blur px-3 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <SettingsIcon size={16} />
          </div>
          <div>
            <h1 className="text-sm font-semibold text-foreground leading-none">{t("Settings")}</h1>
            <p className="text-[11px] text-muted-foreground leading-none">
              {t("Manage RSS feeds, ingestion history, and source health")}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle compact />
          <Button variant="outline" size="sm" onClick={() => router.push("/")}>{t("Back to reader")}</Button>
        </div>
      </header>

      <div className="shrink-0 border-b border-border px-4 py-2 sm:px-6">
        <Breadcrumbs items={[{ label: "FastNews", href: "/" }, { label: "Settings" }]} loading={initialLoading} loadingText={t("Loading settings…")} />
      </div>

      <div className="flex flex-1 overflow-hidden">
        <Tabs
          value={activeTab}
          onValueChange={setActiveTab}
          orientation="vertical"
          className="flex flex-1 overflow-hidden gap-0"
        >
          {/* Nav */}
          <aside className="hidden md:flex md:w-[200px] flex-col border-r border-border bg-muted/30">
            <nav className="p-4 space-y-1">
              <TabsList className="flex-col w-full gap-1">
                <TabsTrigger value="sources" className="w-full text-left">
                  <div className="flex items-center gap-2">
                    <Rss size={14} />
                    {t("RSS Sources")}
                  </div>
                </TabsTrigger>
                <TabsTrigger value="runs" className="w-full text-left">
                  <div className="flex items-center gap-2">
                    <Database size={14} />
                    {t("Ingestion history")}
                  </div>
                </TabsTrigger>
                <TabsTrigger value="ai" className="w-full text-left">
                  <div className="flex items-center gap-2"><Sparkles size={14} />{t("AI Provider")}</div>
                </TabsTrigger>
                <TabsTrigger value="preferences" className="w-full text-left">
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal size={14} />
                    {t("Preferences")}
                  </div>
                </TabsTrigger>
              </TabsList>
            </nav>
          </aside>

          <main className="flex flex-1 flex-col min-w-0 overflow-hidden">
            <nav aria-label={t("Settings sections")} className="border-b border-border px-3 py-2 md:hidden">
              <div role="tablist" aria-label={t("Settings sections")} className="grid w-full grid-cols-4 gap-1 rounded-lg bg-muted p-1">
                {[
                  ["sources", "Sources"],
                  ["runs", "Runs"],
                  ["ai", "AI"],
                  ["preferences", "Preferences"],
                ].map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === value}
                    onClick={() => setActiveTab(value)}
                    className={`rounded-md px-2 py-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${activeTab === value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}
                  >
                    {t(label)}
                  </button>
                ))}
              </div>
            </nav>
            <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-8">
            <TabsContent value="sources">
              <div className="space-y-4">
                <ConnectorSourceManager />
                <Card>
                  <CardHeader className="py-3">
                    <CardTitle className="text-sm">{t("GitHub RSS enrichment")}</CardTitle>
                    <p className="mt-1 text-xs text-muted-foreground">{t("Add stars, forks, and repository topics to GitHub RSS articles when a specific repository can be identified. Changes apply to future ingestion runs.")}</p>
                  </CardHeader>
                  <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-0">
                    <span className="text-sm">{t("Enable GitHub enrichment")}</span>
                    <Button
                      type="button"
                      variant={preferences.githubEnrichmentEnabled ? "default" : "outline"}
                      aria-pressed={preferences.githubEnrichmentEnabled}
                      disabled={savingPreferences}
                      onClick={() => void handleToggleGitHubEnrichment()}
                    >
                      {preferences.githubEnrichmentEnabled ? t("Enabled") : t("Disabled")}
                    </Button>
                  </CardContent>
                </Card>
                <Card className="overflow-hidden border-primary/25 bg-gradient-to-br from-primary/5 via-background to-muted/30">
                  <CardHeader className="flex flex-row items-start gap-3 py-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <Rss size={17} />
                    </div>
                    <div className="min-w-0">
                      <CardTitle className="text-sm">{t("GitHub Blog · all topics")}</CardTitle>
                      <p className="mt-1 text-xs text-muted-foreground">{t("AI & ML, developer skills, open source, and GitHub news in one feed.")}</p>
                    </div>
                  </CardHeader>
                  <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-0">
                    <p className="min-w-0 flex-1 text-xs leading-relaxed text-muted-foreground">
                      {t("GitHub currently redirects its section RSS links to this full feed. Adding it once avoids duplicate articles. After adding, refresh All Feeds to fetch its latest posts.")}
                    </p>
                    <Button type="button" onClick={() => void handleAddGitHubBlogFeed()} disabled={addingGitHubBlogFeed || hasGitHubBlogFeed} className="shrink-0">
                      {addingGitHubBlogFeed ? <Loader2 size={14} className="mr-2 animate-spin" /> : hasGitHubBlogFeed ? <CheckCircle2 size={14} className="mr-2" /> : <Plus size={14} className="mr-2" />}
                      {addingGitHubBlogFeed ? t("Adding…") : hasGitHubBlogFeed ? t("Already in your feeds") : t("Add GitHub Blog")}
                    </Button>
                  </CardContent>
                </Card>
                <Card className="overflow-hidden border-emerald-500/25 bg-gradient-to-br from-emerald-500/[0.06] via-background to-muted/30">
                  <CardHeader className="py-3">
                    <CardTitle className="text-sm">{t("Australian News")} · 4 {t("feeds")}</CardTitle>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t("Add SBS News, the Sydney Morning Herald, The Age, and 7NEWS to one category. Matching story URLs from the SMH and The Age feeds are deduplicated during ingestion.")}
                    </p>
                  </CardHeader>
                  <CardContent className="space-y-3 pt-0">
                    <div className="grid gap-2 sm:grid-cols-2">
                      {AUSTRALIAN_NEWS_FEEDS.map((feed) => {
                        const source = australianNewsSourcesByUrl.get(canonicalizeUrl(feed.url));
                        const inCategory = source?.category === AUSTRALIAN_NEWS_CATEGORY;
                        return (
                          <div key={feed.url} className="min-w-0 rounded-lg border border-border bg-background/70 p-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-sm font-medium">{feed.title}</span>
                              <Badge variant={inCategory ? "default" : source ? "secondary" : "outline"} className="shrink-0 text-[10px]">
                                {inCategory ? t("Added") : source ? `${t("In")} ${source.category}` : t("Ready")}
                              </Badge>
                            </div>
                            <a
                              href={feed.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-1 block break-all text-[11px] leading-relaxed text-muted-foreground hover:text-primary"
                            >
                              {feed.url}
                            </a>
                          </div>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="min-w-0 flex-1 text-xs leading-relaxed text-muted-foreground">
                        {t("These sources are also added automatically the next time you refresh feeds. Use this button to add or organize them now.")}
                      </p>
                      <Button
                        type="button"
                        onClick={() => void handleAddAustralianNewsFeeds()}
                        disabled={addingAustralianNewsFeeds || hasAustralianNewsBundle}
                        className="shrink-0"
                      >
                        {addingAustralianNewsFeeds
                          ? <Loader2 size={14} className="mr-2 animate-spin" />
                          : hasAustralianNewsBundle
                            ? <CheckCircle2 size={14} className="mr-2" />
                            : <Plus size={14} className="mr-2" />}
                        {addingAustralianNewsFeeds
                          ? t("Adding feeds…")
                          : hasAustralianNewsBundle
                            ? t("Already set up")
                            : t("Add Australian News feeds")}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between py-2">
                    <CardTitle className="text-sm">{t("Add RSS source")}</CardTitle>
                  </CardHeader>
                  <CardContent className="p-4 space-y-3">
                    <form onSubmit={handleAddSource} className="space-y-3">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <Input
                          aria-label={t("RSS source URL")}
                          value={newUrl}
                          onChange={(e) => setNewUrl(e.target.value)}
                          placeholder="https://example.com/feed.xml"
                          className="h-9 text-sm"
                        />
                        <Input
                          aria-label={t("RSS source name (optional)")}
                          value={newTitle}
                          onChange={(e) => setNewTitle(e.target.value)}
                          placeholder={t("Source name (optional)")}
                          className="h-9 text-sm"
                        />
                        <Button type="button" variant="outline" className="h-9 justify-start gap-2 text-sm font-normal" onClick={() => setFolderDialogOpen(true)}>
                          <FolderOpen size={14} />
                          {newCategory || t("Choose folder")}
                          <Pencil size={12} className="ml-auto text-muted-foreground" />
                        </Button>
                      </div>
                      <Button
                        type="submit"
                        disabled={adding || !newUrl.trim()}
                        className="w-full"
                      >
                        {adding ? <Loader2 size={14} className="mr-2 animate-spin" /> : <Plus size={14} />}
                        {t("Add source")}
                      </Button>
                    </form>
                    <Dialog open={folderDialogOpen} onOpenChange={setFolderDialogOpen}>
                      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
                        <DialogHeader>
                          <DialogTitle>{t("Choose or manage folders")}</DialogTitle>
                          <DialogDescription>{t("Choose where to save this source, or add a folder and edit its name and color.")}</DialogDescription>
                        </DialogHeader>
                        <div className="space-y-2">
                          {folders.map((folder) => {
                            const draft = folderDrafts[folder.id] || { name: folder.name, color: folder.color || "#6366f1" };
                            return (
                              <div key={folder.id} className={`rounded-lg border p-3 ${newCategory === folder.name ? "border-primary bg-primary/5" : "border-border"}`}>
                                <button type="button" onClick={() => setNewCategory(folder.name)} className="flex w-full items-center gap-2 text-left text-sm font-medium">
                                  <FolderOpen size={15} style={{ color: folder.color || "#6366f1" }} />
                                  <span className="flex-1">{folder.name}</span>
                                  <span className="text-xs text-muted-foreground">{folder._count?.sources ?? 0} {t("Sources")}</span>
                                </button>
                                <div className="mt-2 flex items-center gap-2 border-t border-border pt-2">
                                  <Input aria-label={`${t("Folder name")} ${folder.name}`} value={draft.name} onChange={(event) => setFolderDrafts((current) => ({ ...current, [folder.id]: { ...draft, name: event.target.value } }))} className="h-8 text-xs" />
                                  <input aria-label={`${t("Folder color")} ${folder.name}`} type="color" value={draft.color} onChange={(event) => setFolderDrafts((current) => ({ ...current, [folder.id]: { ...draft, color: event.target.value } }))} className="h-8 w-10 cursor-pointer rounded border border-input bg-background p-1" />
                                  <Button type="button" size="sm" variant="outline" disabled={savingFolderId === folder.id} onClick={() => void handleSaveFolder(folder)}>
                                    {savingFolderId === folder.id ? <Loader2 size={13} className="animate-spin" /> : t("Save")}
                                  </Button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <form onSubmit={handleCreateFolder} className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                          <Input aria-label={t("New folder name")} value={newFolderName} onChange={(event) => setNewFolderName(event.target.value)} placeholder={t("New folder name")} className="h-9 min-w-36 flex-1" required />
                          <input aria-label={t("New folder color")} type="color" value={newFolderColor} onChange={(event) => setNewFolderColor(event.target.value)} className="h-9 w-11 cursor-pointer rounded border border-input bg-background p-1" />
                          <Button type="submit" disabled={savingFolder || !newFolderName.trim()}>
                            {savingFolder ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} {t("Add")}
                          </Button>
                        </form>
                        <Button type="button" onClick={() => setFolderDialogOpen(false)}>{t("Done")}</Button>
                      </DialogContent>
                    </Dialog>
                    {error && (
                      <div role="alert" className="rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
                        {error}
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="flex flex-row items-center justify-between py-2">
                    <CardTitle className="text-sm">{t("Feed list")} ({sources.length})</CardTitle>
                  </CardHeader>
                  <CardContent className="p-0">
                    <div className="border-t border-border divide-y divide-border">
                      {sources.length === 0 ? (
                        <div className="p-4 text-center text-sm text-muted-foreground">
                          {t("No RSS feeds yet. Add one above, then run ingestion.")}
                        </div>
                      ) : (
                        folders.map((folder) => {
                          const categorySources = sources.filter((source) => source.categoryId === folder.id);
                          if (!categorySources.length) return null;
                          return <section key={folder.id} aria-label={`${folder.name} sources`}>
                            <h3 className="flex items-center gap-2 border-b border-border bg-muted/40 px-3 py-2 text-xs font-semibold" style={{ color: folder.color || undefined }}>
                              <FolderOpen size={14} />{folder.name}<span className="text-muted-foreground">{categorySources.length}</span>
                            </h3>
                            {categorySources.map((s) => (
                          <div key={s.id} className="p-3 flex flex-wrap items-center justify-between gap-3 hover:bg-muted/50 transition-colors">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <h3 className="text-sm font-semibold text-foreground truncate">
                                  {s.title}
                                </h3>
                                <Badge variant="outline" className="text-[10px] px-2 py-0.5 border-current/25" style={{ color: s.categoryColor || undefined }}>
                                  {s.category}
                                </Badge>
                              </div>
                              <a
                                href={s.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[11px] text-primary underline truncate block mb-1"
                              >
                                {s.url}
                              </a>
                              <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                                <span>{s._count.articles} {t("Articles")}</span>
                                {s.lastFetched && (
                                  <span>· {t("Last fetched: ")}{formatRelative(s.lastFetched, preferences.systemLanguage)}</span>
                                )}
                                {s.errorCount > 0 && (
                                  <span className="text-destructive">{s.errorCount} {t("errors")}</span>
                                )}
                              </div>
                            </div>
                            <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto sm:flex-nowrap">
                              <label className="sr-only" htmlFor={`source-category-${s.id}`}>{t("Folder for")} {s.title}</label>
                              <select
                                id={`source-category-${s.id}`}
                                value={s.categoryId}
                                onChange={(event) => {
                                  const categoryId = event.target.value;
                                  const folder = folders.find((item) => item.id === categoryId);
                                  if (!folder) return;
                                  void (async () => {
                                    setSavingSourceLimit(s.id);
                                    setError(null);
                                    try {
                                      const res = await fetch(`/api/sources/${s.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ categoryId }) });
                                      const data = await res.json();
                                      if (!res.ok) throw new Error(data.error || "Could not move source");
                                      setSources((current) => current.map((item) => item.id === s.id ? { ...item, categoryId, category: folder.name, categoryColor: folder.color } : item));
                                      setSourceLimitMessages((current) => ({ ...current, [s.id]: `Moved to ${folder.name}` }));
                                      toast.success(`“${s.title}” moved to ${folder.name}`);
                                    } catch (cause) {
                                      const message = cause instanceof Error ? cause.message : "Could not move source";
                                      setError(message);
                                      toast.error(message);
                                    } finally {
                                      setSavingSourceLimit(null);
                                    }
                                  })();
                                }}
                                className="h-8 min-w-0 max-w-full flex-1 rounded-md border border-input bg-background px-2 text-xs sm:max-w-36 sm:flex-none"
                              >
                                {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
                              </select>
                              <label className="sr-only" htmlFor={`source-limit-${s.id}`}>{t("Article limit for")} {s.title}</label>
                              <Input
                                id={`source-limit-${s.id}`}
                                type="number"
                                min={1}
                                max={50}
                                step={1}
                                placeholder={String(sourceAllocations.get(s.id) ?? 0)}
                                value={sourceLimitDrafts[s.id] ?? ""}
                                onChange={(event) => setSourceLimitDrafts((current) => ({ ...current, [s.id]: event.target.value }))}
                                className="h-8 w-20 text-xs"
                                aria-describedby={`source-limit-help-${s.id}`}
                              />
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => void handleSaveSourceLimit(s)}
                                disabled={savingSourceLimit === s.id}
                                className="h-8 px-2 text-xs"
                              >
                                {savingSourceLimit === s.id ? <Loader2 size={12} className="animate-spin" /> : t("Save")}
                              </Button>
                              {s.health && s.health.consecutiveFailures > 0 && (
                                <AlertTriangle size={12} className="text-destructive" />
                              )}
                              {s.health && s.health.consecutiveFailures === 0 && (
                                <CheckCircle2 size={12} className="text-green-500" />
                              )}
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleDeleteSource()}
                                className="h-7 px-1.5 p-0"
                                title={t("Delete source")}
                                aria-label={`${t("Delete source")} ${s.title}`}
                              >
                                <Trash2 size={12} />
                              </Button>
                            </div>
                            <div className="w-full text-[10px] text-muted-foreground" id={`source-limit-help-${s.id}`}>
                              {sourceLimitDrafts[s.id] === "" ? `${t("Auto allocation: ")}${sourceAllocations.get(s.id) ?? 0} ${t("articles")}` : `${t("Custom allocation: ")}${sourceLimitDrafts[s.id]} ${t("articles")}`}
                              {sourceLimitMessages[s.id] ? ` · ${t(sourceLimitMessages[s.id])}` : ""}
                            </div>
                          </div>
                            ))}
                          </section>;
                        })
                      )}
                    </div>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
            <TabsContent value="runs">
              <div className="space-y-4">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between py-2">
                    <div>
                      <CardTitle className="text-sm">{t("Ingestion history")}</CardTitle>
                      <p className="mt-1 text-xs text-muted-foreground" aria-live="polite">
                        {t("Last successful update: ")}{formatRelative(lastSuccessfulUpdate ? new Date(lastSuccessfulUpdate) : null, preferences.systemLanguage)}
                      </p>
                      <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
                        {t("Ingestion only fetches RSS and does not call AI. Partial means some RSS sources failed; AI summary failures are shown on each article.")}
                      </p>
                    </div>
                  </CardHeader>
                  <CardContent className="p-4">
                    <div className="border-t border-border divide-y divide-border">
                      {runs.length === 0 ? (
                        <div className="p-4 text-center text-sm text-muted-foreground">
                          {t("No ingestion runs yet.")}
                        </div>
                      ) : (
                        runs.map((r) => (
                          <div key={r.id} className="p-3 flex items-center justify-between gap-3">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <Badge variant="secondary" className={`px-2 py-1 text-xs ${statusColor(r.status)}`}>
                                  {r.status === "partial" ? t("Partial · some sources failed") : r.status === "completed" ? t("Completed") : r.status === "failed" ? t("Failed") : r.status}
                                </Badge>
                                <span className="ml-auto text-[11px] text-muted-foreground">
                                  {formatRelative(r.completedAt || r.startedAt, preferences.systemLanguage)}
                                </span>
                              </div>
                              <div className="flex items-center gap-3 text-[11px] text-muted-foreground mt-1">
                                <span>{r.newCount} {t("new")} / {r.articleCount} {t("total")}</span>
                                <span>·</span>
                                <span>{r.sourcesProcessed} {t("sources")}</span>
                                {r.errorCount > 0 && (
                                  <span className="text-destructive">{r.errorCount} {t("errors")}</span>
                                )}
                              </div>
                              {r.errorMessage && (
                                <p className="mt-1 text-[10px] text-destructive/70" title={r.errorMessage}>
                                  {r.errorMessage}
                                </p>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between gap-2">
                    <div><CardTitle className="text-sm">{t("API request history")}</CardTitle><p className="mt-1 text-xs text-muted-foreground">{t("Recent request and scheduled job outcomes")}</p></div>
                    <Button variant="outline" size="sm" onClick={() => void fetchRequestHistory()}><RefreshCw size={14} />{t("Refresh")}</Button>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {historyError ? <p role="alert" className="text-xs text-destructive">{t("Could not load API request history")}</p> : requestHistory.length === 0 ? <p className="text-xs text-muted-foreground">{t("No API requests recorded yet.")}</p> : requestHistory.map((entry) => (
                      <div key={entry.id} className="border-t border-border py-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2"><Badge variant="secondary" className={statusColor(entry.outcome === "success" ? "completed" : entry.outcome)}>{t(entry.outcome)}</Badge><span className="break-all font-medium">{entry.method} {entry.route}</span></div>
                        <p className="mt-1 text-muted-foreground">{formatRelative(new Date(entry.createdAt), preferences.systemLanguage)} · {entry.durationMs} ms{entry.statusCode ? ` · HTTP ${entry.statusCode}` : ""}</p>
                        {entry.message && <p className="mt-1 break-words text-destructive">{entry.message}</p>}
                      </div>
                    ))}
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
            <TabsContent value="ai">
              <Card className="mx-auto max-w-3xl">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-sm"><Cpu size={16} className="text-primary" />{t("AI Provider")}</CardTitle>
                  <p className="text-xs text-muted-foreground">{t("Choose the provider and model here, then save. Your choice is stored in Supabase for your account, so you do not need to edit .env. Provider credentials stay on the server. RSS ingestion stores articles without calling AI.")}</p>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleSavePreferences} className="space-y-5">
                    <div className="grid gap-3 sm:grid-cols-3">
                      {([
                        { value: "groq", label: "Groq", description: "Hosted · fast inference", Icon: Sparkles },
                        { value: "gemini", label: "Gemini", description: "Google AI hosted models", Icon: Bot },
                        { value: "mock", label: "Mock", description: "Local deterministic preview", Icon: Laptop },
                      ] as const).map(({ value, label, description, Icon }) => (
                        <button key={value} type="button" onClick={() => setPreferences((current) => ({ ...current, aiProvider: value, aiModel: AI_MODELS[value][0] }))} aria-pressed={preferences.aiProvider === value} className={`rounded-xl border p-4 text-left transition-colors ${preferences.aiProvider === value ? "border-primary bg-primary/5" : "border-border hover:border-primary/40"}`}>
                          <Icon size={18} className={preferences.aiProvider === value ? "text-primary" : "text-muted-foreground"} />
                        <span className="mt-2 flex items-center gap-2 text-sm font-semibold">{label}{preferences.aiProvider === value && <Badge variant="outline" className="px-1.5 py-0 text-[9px]">{t("Selected")}</Badge>}</span>
                          <span className="mt-1 block text-xs text-muted-foreground">{t(description)}</span>
                            <span className={`mt-3 inline-flex items-center gap-1 text-[11px] ${providerStatuses[value].state === "available" ? "text-emerald-500" : "text-amber-500"}`}>{providerStatusLabel(providerStatuses[value], t)}</span>
                        </button>
                      ))}
                    </div>
                    {preferences.aiProvider !== "mock" && (
                      <section className="space-y-3 rounded-xl border border-border p-4" aria-labelledby="provider-key-heading">
                        <div>
                          <h3 id="provider-key-heading" className="flex items-center gap-2 text-sm font-semibold"><KeyRound size={15} />{preferences.aiProvider === "groq" ? "Groq" : "Gemini"} API key</h3>
                          <p className="mt-1 text-xs text-muted-foreground">{t("Enter your key here. It is encrypted on the server and never shown again. Leave blank until you are ready to save a new key.")}</p>
                        </div>
                        <label className="sr-only" htmlFor="provider-api-key">{preferences.aiProvider} API key</label>
                        <div className="relative">
                          <Input
                            id="provider-api-key"
                            type={showProviderKey ? "text" : "password"}
                            autoComplete="new-password"
                            value={providerKeyDrafts[selectedCredentialProvider]}
                            onChange={(event) => setProviderKeyDrafts((current) => ({ ...current, [selectedCredentialProvider]: event.target.value }))}
                            placeholder={providerCredentials[selectedCredentialProvider] ? t("Key saved · enter a new key to replace") : t("Paste your API key")}
                            className="pr-10 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setShowProviderKey((visible) => !visible)}
                            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
                            aria-label={showProviderKey ? t("Hide API key") : t("Show API key")}
                            title={showProviderKey ? t("Hide API key") : t("Show API key")}
                          >
                            {showProviderKey ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button type="button" variant="outline" disabled={savingProviderKey === selectedCredentialProvider || providerKeyDrafts[selectedCredentialProvider].trim().length < 8} onClick={() => void handleSaveProviderKey(selectedCredentialProvider)}>
                            {savingProviderKey === selectedCredentialProvider && <Loader2 size={13} className="mr-2 animate-spin" />}{t("Save API key")}
                          </Button>
                          {providerCredentials[selectedCredentialProvider] && <Button type="button" variant="ghost" disabled={savingProviderKey === selectedCredentialProvider} onClick={() => void handleSaveProviderKey(selectedCredentialProvider, true)}>{t("Remove saved key")}</Button>}
                          <span className="text-xs text-muted-foreground">{providerCredentials[selectedCredentialProvider] ? t("A key is configured") : t("No personal key saved")}</span>
                        </div>
                        {providerKeyMessage && <p role="status" className="text-sm text-green-700 dark:text-green-400">{t(providerKeyMessage)}</p>}
                      </section>
                    )}
                    <div className="space-y-2">
                      <label htmlFor="ai-model" className="text-sm font-medium">{t("Model")}</label>
                      <div className="rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-sm">
                        <span className="text-muted-foreground">{t("Currently selected: ")}</span>
                        <strong>{preferences.aiProvider === "gemini" ? "Gemini" : preferences.aiProvider === "groq" ? "Groq" : "Mock"} · {preferences.aiModel}</strong>
                      </div>
                      {selectedProviderStatus.state !== "available" || !selectedModelAvailable ? <p className="text-xs text-amber-600 dark:text-amber-400">
                        {t(selectedProviderStatus.state === "invalid_key"
                          ? "The selected provider rejected its API key."
                          : selectedProviderStatus.state === "missing_key"
                            ? "The selected provider API key is not configured."
                            : selectedProviderStatus.state === "unreachable"
                              ? "The selected provider could not be checked right now."
                              : "The selected model is unavailable to this provider account.")}
                        {fallbackModel && providerStatuses[fallbackProvider].state === "available" && <> {t("Requests may fall back to ")}{fallbackProvider === "groq" ? "Groq" : "Gemini"} · {fallbackModel}.</>}
                      </p> : <p className="text-xs text-emerald-600 dark:text-emerald-400">{t("This model is available and will be preferred for new AI requests.")}</p>}
                      <select id="ai-model" value={preferences.aiModel} onChange={(event) => setPreferences((current) => ({ ...current, aiModel: event.target.value }))} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        {AI_MODELS[preferences.aiProvider].map((model) => {
                          const status = providerStatuses[preferences.aiProvider];
                          const modelAvailable = status.state === "available" && status.models.includes(model);
                          const availability = status.state === "available"
                            ? modelAvailable ? " (available)" : " (unavailable for this account)"
                            : status.state === "invalid_key"
                              ? " (provider unavailable · API key rejected)"
                              : status.state === "missing_key"
                                ? " (provider unavailable · API key missing)"
                                : " (availability unknown)";
                          return <option key={model} value={model} disabled={status.state === "available" && !modelAvailable}>{model}{preferences.aiProvider === "mock" ? " (available)" : availability}</option>;
                        })}
                      </select>
                      <p className="text-xs text-muted-foreground">{t("Connection and model availability are checked against the provider API. Credentials stay on the server. If the selected provider fails during a request, a configured fallback may be tried.")}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <Button type="submit" disabled={savingPreferences}>{savingPreferences && <Loader2 size={14} className="mr-2 animate-spin" />}{t("Save AI settings")}</Button>
                      {preferencesMessage && <p role="status" className="text-sm text-green-700 dark:text-green-400">{t(preferencesMessage)}</p>}
                    </div>
                    {error && <p role="alert" className="text-sm text-destructive">{t(error)}</p>}
                  </form>
                </CardContent>
              </Card>
            </TabsContent>
            <TabsContent value="preferences">
              <Card className="mx-auto max-w-2xl">
                <CardHeader className="flex flex-row items-start justify-between gap-3">
                  <div>
                    <CardTitle className="text-sm">{t("Reading and ingestion preferences")}</CardTitle>
                  <p className="text-xs text-muted-foreground">
                    {t("Change and save settings here. Values are stored in Supabase and applied to the next worker run. No .env changes are needed.")}
                  </p>
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => void handleRefreshPreferences()} disabled={refreshingPreferences}>
                    {refreshingPreferences ? <Loader2 size={14} className="mr-2 animate-spin" /> : <RefreshCw size={14} className="mr-2" />}
                    {t("Load saved settings")}
                  </Button>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleSavePreferences} className="space-y-5">
                    <div className="space-y-2">
                      <label htmlFor="system-language" className="text-sm font-medium">{t("System language")}</label>
                      <select
                        id="system-language"
                        value={preferences.systemLanguage}
                        onChange={(e) => {
                          const language = e.target.value;
                          if (isSystemLanguage(language)) {
                            setPreferences((current) => ({ ...current, systemLanguage: language }));
                          }
                        }}
                        className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value="en">English</option>
                        <option value="vi">Tiếng Việt</option>
                      </select>
                      <p className="text-xs text-muted-foreground">
                        {t("Choose the language used for menus, controls, messages, and AI chat replies. Summary language remains a separate preference for article and briefing summaries.")}
                      </p>
                    </div>
                    <div className="space-y-2">
                      <label htmlFor="summary-language" className="text-sm font-medium">{t("Summary language")}</label>
                      <select
                        id="summary-language"
                        value={preferences.language}
                        onChange={(e) => setPreferences((current) => ({ ...current, language: e.target.value }))}
                        className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value="vi">Tiếng Việt</option>
                        <option value="en">English</option>
                      </select>
                      <p className="text-xs text-muted-foreground">
                        {t("Choose the language used for AI-generated article summaries and briefings.")}
                      </p>
                    </div>
                    <div className="space-y-2">
                      <label htmlFor="retention-days" className="text-sm font-medium">{t("Article retention (30–60 days)")}</label>
                      <Input
                        id="retention-days"
                        type="number"
                        min={30}
                        max={60}
                        step={1}
                        required
                        value={preferences.retentionDays}
                        onChange={(e) => setPreferences((current) => ({ ...current, retentionDays: Number(e.target.value) }))}
                      />
                      <p className="text-xs text-muted-foreground">{t("Saved articles and articles with notes are kept.")}</p>
                    </div>
                    <div className="space-y-2">
                      <label htmlFor="rss-schedule" className="text-sm font-medium">{t("Scheduled RSS update")}</label>
                      <select
                        id="rss-schedule"
                        value={preferences.ingestionIntervalHours}
                        onChange={(e) => setPreferences((current) => ({ ...current, ingestionIntervalHours: Number(e.target.value) as 12 | 24 }))}
                        className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value={12}>{t("Twice daily (about every 12 hours)")}</option>
                        <option value={24}>{t("Daily (about every 24 hours)")}</option>
                      </select>
                      <p className="text-xs text-muted-foreground">{t("Vercel Hobby Cron checks once daily at 07:00 UTC. Manual refresh runs immediately.")}</p>
                    </div>
                    <div className="space-y-2">
                      <label htmlFor="article-limit" className="text-sm font-medium">{t("Total articles per ingestion (1–50)")}</label>
                      <Input
                        id="article-limit"
                        type="number"
                        min={1}
                        max={50}
                        step={1}
                        required
                        value={preferences.maxArticlesPerRun}
                        onChange={(e) => setPreferences((current) => ({ ...current, maxArticlesPerRun: Number(e.target.value) }))}
                      />
                      <p className="text-xs text-muted-foreground">{t("This is the total budget for all sources. Sources without their own allocation evenly share the remaining amount.")}</p>
                    </div>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                      <Button type="submit" disabled={savingPreferences}>
                        {savingPreferences && <Loader2 size={14} className="mr-2 animate-spin" />}
                        {t("Save preferences")}
                      </Button>
                      {preferencesMessage && <p role="status" className="text-sm text-green-700 dark:text-green-400">{t(preferencesMessage)}</p>}
                    </div>
                    {error && <p role="alert" className="text-sm text-destructive">{t(error)}</p>}
                  </form>
                </CardContent>
              </Card>
            </TabsContent>
            </div>
          </main>
        </Tabs>
      </div>
    </div>
  );
}
