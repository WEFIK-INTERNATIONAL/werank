import { describe, expect, it } from "vitest";
import { aggregate, checkPages, DEFAULT_PAGE_LIMIT, samplePages, type PageSample } from "../src/pages.js";
import { StubFetcher } from "../src/fetcher.js";
import type { Finding } from "../src/types.js";

describe("samplePages", () => {
  const entries = Array.from({ length: 100 }, (_, i) => `https://example.com/p${i}`);

  it("always puts the home page first", () => {
    expect(samplePages("https://example.com/", entries, 5)[0]).toBe("https://example.com/");
  });

  it("respects the limit", () => {
    expect(samplePages("https://example.com/", entries, 5)).toHaveLength(5);
  });

  it("spreads the sample across the sitemap instead of taking the front", () => {
    const sample = samplePages("https://example.com/", entries, 5);
    // Taking the front would give p0..p3. An even stride must reach deeper.
    expect(sample).not.toEqual([
      "https://example.com/",
      "https://example.com/p0",
      "https://example.com/p1",
      "https://example.com/p2",
      "https://example.com/p3",
    ]);
    expect(sample.some((u) => Number(u.split("/p")[1]) > 50)).toBe(true);
  });

  it("returns every entry when there are fewer than the limit", () => {
    const few = ["https://example.com/a", "https://example.com/b"];
    expect(samplePages("https://example.com/", few, 25)).toEqual([
      "https://example.com/",
      ...few,
    ]);
  });

  it("does not check the home page twice when the sitemap lists it", () => {
    const withHome = ["https://example.com/", "https://example.com/a"];
    const sample = samplePages("https://example.com/", withHome, 25);
    expect(sample.filter((u) => u === "https://example.com/")).toHaveLength(1);
  });

  it("treats a trailing slash as the same page", () => {
    const sample = samplePages("https://example.com/", ["https://example.com"], 25);
    expect(sample).toEqual(["https://example.com/"]);
  });

  it("handles an empty sitemap", () => {
    expect(samplePages("https://example.com/", [], 25)).toEqual(["https://example.com/"]);
  });

  it("returns nothing for a zero limit", () => {
    expect(samplePages("https://example.com/", entries, 0)).toEqual([]);
  });

  it("defaults to a sane page limit", () => {
    expect(samplePages("https://example.com/", entries)).toHaveLength(DEFAULT_PAGE_LIMIT);
  });
});

describe("aggregate", () => {
  const finding = (code: string, severity: Finding["severity"]): Finding => ({
    code,
    severity,
    title: `title-${code}`,
    detail: `detail-${code}`,
    remedy: `remedy-${code}`,
  });

  const samples: readonly PageSample[] = [
    { url: "https://example.com/a", findings: [finding("page.no-title", "warning")] },
    { url: "https://example.com/b", findings: [finding("page.no-title", "warning")] },
    { url: "https://example.com/c", findings: [finding("page.noindex", "blocker")] },
  ];

  it("collapses one finding code into a single entry with a count", () => {
    const result = aggregate(samples);
    const noTitle = result.find((f) => f.code === "page.no-title");
    expect(noTitle?.pageCount).toBe(2);
    expect(result.filter((f) => f.code === "page.no-title")).toHaveLength(1);
  });

  it("puts blockers before warnings regardless of count", () => {
    expect(aggregate(samples)[0]?.code).toBe("page.noindex");
  });

  it("orders equal severities by how many pages are affected", () => {
    const many: readonly PageSample[] = [
      { url: "a", findings: [finding("rare", "warning")] },
      { url: "b", findings: [finding("common", "warning")] },
      { url: "c", findings: [finding("common", "warning")] },
    ];
    expect(aggregate(many)[0]?.code).toBe("common");
  });

  it("keeps a few examples but not all of them", () => {
    const lots: readonly PageSample[] = Array.from({ length: 10 }, (_, i) => ({
      url: `https://example.com/p${i}`,
      findings: [finding("page.no-title", "warning")],
    }));
    const entry = aggregate(lots)[0];
    expect(entry?.pageCount).toBe(10);
    expect(entry?.examples).toHaveLength(3);
  });

  it("returns nothing for no samples", () => {
    expect(aggregate([])).toEqual([]);
  });
});

