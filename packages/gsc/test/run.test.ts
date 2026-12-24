import { describe, expect, it } from "vitest";
import { StubFetcher } from "@wefik/readiness";
import { findGaps } from "../src/run.js";

const page = (title: string, body = "") =>
  `<html><head><title>${title}</title></head><body><h1>${title}</h1><p>${body}</p></body></html>`;

const site = "https://example.com";

const stub = (over: Record<string, unknown> = {}) =>
  new StubFetcher({
    "https://example.com/robots.txt": {
      url: "https://example.com/robots.txt",
      status: 200,
      body: "User-agent: *\nDisallow:\nSitemap: https://example.com/sitemap.xml",
      contentType: "text/plain",
    },
    "https://example.com/sitemap.xml": {
      url: "https://example.com/sitemap.xml",
      status: 200,
      body: `<?xml version="1.0"?><urlset><url><loc>https://example.com/weddings</loc></url></urlset>`,
      contentType: "application/xml",
    },
    "https://example.com/": {
      url: "https://example.com/",
      status: 200,
      body: page("Example Studio"),
      contentType: "text/html",
    },
    "https://example.com/weddings": {
      url: "https://example.com/weddings",
      status: 200,
      body: page("Wedding Photography"),
      contentType: "text/html",
    },
    ...over,
  } as never);

const csv = "Query,Impressions,Position\nwedding photography,500,4.2\ndrone videography,300,22.1\n";

describe("findGaps", () => {
  it("reports a query with no page as a gap and leaves a covered one out", async () => {
    const result = await findGaps(csv, site, { fetcher: stub() });
    if (result.kind !== "ok") throw new Error(result.kind);
    expect(result.report.clusters).toHaveLength(1);
    expect(result.report.clusters[0]?.primary.query).toBe("drone videography");
  });

  it("reads pages from the sitemap as well as the home page", async () => {
    const result = await findGaps(csv, site, { fetcher: stub() });
    if (result.kind !== "ok") throw new Error(result.kind);
    expect(result.report.pagesRead).toContain("https://example.com/weddings");
  });

  it("accepts a bare hostname", async () => {
    const result = await findGaps(csv, "example.com", { fetcher: stub() });
    expect(result.kind).toBe("ok");
  });

  it("hands an export problem back instead of a report", async () => {
    const result = await findGaps("Clicks\n2", site, { fetcher: stub() });
    expect(result.kind).toBe("export-problem");
    if (result.kind === "export-problem") expect(result.problem.kind).toBe("missing-columns");
  });

  it("refuses to call everything a gap when no page could be read", async () => {
    // With nothing to compare against, every query is unmatched. Reporting that
    // as a content plan would be inventing evidence.
    const blind = new StubFetcher({
      "https://example.com/robots.txt": { url: "https://example.com/robots.txt", error: "refused" },
      "https://example.com/sitemap.xml": { url: "https://example.com/sitemap.xml", error: "refused" },
      "https://example.com/sitemap_index.xml": { url: "https://example.com/sitemap_index.xml", error: "refused" },
      "https://example.com/": { url: "https://example.com/", error: "refused" },
    } as never);
    const result = await findGaps(csv, site, { fetcher: blind });
    expect(result.kind).toBe("no-pages");
  });

  it("records pages it could not read rather than passing over them", async () => {
    const result = await findGaps(csv, site, {
      fetcher: stub({
        "https://example.com/weddings": { url: "https://example.com/weddings", error: "500" },
      }),
    });
    if (result.kind !== "ok") throw new Error(result.kind);
    expect(result.report.pagesUnreadable).toContain("https://example.com/weddings");
  });

  it("carries the count of skipped export rows into the report", async () => {
    const result = await findGaps("Query,Impressions\n,1\nreal,5", site, { fetcher: stub() });
    if (result.kind !== "ok") throw new Error(result.kind);
    expect(result.report.skippedRows).toBe(1);
  });

  it("works when the site publishes no sitemap, using the home page alone", async () => {
    const noSitemap = new StubFetcher({
      "https://example.com/robots.txt": {
        url: "https://example.com/robots.txt",
        status: 200,
        body: "User-agent: *\nDisallow:",
        contentType: "text/plain",
      },
      "https://example.com/sitemap.xml": { url: "https://example.com/sitemap.xml", status: 404, body: "", contentType: "text/html" },
      "https://example.com/sitemap_index.xml": { url: "https://example.com/sitemap_index.xml", status: 404, body: "", contentType: "text/html" },
      "https://example.com/": { url: "https://example.com/", status: 200, body: page("Wedding Photography"), contentType: "text/html" },
    } as never);
    const result = await findGaps(csv, site, { fetcher: noSitemap });
    if (result.kind !== "ok") throw new Error(result.kind);
    expect(result.report.pagesRead).toEqual(["https://example.com/"]);
  });
});

