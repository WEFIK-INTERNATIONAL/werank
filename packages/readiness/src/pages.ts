/**
 * Checking more than the home page.
 *
 * A site is rarely uniformly broken. The home page is usually the most
 * carefully built page on it, so a readiness report based on it alone flatters
 * the site. Sampling real pages is what turns the check from a demo into an
 * audit.
 *
 * Two problems come with that, and both are solved here rather than in the
 * report: a 500-page site must not be hammered, and a finding that is true of
 * every page must appear once with a count rather than 500 times.
 */
import type { CheckResult, Fetcher, Finding, Severity } from "./types.js";
import { checkStructure } from "./checks.js";

export interface PageSample {
  readonly url: string;
  readonly findings: readonly Finding[];
  readonly inconclusive?: string;
}

/** The default number of pages to check beyond the home page. */
export const DEFAULT_PAGE_LIMIT = 25;

/**
 * Choose which pages to check.
 *
 * The home page always goes first. The rest are spread evenly across the
 * sitemap rather than taken from the front, because sitemaps are usually
 * ordered by section or date and the first N pages are all the same kind of
 * page. An even stride gets a spread of page types for the same number of
 * requests.
 */
export const samplePages = (
  homeUrl: string,
  sitemapEntries: readonly string[],
  limit: number = DEFAULT_PAGE_LIMIT,
): readonly string[] => {
  if (limit <= 0) return [];

  const normalise = (u: string): string => u.replace(/\/$/, "");
  const home = normalise(homeUrl);
  const others = sitemapEntries.filter((entry) => normalise(entry) !== home);

  const selected: string[] = [homeUrl];
  if (limit === 1 || others.length === 0) return selected;

  const want = limit - 1;
  if (others.length <= want) return [...selected, ...others];

  const stride = others.length / want;
  for (let i = 0; i < want; i += 1) {
    const entry = others[Math.floor(i * stride)];
    if (entry !== undefined && !selected.includes(entry)) selected.push(entry);
  }
  return selected;
};

export interface AggregatedFinding {
  readonly code: string;
  readonly severity: Severity;
  readonly title: string;
  /** How many of the checked pages this applies to. */
  readonly pageCount: number;
  /** A few affected pages, for a reader to go and look. */
  readonly examples: readonly string[];
  /**
   * The detail, when every affected page shares it. Where pages differ -- a
   * title, for instance -- this is a statement that it varies, because quoting
   * one page's value beside "12 of 12 pages" claims all twelve share it.
   */
  readonly detail: string;
  /** True when the pages did not share a single detail. */
  readonly detailVaries: boolean;
  readonly remedy?: string;
}

const MAX_EXAMPLES = 3;

/**
 * Collapse per-page findings into one entry per finding code.
 *
 * Ordered by severity, then by how many pages are affected: a blocker on every
 * page is the first thing a reader should see.
 */
export const aggregate = (samples: readonly PageSample[]): readonly AggregatedFinding[] => {
  const byCode = new Map<string, { finding: Finding; pages: string[]; details: Set<string> }>();

  for (const sample of samples) {
    for (const finding of sample.findings) {
      const existing = byCode.get(finding.code);
      if (existing === undefined) {
        byCode.set(finding.code, { finding, pages: [sample.url], details: new Set([finding.detail]) });
      } else {
        existing.pages.push(sample.url);
        existing.details.add(finding.detail);
      }
    }
  }

  const order: readonly Severity[] = ["blocker", "warning", "advice", "pass"];
  return [...byCode.values()]
    .map(({ finding, pages, details }) => {
      const detailVaries = details.size > 1;
      const base = {
        code: finding.code,
        severity: finding.severity,
        title: finding.title,
        pageCount: pages.length,
        examples: pages.slice(0, MAX_EXAMPLES),
        detail: detailVaries ? "The value varies by page." : finding.detail,
        detailVaries,
      };
      return finding.remedy === undefined ? base : { ...base, remedy: finding.remedy };
    })
    .sort((a, b) => {
      const bySeverity = order.indexOf(a.severity) - order.indexOf(b.severity);
      return bySeverity !== 0 ? bySeverity : b.pageCount - a.pageCount;
    });
};

export interface SitePagesResult {
  readonly checked: readonly PageSample[];
  readonly aggregated: readonly AggregatedFinding[];
  readonly result: CheckResult;
}

/**
 * Run the structure check across a sample of pages.
 *
 * Pages are fetched one after another, never concurrently: `PoliteFetcher`
 * spaces requests per host, and firing them in parallel would queue them all
 * behind that delay anyway while looking like a flood to the site.
 */
export const checkPages = async (
  homeUrl: string,
  sitemapEntries: readonly string[],
  fetcher: Fetcher,
  limit: number = DEFAULT_PAGE_LIMIT,
): Promise<SitePagesResult> => {
  const urls = samplePages(homeUrl, sitemapEntries, limit);
  const checked: PageSample[] = [];

  for (const url of urls) {
    const result = await checkStructure(url, fetcher);
    checked.push(
      result.inconclusive === undefined
        ? { url, findings: result.findings }
        : { url, findings: result.findings, inconclusive: result.inconclusive },
    );
  }

  const aggregated = aggregate(checked);
  const unreachable = checked.filter((s) => s.inconclusive !== undefined);

  const findings: Finding[] = aggregated.map((entry) => {
    const detail =
      entry.pageCount === 1
        ? entry.detail
        : `${entry.pageCount} of ${checked.length} pages checked. ${entry.detailVaries ? "The value varies by page." : entry.detail}`;
    const base = {
      code: entry.code,
      severity: entry.severity,
      title: entry.title,
      detail,
      evidence: entry.examples.join(", "),
    };
    return entry.remedy === undefined ? base : { ...base, remedy: entry.remedy };
  });

  const check = `page structure (${checked.length} page${checked.length === 1 ? "" : "s"})`;

  // Every page unreachable is not a structure result; it is a failed check.
  if (unreachable.length === checked.length && checked.length > 0) {
    return {
      checked,
      aggregated,
      result: {
        check,
        findings: [],
        inconclusive: `None of the ${checked.length} pages could be fetched. First reason: ${unreachable[0]?.inconclusive ?? "unknown"}`,
      },
    };
  }

  return { checked, aggregated, result: { check, findings } };
};