describe("checkPages", () => {
  const html = (title: string) =>
    `<html><head><title>${title}</title><meta name="description" content="d">
     <script type="application/ld+json">{"@type":"WebPage"}</script></head>
     <body><h1>${title}</h1><p>${"word ".repeat(200)}</p></body></html>`;

  it("checks the home page and the sampled pages", async () => {
    const fetcher = new StubFetcher({
      "https://example.com/": { url: "https://example.com/", status: 200, body: html("Home"), contentType: "text/html" },
      "https://example.com/a": { url: "https://example.com/a", status: 200, body: html("A"), contentType: "text/html" },
    } as never);
    const result = await checkPages("https://example.com/", ["https://example.com/a"], fetcher);
    expect(result.checked.map((c) => c.url)).toEqual(["https://example.com/", "https://example.com/a"]);
  });

  it("reports a finding true of every page once, with the count", async () => {
    const noTitle = `<html><body><h1>x</h1><p>${"word ".repeat(200)}</p></body></html>`;
    const pages = ["https://example.com/", "https://example.com/a", "https://example.com/b"];
    const fetcher = new StubFetcher(
      Object.fromEntries(
        pages.map((u) => [u, { url: u, status: 200, body: noTitle, contentType: "text/html" }]),
      ) as never,
    );
    const result = await checkPages("https://example.com/", pages.slice(1), fetcher);
    const titleFindings = result.result.findings.filter((f) => f.code === "page.no-title");
    expect(titleFindings).toHaveLength(1);
    expect(titleFindings[0]?.detail).toContain("3 of 3 pages checked");
  });

  it("fetches pages one at a time, not concurrently", async () => {
    const pages = ["https://example.com/", "https://example.com/a", "https://example.com/b"];
    const fetcher = new StubFetcher(
      Object.fromEntries(
        pages.map((u) => [u, { url: u, status: 200, body: html("x"), contentType: "text/html" }]),
      ) as never,
    );
    await checkPages("https://example.com/", pages.slice(1), fetcher);
    // Sequential requests mean the recorded order matches the sample order.
    expect(fetcher.requested).toEqual(pages);
  });

  it("names the page count in the check label", async () => {
    const fetcher = new StubFetcher({
      "https://example.com/": { url: "https://example.com/", status: 200, body: html("Home"), contentType: "text/html" },
    } as never);
    const result = await checkPages("https://example.com/", [], fetcher);
    expect(result.result.check).toBe("page structure (1 page)");
  });

  it("is inconclusive when no page could be fetched, not passing", async () => {
    const fetcher = new StubFetcher({
      "https://example.com/": { url: "https://example.com/", error: "connection refused" },
    } as never);
    const result = await checkPages("https://example.com/", [], fetcher);
    expect(result.result.inconclusive).toContain("None of the 1 pages could be fetched");
    expect(result.result.findings).toEqual([]);
  });

  it("still reports findings when only some pages were unreachable", async () => {
    const fetcher = new StubFetcher({
      "https://example.com/": { url: "https://example.com/", status: 200, body: html("Home"), contentType: "text/html" },
      "https://example.com/gone": { url: "https://example.com/gone", error: "404" },
    } as never);
    const result = await checkPages("https://example.com/", ["https://example.com/gone"], fetcher);
    expect(result.result.inconclusive).toBeUndefined();
    expect(result.result.findings.length).toBeGreaterThan(0);
  });
});

describe("aggregated detail must not imply pages share a page-specific value", () => {
  const withDetail = (url: string, detail: string): PageSample => ({
    url,
    findings: [{ code: "page.title", severity: "pass", title: "The page has a title", detail }],
  });

  it("does not present one page's detail as if it applied to all of them", () => {
    const entry = aggregate([
      withDetail("https://example.com/a", '"Page A"'),
      withDetail("https://example.com/b", '"Page B"'),
    ])[0];
    // Showing '"Page A"' beside "2 of 2 pages" would claim both pages have
    // that title. They do not.
    expect(entry?.detail).not.toBe('"Page A"');
    expect(entry?.detailVaries).toBe(true);
  });

  it("keeps the detail when every page genuinely shares it", () => {
    const entry = aggregate([
      withDetail("https://example.com/a", "No description found."),
      withDetail("https://example.com/b", "No description found."),
    ])[0];
    expect(entry?.detail).toBe("No description found.");
    expect(entry?.detailVaries).toBe(false);
  });

  it("says the value varies rather than quoting one page, in the report text", async () => {
    const page = (title: string) =>
      `<html><head><title>${title}</title></head><body><h1>${title}</h1><p>${"w ".repeat(200)}</p></body></html>`;
    const urls = ["https://example.com/", "https://example.com/a"];
    const fetcher = new StubFetcher({
      "https://example.com/": { url: urls[0], status: 200, body: page("Home"), contentType: "text/html" },
      "https://example.com/a": { url: urls[1], status: 200, body: page("About"), contentType: "text/html" },
    } as never);
    const result = await checkPages("https://example.com/", ["https://example.com/a"], fetcher);
    const titleFinding = result.result.findings.find((f) => f.code === "page.title");
    expect(titleFinding?.detail).toContain("varies by page");
    expect(titleFinding?.detail).not.toContain("Home");
  });
});