describe("reading every page, because an unread page becomes a false gap", () => {
  const manyPages = (count: number) => {
    const locs = Array.from({ length: count }, (_, i) => `<url><loc>https://example.com/p${i}</loc></url>`).join("");
    const entries: Record<string, unknown> = {
      "https://example.com/robots.txt": {
        url: "https://example.com/robots.txt",
        status: 200,
        body: "User-agent: *\nDisallow:\nSitemap: https://example.com/sitemap.xml",
        contentType: "text/plain",
      },
      "https://example.com/sitemap.xml": {
        url: "https://example.com/sitemap.xml",
        status: 200,
        body: `<?xml version="1.0"?><urlset>${locs}</urlset>`,
        contentType: "application/xml",
      },
      "https://example.com/": { url: "https://example.com/", status: 200, body: page("Home"), contentType: "text/html" },
    };
    for (let i = 0; i < count; i += 1) {
      entries[`https://example.com/p${i}`] = {
        url: `https://example.com/p${i}`,
        status: 200,
        body: page(`Page ${i}`),
        contentType: "text/html",
      };
    }
    return new StubFetcher(entries as never);
  };

  it("reads every sitemap page when no cap is given", async () => {
    const result = await findGaps(csv, site, { fetcher: manyPages(60) });
    if (result.kind !== "ok") throw new Error(result.kind);
    expect(result.report.pagesRead).toHaveLength(61);
    expect(result.report.pagesSkippedByCap).toBe(0);
  });

  it("counts the pages a cap left unread, rather than hiding the cap", async () => {
    const result = await findGaps(csv, site, { fetcher: manyPages(60), pageLimit: 10 });
    if (result.kind !== "ok") throw new Error(result.kind);
    expect(result.report.pagesRead).toHaveLength(10);
    expect(result.report.pagesSkippedByCap).toBe(51);
  });

  it("finds a page that a sample would have missed", async () => {
    // The gap-analysis bug this guards: /seo/paid-seo-management exists and
    // targets a query, but sampling never read it, so the query was reported as
    // a gap and the brief asked for a page that was already there.
    const locs = Array.from({ length: 40 }, (_, i) => `<url><loc>https://example.com/filler-${i}</loc></url>`).join("");
    const fetcher = new StubFetcher({
      "https://example.com/robots.txt": {
        url: "https://example.com/robots.txt",
        status: 200,
        body: "User-agent: *\nDisallow:\nSitemap: https://example.com/sitemap.xml",
        contentType: "text/plain",
      },
      "https://example.com/sitemap.xml": {
        url: "https://example.com/sitemap.xml",
        status: 200,
        body: `<?xml version="1.0"?><urlset>${locs}<url><loc>https://example.com/seo/paid-seo-management</loc></url></urlset>`,
        contentType: "application/xml",
      },
      "https://example.com/": { url: "https://example.com/", status: 200, body: page("Home"), contentType: "text/html" },
      "https://example.com/seo/paid-seo-management": {
        url: "https://example.com/seo/paid-seo-management",
        status: 200,
        body: page("Managed Search Advertising"),
        contentType: "text/html",
      },
      ...Object.fromEntries(
        Array.from({ length: 40 }, (_, i) => [
          `https://example.com/filler-${i}`,
          { url: `https://example.com/filler-${i}`, status: 200, body: page(`Filler ${i}`), contentType: "text/html" },
        ]),
      ),
    } as never);

    const result = await findGaps("Query,Impressions\npaid seo management,640", site, { fetcher });
    if (result.kind !== "ok") throw new Error(result.kind);
    expect(result.report.clusters).toEqual([]);
  });
});
