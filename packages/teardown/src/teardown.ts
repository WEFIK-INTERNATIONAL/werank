/**
 * What the capture actually says.
 *
 * The finding this exists for is "retrieved and then not cited": a page the
 * assistant read and chose not to use. A rank tracker cannot see it, and it is
 * a different problem from not being found at all -- the page was reachable and
 * readable and still lost, so the fix is the content rather than the crawling.
 */
import type { Capture, RetrievedEntry } from "./capture.js";

export interface PageRef {
  readonly url: string;
  readonly position?: number;
}

/** What happened to the project's own pages in this run. */
export type Verdict = "cited" | "read-and-dropped" | "absent";

export interface Teardown {
  readonly prompt: string;
  readonly assistant: string;
  readonly capturedAt: string | undefined;
  readonly answerText: string | undefined;
  readonly fanoutQueries: readonly string[];
  readonly verdict: Verdict;
  readonly retrieved: readonly PageRef[];
  readonly cited: readonly PageRef[];
  readonly retrievedNotCited: readonly PageRef[];
  readonly citedNotRetrieved: readonly PageRef[];
  readonly ownRetrieved: readonly PageRef[];
  readonly ownCited: readonly PageRef[];
  readonly ownRetrievedNotCited: readonly PageRef[];
  readonly competitorsCited: readonly PageRef[];
  readonly competitorDomains: readonly string[];
}

const host = (url: string): string | undefined => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return undefined;
  }
};

/**
 * Whether a URL belongs to a site.
 *
 * Matches the host and its subdomains. The dot in the suffix check is the point:
 * without it `notwefik.in` ends with `wefik.in` and counts as ours, which would
 * quietly file a competitor's page as our own.
 */
export const sameSite = (url: string, domain: string): boolean => {
  const urlHost = host(url);
  const siteHost = domain.toLowerCase().replace(/^www\./, "");
  if (urlHost === undefined || siteHost === "") return false;
  return urlHost === siteHost || urlHost.endsWith(`.${siteHost}`);
};

/** Retrieval order, with unpositioned pages last. */
const byPosition = (a: PageRef, b: PageRef): number => {
  if (a.position === undefined && b.position === undefined) return a.url.localeCompare(b.url);
  if (a.position === undefined) return 1;
  if (b.position === undefined) return -1;
  return a.position - b.position;
};

const toRef = (entry: RetrievedEntry): PageRef =>
  entry.position === undefined ? { url: entry.url } : { url: entry.url, position: entry.position };

export const tearDown = (capture: Capture, domain: string): Teardown => {
  const retrieved = capture.retrieved.map(toRef).toSorted(byPosition);
  const retrievedUrls = new Set(retrieved.map((page) => page.url));
  const citedUrls = new Set(capture.cited);

  // A cited URL keeps its retrieval position where it had one, so the report can
  // say where in the retrieval set the assistant found what it used.
  const positionOf = new Map(retrieved.map((page) => [page.url, page.position]));
  const cited: PageRef[] = capture.cited
    .map((url) => {
      const position = positionOf.get(url);
      return position === undefined ? { url } : { url, position };
    })
    .toSorted(byPosition);

  const retrievedNotCited = retrieved.filter((page) => !citedUrls.has(page.url));
  const citedNotRetrieved = cited.filter((page) => !retrievedUrls.has(page.url));

  const ownRetrieved = retrieved.filter((page) => sameSite(page.url, domain));
  const ownCited = cited.filter((page) => sameSite(page.url, domain));
  const ownRetrievedNotCited = retrievedNotCited.filter((page) => sameSite(page.url, domain));

  const competitorsCited = cited.filter((page) => !sameSite(page.url, domain));
  const competitorDomains = [
    ...new Set(competitorsCited.map((page) => host(page.url)).filter((h): h is string => h !== undefined)),
  ].sort();

  /*
    Three outcomes, and they call for different work.

    Cited: it worked. Read and dropped: the page was reachable and readable and
    still lost, so the content is the problem. Absent: it was never retrieved,
    which is a discovery problem and belongs to the readiness checker.
  */
  const verdict: Verdict =
    ownCited.length > 0 ? "cited" : ownRetrieved.length > 0 ? "read-and-dropped" : "absent";

  return {
    prompt: capture.prompt,
    assistant: capture.assistant,
    capturedAt: capture.capturedAt,
    answerText: capture.answerText,
    fanoutQueries: capture.fanoutQueries,
    verdict,
    retrieved,
    cited,
    retrievedNotCited,
    citedNotRetrieved,
    ownRetrieved,
    ownCited,
    ownRetrievedNotCited,
    competitorsCited,
    competitorDomains,
  };
};
