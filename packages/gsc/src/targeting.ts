/**
 * Deciding whether a page targets a query.
 *
 * This is deliberately word matching, not semantic matching. There is no
 * embedding model here and no pretence of one: two queries that mean the same
 * thing in different words will not be matched, and that limitation is stated
 * in the report rather than hidden. The alternative -- claiming semantic
 * understanding we do not have -- would produce a content plan whose gaps are
 * wrong in ways nobody can see.
 *
 * The bar for "targets" is high on purpose. A page that merely mentions a
 * query's words is not a page about that query, and treating it as one is how
 * a gap analysis ends up recommending nothing.
 */
import { analyse, visibleText } from "@wefik/readiness";
import type { PageText, QueryMatch, QueryRow, Targeting } from "./types.js";

/**
 * Words too common to carry targeting signal.
 *
 * Short on purpose. An over-long stoplist starts eating real query terms --
 * "best" and "near" are stopwords in prose but they are the entire intent of a
 * search.
 */
const STOPWORDS: ReadonlySet<string> = new Set([
  "a", "an", "the", "and", "or", "of", "for", "to", "in", "on", "at", "by",
  "with", "is", "are", "was", "be", "it", "this", "that", "from", "as",
]);

/**
 * Fold a simple English plural onto its singular.
 *
 * Crude by design: "photographers" and "photographer" must match, and a full
 * stemmer would be a dependency and a source of surprises. It only touches
 * words long enough that the trailing s is unlikely to be part of the stem.
 */
const singular = (word: string): string => {
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
};

/** Split text into matchable terms, dropping anything that carries no signal. */
export const significantTerms = (text: string): readonly string[] =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== "" && !STOPWORDS.has(word))
    .map(singular);

const wordSet = (text: string): ReadonlySet<string> => new Set(significantTerms(text));

/** Build the matchable view of a page from its HTML. */
export const pageFromHtml = (url: string, html: string): PageText => {
  const structure = analyse(html);
  // Headings beyond h1 matter: a query is often targeted by a section rather
  // than the whole page.
  const otherHeadings = [...html.matchAll(/<h[2-6][^>]*>([\s\S]*?)<\/h[2-6]>/gi)].map((m) =>
    visibleText(m[1] ?? "").trim(),
  );
  // Only the path. The host is excluded deliberately: a domain containing a
  // query's words would otherwise make every page on the site match it.
  let pathWords: ReadonlySet<string>;
  try {
    pathWords = wordSet(new URL(url).pathname);
  } catch {
    pathWords = wordSet(url);
  }

  return {
    url,
    pathWords,
    title: structure.title ?? "",
    headings: [...structure.h1s, ...otherHeadings].filter((h) => h !== ""),
    bodyWords: wordSet(structure.textContent),
  };
};

/** How strongly one page targets one query. */
export const targetingFor = (query: string, page: PageText): Targeting => {
  const terms = significantTerms(query);
  // A query with nothing but stopwords in it matches nothing. Returning
  // "strong" here -- which an all-terms-present check does for an empty list --
  // would mark every page as targeting it.
  if (terms.length === 0) return "none";

  // A slug counts as prominent. Someone wrote /paid-seo-management on purpose;
  // it states the page's topic as plainly as a heading does.
  const prominent = wordSet([page.title, ...page.headings].join(" "));
  if (terms.every((term) => prominent.has(term) || page.pathWords.has(term))) return "strong";
  if (terms.every((term) => page.bodyWords.has(term))) return "weak";
  return "none";
};

const RANK: Readonly<Record<Targeting, number>> = { strong: 2, weak: 1, none: 0 };

/** Match every query against every page, keeping the best page for each. */
export const matchQueries = (
  rows: readonly QueryRow[],
  pages: readonly PageText[],
): readonly QueryMatch[] =>
  rows.map((row) => {
    let best: Targeting = "none";
    let bestPage: string | undefined;

    for (const page of pages) {
      const targeting = targetingFor(row.query, page);
      if (RANK[targeting] > RANK[best]) {
        best = targeting;
        bestPage = page.url;
        if (best === "strong") break;
      }
    }

    return {
      query: row.query,
      impressions: row.impressions,
      targeting: best,
      ...(bestPage === undefined ? {} : { page: bestPage }),
      ...(row.position === undefined ? {} : { position: row.position }),
      ...(row.clicks === undefined ? {} : { clicks: row.clicks }),
    };
  });
