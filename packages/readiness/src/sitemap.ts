/**
 * Sitemap discovery and validation.
 *
 * A sitemap is how a crawler learns what exists without guessing from links.
 * The common failures are not "there is no sitemap" but "there is one and
 * nothing points at it", or "it lists URLs on a different host", both of which
 * look fine until something checks.
 */
import { XMLParser, XMLValidator } from "fast-xml-parser";

export type SitemapKind = "urlset" | "sitemapindex" | "unknown";

export interface ParsedSitemap {
  readonly kind: SitemapKind;
  /** Page URLs from a urlset, or child sitemap URLs from a sitemapindex. */
  readonly entries: readonly string[];
  readonly error?: string;
}

const parser = new XMLParser({
  ignoreAttributes: true,
  trimValues: true,
  // A single <url> element must still come back as an array.
  isArray: (name) => name === "url" || name === "sitemap",
});

const asLocArray = (node: unknown): readonly string[] => {
  if (!Array.isArray(node)) return [];
  const out: string[] = [];
  for (const entry of node) {
    if (entry === null || typeof entry !== "object") continue;
    const loc = (entry as Record<string, unknown>)["loc"];
    if (typeof loc === "string" && loc.trim() !== "") out.push(loc.trim());
    else if (typeof loc === "number") out.push(String(loc));
  }
  return out;
};

export const parseSitemap = (xml: string): ParsedSitemap => {
  // Validate well-formedness first. The parser is lenient and will happily
  // recover from a truncated file, returning a junk entry that looks real --
  // a sitemap cut off mid-transfer must be reported as broken, not accepted.
  const validation = XMLValidator.validate(xml);
  if (validation !== true) {
    return {
      kind: "unknown",
      entries: [],
      error: `XML is not well formed: ${validation.err.msg} (line ${validation.err.line}).`,
    };
  }

  let doc: Record<string, unknown>;
  try {
    doc = parser.parse(xml) as Record<string, unknown>;
  } catch (cause) {
    return { kind: "unknown", entries: [], error: `XML could not be parsed: ${String(cause)}` };
  }

  const urlset = doc["urlset"];
  if (urlset !== null && typeof urlset === "object") {
    return { kind: "urlset", entries: asLocArray((urlset as Record<string, unknown>)["url"]) };
  }

  const index = doc["sitemapindex"];
  if (index !== null && typeof index === "object") {
    return {
      kind: "sitemapindex",
      entries: asLocArray((index as Record<string, unknown>)["sitemap"]),
    };
  }

  return { kind: "unknown", entries: [], error: "Root element is neither <urlset> nor <sitemapindex>." };
};

/** Entries that sit on a different host from the sitemap itself. */
export const offHostEntries = (sitemapUrl: string, entries: readonly string[]): readonly string[] => {
  let host: string;
  try {
    host = new URL(sitemapUrl).host;
  } catch {
    return [];
  }
  return entries.filter((entry) => {
    try {
      return new URL(entry).host !== host;
    } catch {
      // A relative or malformed URL is a different problem, reported separately.
      return false;
    }
  });
};

/** Entries that are not absolute URLs. The sitemap protocol requires that they are. */
export const nonAbsoluteEntries = (entries: readonly string[]): readonly string[] =>
  entries.filter((entry) => {
    try {
      const url = new URL(entry);
      return url.protocol !== "http:" && url.protocol !== "https:";
    } catch {
      return true;
    }
  });

/** Conventional locations to try when robots.txt names no sitemap. */
export const conventionalSitemapUrls = (origin: string): readonly string[] => [
  new URL("/sitemap.xml", origin).toString(),
  new URL("/sitemap_index.xml", origin).toString(),
];
