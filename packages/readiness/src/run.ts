/** Running the whole readiness check for one site. */
import type { Fetcher, ReadinessReport, CheckResult } from "./types.js";
import { isFetchFailure } from "./types.js";
import { PoliteFetcher } from "./fetcher.js";
import { checkRobots, checkSitemap } from "./checks.js";
import { checkPages, DEFAULT_PAGE_LIMIT } from "./pages.js";
import { checkRendering, type RenderOptions } from "./render.js";

export interface ReadinessOptions {
  readonly fetcher?: Fetcher;
  /** Skip the browser-based rendering check. */
  readonly skipRendering?: boolean;
  /** How many pages to check, home page included. Default 25. */
  readonly pageLimit?: number;
  readonly render?: RenderOptions;
  readonly now?: () => Date;
}

export const runReadiness = async (
  site: string,
  options: ReadinessOptions = {},
): Promise<ReadinessReport> => {
  const url = new URL(site.includes("://") ? site : `https://${site}`);
  const origin = url.origin;
  const fetcher = options.fetcher ?? new PoliteFetcher();
  const results: CheckResult[] = [];

  const robots = await checkRobots(origin, fetcher);
  results.push(robots.result);

  const sitemap = await checkSitemap(origin, robots.declaredSitemaps, fetcher);
  results.push(sitemap.result);

  const homeUrl = url.toString();
  const pages = await checkPages(
    homeUrl,
    sitemap.entries,
    fetcher,
    options.pageLimit ?? DEFAULT_PAGE_LIMIT,
  );
  results.push(pages.result);

  if (options.skipRendering !== true) {
    const home = await fetcher.get(homeUrl);
    if (isFetchFailure(home)) {
      results.push({ check: "rendering", findings: [], inconclusive: `Could not fetch ${homeUrl}: ${home.error}` });
    } else {
      results.push(await checkRendering(homeUrl, home.body, options.render ?? {}));
    }
  }

  return {
    site: origin,
    checkedAt: (options.now?.() ?? new Date()).toISOString(),
    results,
  };
};
