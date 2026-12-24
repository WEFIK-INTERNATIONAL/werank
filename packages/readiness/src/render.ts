/**
 * Does the content exist in the HTML, or only after JavaScript runs?
 *
 * This is the check that makes sense of a thin-content warning. A page whose
 * text appears only after hydration is readable by a browser and, to varying
 * and unpredictable degrees, not by the agents that fetch pages to answer a
 * question. The honest finding is "your content is not in the HTML", not a
 * claim about any particular crawler's abilities.
 *
 * Chromium is optional. Where it is unavailable the check reports itself as
 * inconclusive rather than quietly passing.
 */
import type { CheckResult, Finding } from "./types.js";
import { visibleText } from "./structure.js";

export interface RenderComparison {
  readonly rawWords: number;
  readonly renderedWords: number;
  /** Rendered words as a multiple of raw words. */
  readonly ratio: number;
}

/** Below this share of its rendered text present in the raw HTML, a page is JS-dependent. */
const RAW_SHARE_THRESHOLD = 0.5;

export const compareRendering = (rawHtml: string, renderedHtml: string): RenderComparison => {
  const rawWords = visibleText(rawHtml).split(/\s+/).filter((w) => w !== "").length;
  const renderedWords = visibleText(renderedHtml).split(/\s+/).filter((w) => w !== "").length;
  return {
    rawWords,
    renderedWords,
    ratio: rawWords === 0 ? (renderedWords === 0 ? 1 : 0) : renderedWords / rawWords,
  };
};

export const renderFindings = (pageUrl: string, comparison: RenderComparison): readonly Finding[] => {
  const { rawWords, renderedWords } = comparison;
  const rawShare = renderedWords === 0 ? 1 : rawWords / renderedWords;

  if (renderedWords === 0) {
    return [
      {
        code: "render.empty",
        severity: "blocker",
        title: "The page has no text even after rendering",
        detail: "Nothing readable was found with JavaScript enabled either, so there is no content for anything to extract.",
        remedy: "Check that the page actually loads.",
        evidence: pageUrl,
      },
    ];
  }

  if (rawShare < RAW_SHARE_THRESHOLD) {
    return [
      {
        code: "render.js-dependent",
        severity: "blocker",
        title: "Most of the page's content is not in the HTML",
        detail: `The HTML as served contains ${rawWords} words; after JavaScript runs there are ${renderedWords}. Only ${Math.round(rawShare * 100)}% of the content is present without running scripts. Agents that fetch a page to answer a question often read the HTML as served, and would see the smaller version.`,
        remedy: "Server-render the main content, or pre-render it at build time, so the text is in the HTML before any script runs.",
        evidence: `${rawWords} raw words vs ${renderedWords} rendered`,
      },
    ];
  }

  return [
    {
      code: "render.content-in-html",
      severity: "pass",
      title: "The content is in the HTML",
      detail: `${rawWords} of ${renderedWords} words (${Math.round(rawShare * 100)}%) are present before any JavaScript runs.`,
    },
  ];
};

export interface RenderOptions {
  /** Injected for tests, and to allow running without Chromium. */
  readonly renderHtml?: (url: string) => Promise<string>;
  readonly timeoutMs?: number;
}

/**
 * Load Playwright without making it a hard dependency.
 *
 * `import("playwright")` resolves only from node_modules on the import path.
 * Playwright is frequently installed globally and exposed via NODE_PATH, which
 * ESM resolution ignores and CommonJS resolution honours -- so a CJS require is
 * what finds it in those environments. Still optional: a failure here surfaces
 * as an inconclusive rendering check, never as a crash.
 */
const loadPlaywright = async (): Promise<PlaywrightModule> => {
  try {
    return (await import("playwright")) as unknown as PlaywrightModule;
  } catch {
    const { createRequire } = await import("node:module");
    const require = createRequire(import.meta.url);
    return require("playwright") as PlaywrightModule;
  }
};

interface PlaywrightModule {
  readonly chromium: {
    launch(options?: { args?: string[] }): Promise<{
      newPage(options?: { userAgent?: string }): Promise<{
        goto(url: string, options?: { waitUntil?: string; timeout?: number }): Promise<unknown>;
        content(): Promise<string>;
      }>;
      close(): Promise<void>;
    }>;
  };
}

/** Fetch a page with Chromium and return the HTML after scripts have run. */
const renderWithChromium = async (url: string, timeoutMs: number): Promise<string> => {
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ userAgent: "WeRankBot/0.1 (+https://wefik.in/werank)" });
    await page.goto(url, { waitUntil: "networkidle", timeout: timeoutMs });
    return await page.content();
  } finally {
    await browser.close();
  }
};

export const checkRendering = async (
  pageUrl: string,
  rawHtml: string,
  options: RenderOptions = {},
): Promise<CheckResult> => {
  const render = options.renderHtml ?? ((url: string) => renderWithChromium(url, options.timeoutMs ?? 30_000));
  let renderedHtml: string;
  try {
    renderedHtml = await render(pageUrl);
  } catch (cause) {
    return {
      check: "rendering",
      findings: [],
      inconclusive: `Could not render the page with a browser: ${cause instanceof Error ? cause.message : String(cause)}`,
    };
  }
  return { check: "rendering", findings: renderFindings(pageUrl, compareRendering(rawHtml, renderedHtml)) };
};
