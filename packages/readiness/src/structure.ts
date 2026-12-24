/**
 * What a crawler can understand from the HTML it receives.
 *
 * These checks are deliberately shallow and literal. They report what is in the
 * markup; they do not judge whether the writing is good. The product's claim is
 * that a page can be read and extracted from, not that it deserves to win.
 */
export interface PageStructure {
  readonly title: string | undefined;
  readonly metaDescription: string | undefined;
  readonly canonical: string | undefined;
  /** Robots directives from a meta tag, lowercased. */
  readonly metaRobots: readonly string[];
  readonly h1s: readonly string[];
  readonly headingLevels: readonly number[];
  /** Types declared in JSON-LD structured data. */
  readonly structuredDataTypes: readonly string[];
  /** Visible text with script, style and markup removed. */
  readonly textContent: string;
  readonly wordCount: number;
}

const stripTags = (html: string): string =>
  html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ");

const decodeEntities = (text: string): string =>
  text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)));

export const visibleText = (html: string): string =>
  decodeEntities(stripTags(html)).replace(/\s+/g, " ").trim();

const attr = (tag: string, name: string): string | undefined => {
  const match = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s">]+))`, "i").exec(tag);
  if (match === null) return undefined;
  return match[2] ?? match[3] ?? match[4];
};

const metaContentWhere = (html: string, nameAttr: string, value: string): string | undefined => {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const found = attr(tag, nameAttr);
    if (found !== undefined && found.toLowerCase() === value) {
      const content = attr(tag, "content");
      if (content !== undefined && content.trim() !== "") return content.trim();
    }
  }
  return undefined;
};

const jsonLdTypes = (html: string): readonly string[] => {
  const blocks = html.match(
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  ) ?? [];
  const types = new Set<string>();

  const collect = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) collect(item);
      return;
    }
    if (node === null || typeof node !== "object") return;
    const record = node as Record<string, unknown>;
    const type = record["@type"];
    if (typeof type === "string") types.add(type);
    else if (Array.isArray(type)) for (const t of type) if (typeof t === "string") types.add(t);
    for (const value of Object.values(record)) collect(value);
  };

  for (const block of blocks) {
    const inner = block.replace(/^<script\b[^>]*>/i, "").replace(/<\/script>$/i, "");
    try {
      collect(JSON.parse(inner));
    } catch {
      // Malformed JSON-LD is reported as a finding by the caller, not here.
    }
  }
  return [...types];
};

export const analyse = (html: string): PageStructure => {
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const rawTitle = titleMatch?.[1] === undefined ? undefined : decodeEntities(titleMatch[1]).trim();

  const canonicalTag = (html.match(/<link\b[^>]*>/gi) ?? []).find(
    (tag) => attr(tag, "rel")?.toLowerCase() === "canonical",
  );

  const h1s = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)]
    .map((m) => visibleText(m[1] ?? ""))
    .filter((t) => t !== "");

  const headingLevels = [...html.matchAll(/<h([1-6])\b/gi)].map((m) => Number(m[1]));

  const text = visibleText(html);

  return {
    title: rawTitle === "" ? undefined : rawTitle,
    metaDescription: metaContentWhere(html, "name", "description"),
    canonical: canonicalTag === undefined ? undefined : attr(canonicalTag, "href"),
    metaRobots: (metaContentWhere(html, "name", "robots") ?? "")
      .split(",")
      .map((d) => d.trim().toLowerCase())
      .filter((d) => d !== ""),
    h1s,
    headingLevels,
    structuredDataTypes: jsonLdTypes(html),
    textContent: text,
    wordCount: text === "" ? 0 : text.split(/\s+/).length,
  };
};

/** Heading levels that skip a step, for example an h2 followed by an h4. */
export const skippedHeadingLevels = (levels: readonly number[]): readonly number[] => {
  const skipped: number[] = [];
  for (let i = 1; i < levels.length; i += 1) {
    const previous = levels[i - 1];
    const current = levels[i];
    if (previous === undefined || current === undefined) continue;
    if (current > previous + 1) skipped.push(current);
  }
  return skipped;
};

export const hasJsonLdBlock = (html: string): boolean =>
  /<script\b[^>]*type\s*=\s*["']application\/ld\+json["']/i.test(html);
