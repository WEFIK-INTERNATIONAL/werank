/**
 * Turning observations into findings.
 *
 * Every finding states what was observed and cites the evidence. Nothing here
 * guesses: where a check cannot run, the result is marked inconclusive rather
 * than passed, because "we could not tell" and "it is fine" are different
 * answers and conflating them is how an audit tool starts lying.
 */
import type { CheckResult, Fetcher, Finding, FetchedResource } from "./types.js";
import { isFetchFailure } from "./types.js";
import { accessForAll, describeRule, parseRobots, robotsHygiene, type RobotsFile } from "./robots.js";
import {
  conventionalSitemapUrls,
  nonAbsoluteEntries,
  offHostEntries,
  parseSitemap,
} from "./sitemap.js";
import { analyse, hasJsonLdBlock, skippedHeadingLevels } from "./structure.js";

const ok = (code: string, title: string, detail: string): Finding => ({
  code,
  severity: "pass",
  title,
  detail,
});

/* ------------------------------------------------------------------ robots */

export interface RobotsCheck {
  readonly result: CheckResult;
  /** Parsed file, so later checks can reuse it without refetching. */
  readonly robots: RobotsFile | undefined;
  readonly declaredSitemaps: readonly string[];
}

export const checkRobots = async (origin: string, fetcher: Fetcher): Promise<RobotsCheck> => {
  const url = new URL("/robots.txt", origin).toString();
  const outcome = await fetcher.get(url);

  if (isFetchFailure(outcome)) {
    return {
      result: { check: "robots.txt", findings: [], inconclusive: `Could not fetch ${url}: ${outcome.error}` },
      robots: undefined,
      declaredSitemaps: [],
    };
  }

  if (outcome.status === 404) {
    // Not an error. No robots.txt means everything is permitted.
    return {
      result: {
        check: "robots.txt",
        findings: [
          {
            code: "robots.absent",
            severity: "advice",
            title: "There is no robots.txt",
            detail: "The site has no robots.txt, so every crawler is permitted everywhere. Nothing is blocked.",
            remedy: "A robots.txt is not required. Add one only when you want to point crawlers at your sitemap or keep them out of somewhere specific.",
            evidence: `${url} returned 404`,
          },
        ],
      },
      robots: undefined,
      declaredSitemaps: [],
    };
  }

  if (outcome.status !== 200) {
    return {
      result: {
        check: "robots.txt",
        findings: [
          {
            code: "robots.bad-status",
            severity: "warning",
            title: `robots.txt returned ${outcome.status}`,
            detail: "A robots.txt that does not return 200 or 404 leaves crawler behaviour unpredictable. Some crawlers treat a 5xx as 'disallow everything'.",
            remedy: "Make the file return 200 with the rules you want, or 404 if you have none.",
            evidence: `${url} returned ${outcome.status}`,
          },
        ],
      },
      robots: undefined,
      declaredSitemaps: [],
    };
  }

  const robots = parseRobots(outcome.body);
  const findings: Finding[] = [...robotsHygiene(robots)];

  const contentType = outcome.contentType ?? "";
  if (contentType !== "" && !contentType.includes("text/plain")) {
    findings.push({
      code: "robots.content-type",
      severity: "advice",
      title: "robots.txt is not served as text/plain",
      detail: `It is served as "${contentType}". Most crawlers cope, but the standard expects text/plain.`,
      remedy: "Serve robots.txt with Content-Type: text/plain.",
      evidence: contentType,
    });
  }

  // The part that matters: who can actually read the site.
  const access = accessForAll(robots, "/");
  const blocked = access.filter((a) => a.decision.verdict === "disallowed");
  const blockedRetrieval = blocked.filter(
    (a) => a.crawler.purpose === "retrieval" || a.crawler.purpose === "both",
  );
  const blockedTraining = blocked.filter((a) => a.crawler.purpose === "training");

  for (const entry of blockedRetrieval) {
    const rule = entry.decision.rule;
    findings.push({
      code: "robots.retrieval-blocked",
      severity: "blocker",
      title: `${entry.crawler.operator} cannot read your home page (${entry.crawler.token})`,
      detail: `${entry.crawler.token} fetches pages to answer questions people are asking now. Your robots.txt disallows it, so this site cannot appear in those answers.${entry.crawler.note === undefined ? "" : ` ${entry.crawler.note}`}`,
      remedy: `Allow ${entry.crawler.token} in robots.txt, unless you have decided you do not want to appear in ${entry.crawler.operator}'s answers.`,
      evidence:
        rule === undefined
          ? `matched User-agent: ${entry.decision.matchedAgent ?? "?"}`
          : `User-agent: ${entry.decision.matchedAgent ?? "?"} / ${describeRule(rule)}`,
    });
  }

  if (blockedTraining.length > 0) {
    const names = blockedTraining.map((a) => a.crawler.token).join(", ");
    findings.push({
      code: "robots.training-blocked",
      severity: "advice",
      title: "Training crawlers are blocked",
      detail: `These are disallowed: ${names}. They collect pages to train models rather than to answer a question now, so blocking them does not remove you from AI answers.`,
      remedy: "No action needed. This is a legitimate choice and is reported only so you know it is deliberate.",
      evidence: names,
    });
  }

  if (blockedRetrieval.length === 0) {
    findings.push(
      ok(
        "robots.retrieval-allowed",
        "AI assistants can read your home page",
        `All ${access.filter((a) => a.crawler.purpose !== "training").length} retrieval crawlers checked are allowed at /.`,
      ),
    );
  }

  return {
    result: { check: "robots.txt", findings },
    robots,
    declaredSitemaps: robots.sitemaps,
  };
};

