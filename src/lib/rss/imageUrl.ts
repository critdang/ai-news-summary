import { validateFeedUrl } from "../utils/url-validator";

export function normalizeRssImageUrl(imageUrl: string | null | undefined, baseUrl?: string): string | null {
  if (!imageUrl) return null;
  try {
    const resolved = baseUrl ? new URL(imageUrl, baseUrl) : new URL(imageUrl);
    const hostname = resolved.hostname.toLowerCase();
    if (
      resolved.username
      || resolved.password
      || hostname === "localhost"
      || [".localhost", ".local", ".internal", ".test"].some((suffix) => hostname.endsWith(suffix))
    ) return null;
    return validateFeedUrl(resolved.href).valid ? resolved.href : null;
  } catch {
    return null;
  }
}

export function rssImageUrl(content: string | null | undefined, baseUrl?: string): string | null {
  if (!content) return null;
  const markup = content.replace(/<(script|style|iframe|object)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
  const tags = markup.match(/<img\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const source = tag.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const candidate = source?.[1] ?? source?.[2] ?? source?.[3];
    if (!candidate) continue;

    const alt = tag.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const hint = `${candidate} ${alt?.[1] ?? alt?.[2] ?? ""}`.toLowerCase();
    if (/avatar|favicon|octocat|github[-_ ]?(?:logo|mark)/i.test(hint)) continue;

    const normalized = normalizeRssImageUrl(candidate, baseUrl);
    if (normalized) return normalized;
  }
  return null;
}

export function githubRepositoryAvatarUrl(articleUrl: string): string | null {
  try {
    const url = new URL(articleUrl);
    if (url.protocol !== "https:" || url.hostname.toLowerCase() !== "github.com") return null;
    const [owner, repository, ...rest] = url.pathname.split("/").filter(Boolean);
    if (
      rest.length > 0
      || !owner
      || !repository
      || !/^[A-Za-z0-9_.-]+$/.test(owner)
      || !/^[A-Za-z0-9_.-]+$/.test(repository)
      || ["about", "collections", "events", "explore", "features", "login", "marketplace", "new", "organizations", "pricing", "sponsors", "topics", "trending"].includes(owner.toLowerCase())
    ) return null;
    return `https://github.com/${encodeURIComponent(owner)}.png?size=256`;
  } catch {
    return null;
  }
}
