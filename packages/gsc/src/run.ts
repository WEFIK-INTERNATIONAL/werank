/**
 * The gap analysis end to end.
 *
 * Pages come from the site's own sitemap, fetched through the same polite
 * fetcher the readiness checker uses, so one run never hits a host faster than
 * it should.
 */
import {
  checkRobots,
  checkSitemap,
  isFetchFailure,
  samplePages,
  PoliteFetcher,
  type Fetcher,
} from "@wefik/readiness";
import { readExport, type ExportResult } from "./columns.js";
import { clusterQueries, gapsFrom, type QueryCluster } from "./cluster.js";
import { matchQueries, pageFromHtml } from "./targeting.js";
import type { PageText, QueryMatch } from "./types.js";

export interface GapOptions {
  readonly fetcher?: Fetcher;
  /**
   * Cap on pages read. Unset means every page in the sitemap.
   *
   * Capping is a correctness risk here, not just a speed trade-off: a page that
   * is not read cannot be matched, so whatever it covers is reported as a gap.
   */
  readonly pageLimit?: number;
}

export interface GapReport {
  readonly site: string;
  readonly checkedAt: string;
  readonly queryCount: number;
  readonly skippedRows: number;
  readonly pagesRead: readonly string[];
  readonly pagesUnreadable: readonly string[];
  /** Pages in the sitemap that were not read because of a cap. */
  readonly pagesSkippedByCap: number;
  readonly matches: readonly QueryMatch[];
  readonly clusters: readonly QueryCluster[];
}

export type GapResult =
  | { readonly kind: "ok"; readonly report: GapReport }
  | { readonly kind: "export-problem"; readonly problem: ExportResult }
  | { readonly kind: "no-pages"; readonly reason: string };

export const findGaps = async (
  csvText: string,
  site: string,
  options: GapOptions = {},
): Promise<GapResult> => {
  const parsed = readExport(csvText);
  if (parsed.kind !== "ok") return { kind: "export-problem", problem: parsed };

  const url = new URL(site.includes("://") ? site : `https://${site}`);
  const origin = url.origin;
  const fetcher = options.fetcher ?? new PoliteFetcher();

  const robots = await checkRobots(origin, fetcher);
  const sitemap = await checkSitemap(origin, robots.declaredSitemaps, fetcher);

  // Every page by default. samplePages still orders and de-duplicates, and
  // keeps the home page first.
  const available = sitemap.entries.length + 1;
  const limit = options.pageLimit ?? available;
  const urls = samplePages(url.toString(), sitemap.entries, limit);
  const skippedByCap = Math.max(0, available - urls.length);

  const pages: PageText[] = [];
  const unreadable: string[] = [];

  for (const pageUrl of urls) {
    const response = await fetcher.get(pageUrl);
    if (isFetchFailure(response)) {
      unreadable.push(pageUrl);
      continue;
    }
    pages.push(pageFromHtml(response.url, response.body));
  }

  // With no page to compare against, every query looks like a gap. Reporting
  // that as a content plan would be the product lying about its evidence.
  if (pages.length === 0) {
    return {
      kind: "no-pages",
      reason:
        unreadable.length === 0
          ? "No pages were found to compare against: the sitemap listed none and the home page was not reachable."
          : `None of the ${unreadable.length} pages tried could be read.`,
    };
  }

  const matches = matchQueries(parsed.rows, pages);
  const clusters = clusterQueries(gapsFrom(matches));

  return {
    kind: "ok",
    report: {
      site: url.toString(),
      checkedAt: new Date().toISOString(),
      queryCount: parsed.rows.length,
      skippedRows: parsed.skipped,
      pagesRead: pages.map((p) => p.url),
      pagesUnreadable: unreadable,
      pagesSkippedByCap: skippedByCap,
      matches,
      clusters,
    },
  };
};