/* ----------------------------------------------------------------- sitemap */

export interface SitemapCheck {
  readonly result: CheckResult;
  /** Page URLs found, so the page checks can reuse them without refetching. */
  readonly entries: readonly string[];
}

export const checkSitemap = async (
  origin: string,
  declaredSitemaps: readonly string[],
  fetcher: Fetcher,
): Promise<SitemapCheck> => {
  const findings: Finding[] = [];
  const candidates = declaredSitemaps.length > 0 ? declaredSitemaps : conventionalSitemapUrls(origin);

  if (declaredSitemaps.length === 0) {
    findings.push({
      code: "sitemap.not-declared",
      severity: "warning",
      title: "robots.txt does not point to a sitemap",
      detail: "Nothing in robots.txt names a sitemap, so a crawler has to guess where it is or discover pages by following links.",
      remedy: "Add a `Sitemap:` line to robots.txt with the full URL of your sitemap.",
    });
  }

  let found: FetchedResource | undefined;
  const tried: string[] = [];
  for (const candidate of candidates) {
    const outcome = await fetcher.get(candidate);
    tried.push(candidate);
    if (!isFetchFailure(outcome) && outcome.status === 200 && outcome.body.trim() !== "") {
      found = outcome;
      break;
    }
  }

  if (found === undefined) {
    findings.push({
      code: "sitemap.unreachable",
      severity: declaredSitemaps.length > 0 ? "blocker" : "warning",
      title: declaredSitemaps.length > 0 ? "The declared sitemap could not be fetched" : "No sitemap was found",
      detail:
        declaredSitemaps.length > 0
          ? "robots.txt names a sitemap, but it could not be retrieved. A sitemap that is advertised and missing is worse than none, because crawlers keep requesting it."
          : "Neither of the conventional sitemap locations returned a sitemap.",
      remedy: "Publish a sitemap and make sure the URL in robots.txt matches where it actually lives.",
      evidence: `tried: ${tried.join(", ")}`,
    });
    return { result: { check: "sitemap", findings }, entries: [] };
  }

  const parsed = parseSitemap(found.body);
  if (parsed.error !== undefined) {
    findings.push({
      code: "sitemap.invalid",
      severity: "blocker",
      title: "The sitemap is not valid",
      detail: parsed.error,
      remedy: "Regenerate the sitemap. A sitemap that does not parse is ignored entirely.",
      evidence: found.url,
    });
    return { result: { check: "sitemap", findings }, entries: [] };
  }

  const nonAbsolute = nonAbsoluteEntries(parsed.entries);
  if (nonAbsolute.length > 0) {
    findings.push({
      code: "sitemap.relative-urls",
      severity: "warning",
      title: "The sitemap contains URLs that are not absolute",
      detail: `${nonAbsolute.length} entr${nonAbsolute.length === 1 ? "y is" : "ies are"} not a full http(s) URL. The sitemap protocol requires absolute URLs, and these entries will be skipped.`,
      remedy: "Write every <loc> as a complete URL including the scheme and host.",
      evidence: nonAbsolute.slice(0, 3).join(", "),
    });
  }

  const offHost = offHostEntries(found.url, parsed.entries);
  if (offHost.length > 0) {
    findings.push({
      code: "sitemap.off-host",
      severity: "warning",
      title: "The sitemap lists URLs on a different host",
      detail: `${offHost.length} entr${offHost.length === 1 ? "y points" : "ies point"} at another host. Crawlers generally ignore cross-host entries unless the sitemap is cross-submitted correctly.`,
      remedy: "Keep each host's sitemap on that host, or set up cross-submission deliberately.",
      evidence: offHost.slice(0, 3).join(", "),
    });
  }

  if (parsed.entries.length === 0) {
    findings.push({
      code: "sitemap.empty",
      severity: "warning",
      title: "The sitemap is empty",
      detail: "The sitemap parsed correctly but lists no URLs.",
      remedy: "Regenerate it so it lists the pages you want found.",
      evidence: found.url,
    });
  } else {
    findings.push(
      ok(
        "sitemap.found",
        "A sitemap is published and valid",
        `${found.url} is a valid <${parsed.kind}> listing ${parsed.entries.length} ${parsed.kind === "sitemapindex" ? (parsed.entries.length === 1 ? "child sitemap" : "child sitemaps") : (parsed.entries.length === 1 ? "URL" : "URLs")}.`,
      ),
    );
  }

  // A sitemapindex lists child sitemaps, not pages. Following them is T3's
  // concern; for now only a urlset yields page URLs.
  const entries = parsed.kind === "urlset" ? parsed.entries : [];
  return { result: { check: "sitemap", findings }, entries };
};

