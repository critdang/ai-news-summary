"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUp, Bot, ExternalLink, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/components/LanguageProvider";
import { renderMarkdown } from "@/lib/markdown";

type Source = { id: string; title: string; url: string; publisher: string };
type Message = {
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
  suggestions?: string[];
};
type ArticleContext = { id: string; title: string; url: string; publisher: string } | null;

const FEED_PROMPTS = [
  "What are today's top stories?",
  "What's new in AI/ML?",
  "Summarize Australian news today",
  "What changed recently on GitHub?",
];
const STORY_PROMPTS = [
  "Summarize this story in plain language",
  "Why does this story matter?",
  "What should I know from this story?",
  "What questions does this story leave unanswered?",
];

function boundedHistory(messages: Message[]): Array<Pick<Message, "role" | "content">> {
  let remainingCharacters = 6_000;
  const bounded: Array<Pick<Message, "role" | "content">> = [];
  for (const message of messages.slice(-8).reverse()) {
    if (remainingCharacters === 0) break;
    const content = message.content.slice(0, remainingCharacters);
    bounded.push({ role: message.role, content });
    remainingCharacters -= content.length;
  }
  return bounded.reverse();
}

export default function ChatPageClient({ articleId }: { articleId: string | null }) {
  const { t } = useLanguage();
  const endOfMessages = useRef<HTMLDivElement>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [article, setArticle] = useState<ArticleContext>(null);
  const [articleLoading, setArticleLoading] = useState(Boolean(articleId));
  const [articleError, setArticleError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    endOfMessages.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, pending]);

  useEffect(() => {
    if (!articleId) return;
    const controller = new AbortController();
    void fetch(`/api/articles/${encodeURIComponent(articleId)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = await response.json() as {
          id?: string;
          title?: string;
          url?: string;
          source?: { title?: string } | null;
          error?: string;
        };
        if (!response.ok || !body.id || !body.title || !body.url) {
          throw new Error(body.error || "Could not load this story");
        }
        setArticle({
          id: body.id,
          title: body.title,
          url: body.url,
          publisher: body.source?.title || "Your feed",
        });
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setArticleError(cause instanceof Error ? cause.message : "Could not load this story");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setArticleLoading(false);
      });
    return () => controller.abort();
  }, [articleId]);

  const sendMessage = async (value: string) => {
    const content = value.trim();
    if (!content || pending) return;

    const nextMessages: Message[] = [...messages, { role: "user", content }];
    setMessages(nextMessages);
    setDraft("");
    setError(null);
    setPending(true);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: boundedHistory(nextMessages),
          ...(articleId ? { articleId } : {}),
        }),
      });
      const body = await response.json() as {
        data?: { answer: string; sources: Source[]; suggestions: string[] };
        error?: string;
      };
      if (!response.ok || !body.data) {
        throw new Error(body.error || "Could not get an answer");
      }
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          content: body.data!.answer,
          sources: body.data!.sources,
          suggestions: body.data!.suggestions,
        },
      ]);
    } catch (cause) {
      setMessages((current) => current.slice(0, -1));
      setDraft(content);
      setError(cause instanceof Error ? cause.message : "Could not get an answer");
    } finally {
      setPending(false);
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendMessage(draft);
  };

  return (
    <main className="flex h-dvh flex-col bg-background">
      <header className="flex min-h-16 items-center justify-between gap-4 border-b border-border px-4 sm:px-8">
        <div className="flex min-w-0 items-center gap-3">
          {articleId ? (
            <Link
              href={`/?articleId=${encodeURIComponent(articleId)}`}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={t("Back to story")}
              title={t("Back to story")}
            >
              <ArrowLeft size={17} />
            </Link>
          ) : (
            <Link
              href="/"
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={t("Back to feeds")}
            >
              <ArrowLeft size={17} />
            </Link>
          )}
          <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Bot size={19} />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold">{articleId ? t("Ask about this story") : "FastNews AI"}</h1>
            <p className="text-xs text-muted-foreground">{articleId ? article?.publisher || t("Story-focused chat") : t("Ask about your saved feeds")}</p>
          </div>
        </div>
        <Link href="/" className="text-sm text-muted-foreground hover:text-foreground">
          {t("All Feeds")}
        </Link>
      </header>

      <section
        aria-label={t("Conversation")}
        aria-live="polite"
        className="flex-1 overflow-y-auto"
      >
        <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-4 py-8 sm:px-8">
          {messages.length === 0 ? (
            <div className="my-auto py-8">
              <div className="mb-5 flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <Sparkles size={24} />
              </div>
              <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
                {articleId ? t("Let's talk about this story") : t("What would you like to know?")}
              </h2>
              {articleId ? (
                <>
                  <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">
                    {t("Ask follow-up questions about this article. Answers stay focused on the story you opened.")}
                  </p>
                  {articleLoading && <p role="status" className="mt-4 text-sm text-muted-foreground">{t("Loading story…")}</p>}
                  {articleError && <p role="alert" className="mt-4 text-sm text-destructive">{articleError}</p>}
                  {article && (
                    <a
                      href={article.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-5 block max-w-xl rounded-xl border border-primary/20 bg-primary/[0.03] p-4 transition-colors hover:bg-primary/[0.06]"
                    >
                      <span className="block text-xs font-medium text-primary">{article.publisher} · {t("Story context")}</span>
                      <span className="mt-1 block text-sm font-semibold leading-6 text-foreground">{article.title}</span>
                    </a>
                  )}
                </>
              ) : (
                <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">
                  {t("Ask about a story, or get a quick roundup of recent GitHub, Australia, or AI/ML news.")}
                  {" "}{t("Answers use saved articles from the last 7 days, or the last 24 hours for questions about today or daily news.")}
                </p>
              )}
              <div className="mt-7 grid gap-2 sm:grid-cols-2">
                {(articleId ? STORY_PROMPTS : FEED_PROMPTS).map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendMessage(t(prompt))}
                    disabled={pending || articleLoading || Boolean(articleError)}
                    className="rounded-xl border border-border bg-card px-4 py-3 text-left text-sm transition-colors hover:border-primary/40 hover:bg-primary/[0.03] disabled:opacity-50"
                  >
                    {t(prompt)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {messages.map((message, index) => (
                <article key={`${index}-${message.role}`} className={message.role === "user" ? "flex justify-end" : "flex gap-3"}>
                  {message.role === "assistant" && (
                    <span className="mt-1 flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Bot size={16} />
                    </span>
                  )}
                  <div className={message.role === "user"
                    ? "max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-4 py-3 text-sm leading-6 text-primary-foreground"
                    : "min-w-0 max-w-[90%] flex-1 pt-1 text-sm leading-7 text-foreground"}>
                    <div
                      className="overflow-x-auto text-sm leading-7 text-foreground
                        [&_p]:mb-3 [&_p:last-child]:mb-0
                        [&_h1]:mb-2 [&_h1]:mt-4 [&_h1]:text-lg [&_h1]:font-bold
                        [&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:text-base [&_h2]:font-bold
                        [&_h3]:mb-1 [&_h3]:mt-3 [&_h3]:font-semibold
                        [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5
                        [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5
                        [&_li]:mb-1 [&_strong]:font-semibold [&_a]:text-primary [&_a]:underline
                        [&_table]:my-4 [&_table]:w-full [&_table]:border-collapse [&_table]:text-left
                        [&_th]:whitespace-nowrap [&_th]:border [&_th]:border-border [&_th]:bg-muted [&_th]:px-3 [&_th]:py-2
                        [&_td]:min-w-24 [&_td]:border [&_td]:border-border [&_td]:px-3 [&_td]:py-2"
                      dangerouslySetInnerHTML={{ __html: renderMarkdown(message.content) }}
                    />
                    {message.sources && message.sources.length > 0 && (
                      <div className="mt-4 border-t border-border/70 pt-3">
                        <p className="mb-2 text-xs font-medium text-muted-foreground">{t("Feed context")}</p>
                        <ul className="space-y-1.5">
                          {message.sources.slice(0, 5).map((source) => (
                            <li key={source.id}>
                              <a
                                href={source.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex max-w-full items-center gap-1.5 text-xs text-primary hover:underline"
                              >
                                <span className="truncate">{source.title} · {source.publisher}</span>
                                <ExternalLink size={11} className="shrink-0" />
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {message.suggestions && message.suggestions.length > 0 && (
                      <div className="mt-4 border-t border-border/70 pt-3">
                        <p className="mb-2 text-xs font-medium text-muted-foreground">{t("Ask next")}</p>
                        <div className="flex flex-wrap gap-2">
                          {message.suggestions.map((suggestion) => (
                            <button
                              key={suggestion}
                              type="button"
                              disabled={pending}
                              onClick={() => void sendMessage(suggestion)}
                              className="max-w-full rounded-full border border-primary/25 bg-primary/5 px-3 py-1.5 text-left text-xs leading-5 text-primary transition-colors hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {suggestion}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              ))}
              {pending && (
                <div role="status" className="flex items-center gap-3 text-sm text-muted-foreground">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary"><Bot size={16} /></span>
                  <Loader2 size={15} className="animate-spin" />{t("Searching your recent feed context…")}
                </div>
              )}
              <div ref={endOfMessages} />
            </div>
          )}
        </div>
      </section>

      <div className="border-t border-border bg-background px-4 py-4 sm:px-8">
        <form onSubmit={handleSubmit} className="mx-auto max-w-3xl">
          {error && <p role="alert" className="mb-2 text-sm text-destructive">{t(error)}</p>}
          <div className="flex items-end gap-2 rounded-2xl border border-border bg-card p-2 shadow-sm focus-within:border-primary/50">
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              maxLength={2_000}
              rows={1}
              placeholder={t("Ask a question about your feeds…")}
              aria-label={t("Your question")}
              className="max-h-36 min-h-10 flex-1 resize-y bg-transparent px-2 py-2 text-sm outline-none placeholder:text-muted-foreground"
            />
            <Button type="submit" size="icon" aria-label={t("Send message")} disabled={pending || !draft.trim()}>
              {pending ? <Loader2 className="animate-spin" /> : <ArrowUp />}
            </Button>
          </div>
          <p className="mt-2 text-center text-[11px] text-muted-foreground">
            {articleId
              ? t("Answers are grounded in this story. Feed content is treated as untrusted source data.")
              : t("Uses up to 20 recent saved articles. Feed content is treated as untrusted source data.")}
          </p>
        </form>
      </div>
    </main>
  );
}