/* --------------------------------------------------------------- structure */

/** How many words a page needs before we will call it substantial. */
const THIN_CONTENT_WORDS = 150;

export const checkStructure = async (pageUrl: string, fetcher: Fetcher): Promise<CheckResult> => {
  const outcome = await fetcher.get(pageUrl);
  if (isFetchFailure(outcome)) {
    return { check: "page structure", findings: [], inconclusive: `Could not fetch ${pageUrl}: ${outcome.error}` };
  }
  if (outcome.status !== 200) {
    return {
      check: "page structure",
      findings: [],
      inconclusive: `${pageUrl} returned ${outcome.status}, so there was no page to analyse.`,
    };
  }

  const page = analyse(outcome.body);
  const findings: Finding[] = [];

  if (page.metaRobots.includes("noindex")) {
    findings.push({
      code: "page.noindex",
      severity: "blocker",
      title: "This page asks not to be indexed",
      detail: "A meta robots tag on the page contains `noindex`. Crawlers that honour it will not keep this page at all, whatever robots.txt says.",
      remedy: "Remove `noindex` from the meta robots tag if this page should be findable. This is a common leftover from a staging site.",
      evidence: `<meta name="robots" content="${page.metaRobots.join(", ")}">`,
    });
  }

  if (page.title === undefined) {
    findings.push({
      code: "page.no-title",
      severity: "warning",
      title: "The page has no title",
      detail: "There is no non-empty <title>. The title is the strongest single signal of what a page is about.",
      remedy: "Add a <title> that says what the page is, in the words a person would use to ask for it.",
    });
  } else {
    findings.push(ok("page.title", "The page has a title", `"${page.title}"`));
  }

  if (page.metaDescription === undefined) {
    findings.push({
      code: "page.no-meta-description",
      severity: "advice",
      title: "The page has no meta description",
      detail: "There is no meta description. It is not a ranking factor, but it is often what gets quoted as a summary.",
      remedy: "Add a one-sentence description of what this page answers.",
    });
  }

  if (page.h1s.length === 0) {
    findings.push({
      code: "page.no-h1",
      severity: "warning",
      title: "The page has no h1 heading",
      detail: "No <h1> was found. Extraction relies on headings to work out what a section is about.",
      remedy: "Give the page one <h1> stating what it covers.",
    });
  } else if (page.h1s.length > 1) {
    findings.push({
      code: "page.multiple-h1",
      severity: "advice",
      title: "The page has more than one h1",
      detail: `${page.h1s.length} <h1> elements were found. It is valid HTML but it makes the page's subject ambiguous.`,
      remedy: "Keep one <h1> and demote the rest to <h2>.",
      evidence: page.h1s.slice(0, 3).join(" | "),
    });
  }

  const skipped = skippedHeadingLevels(page.headingLevels);
  if (skipped.length > 0) {
    findings.push({
      code: "page.heading-jumps",
      severity: "advice",
      title: "Heading levels skip a step",
      detail: `The heading sequence jumps, for example straight to an h${skipped[0]}. This makes the page's structure harder to follow.`,
      remedy: "Use heading levels in order so the page has a clear outline.",
      evidence: `levels: ${page.headingLevels.join(", ")}`,
    });
  }

  if (page.structuredDataTypes.length > 0) {
    findings.push(
      ok("page.structured-data", "The page has structured data", `Types declared: ${page.structuredDataTypes.join(", ")}.`),
    );
  } else if (hasJsonLdBlock(outcome.body)) {
    findings.push({
      code: "page.structured-data-broken",
      severity: "warning",
      title: "Structured data is present but could not be read",
      detail: "The page has a JSON-LD block, but it did not parse, so none of it counts.",
      remedy: "Validate the JSON-LD. A trailing comma or an unescaped quote silently discards the whole block.",
    });
  } else {
    findings.push({
      code: "page.no-structured-data",
      severity: "advice",
      title: "The page has no structured data",
      detail: "No JSON-LD was found. Structured data is how a page states plainly what it is, rather than leaving it to be inferred.",
      remedy: "Add JSON-LD describing what this page is — an Organization, a LocalBusiness, a Product, an FAQPage, whichever fits.",
    });
  }

  if (page.wordCount < THIN_CONTENT_WORDS) {
    findings.push({
      code: "page.thin-content",
      severity: "warning",
      title: "There is very little text in the HTML",
      detail: `Only ${page.wordCount} words of text were found in the HTML. Either the page is genuinely thin, or its content arrives via JavaScript — the rendering check tells them apart.`,
      remedy: "See the rendering check before acting on this.",
    });
  }

  return { check: "page structure", findings };
};
