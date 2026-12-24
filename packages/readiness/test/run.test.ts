import { describe, expect, it } from "vitest";
import { StubFetcher } from "../src/fetcher.js";
import { runReadiness } from "../src/run.js";
import { toJson, toText } from "../src/report.js";
import { countBySeverity } from "../src/types.js";

const page = (body: string) => ({ url: "", status: 200, body, contentType: "text/html" });

const goodHtml = `<!doctype html><html><head>
<title>Tea Shop — loose leaf tea in Kolkata</title>
<meta name="description" content="A tea shop in Kolkata.">
<script type="application/ld+json">{"@type":"LocalBusiness","name":"Tea Shop"}</script>
</head><body><h1>Tea Shop</h1><h2>Our teas</h2>
<p>${"We sell loose leaf tea sourced from Darjeeling and Assam. ".repeat(20)}</p>
</body></html>`;

const site = (overrides: Record<string, unknown> = {}) =>
  new StubFetcher({
    "https://example.com/robots.txt": {
      url: "https://example.com/robots.txt",
      status: 200,
      body: "User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap.xml",
      contentType: "text/plain",
    },
    "https://example.com/sitemap.xml": {
      url: "https://example.com/sitemap.xml",
      status: 200,
      body: `<urlset><url><loc>https://example.com/</loc></url></urlset>`,
      contentType: "application/xml",
    },
    "https://example.com/": { ...page(goodHtml), url: "https://example.com/" },
    ...overrides,
  } as never);

describe("runReadiness", () => {
  it("reports no blockers for a well-configured site", async () => {
    const report = await runReadiness("https://example.com", {
      fetcher: site(),
      skipRendering: true,
      now: () => new Date("2026-12-24T00:00:00Z"),
    });
    const counts = countBySeverity(report.results);
    expect(counts.blocker).toBe(0);
    expect(report.site).toBe("https://example.com");
    expect(report.checkedAt).toBe("2026-12-24T00:00:00.000Z");
  });

  it("accepts a bare hostname", async () => {
    const report = await runReadiness("example.com", { fetcher: site(), skipRendering: true });
    expect(report.site).toBe("https://example.com");
  });

  it("flags a blocked retrieval crawler as a blocker", async () => {
    const fetcher = site({
      "https://example.com/robots.txt": {
        url: "https://example.com/robots.txt",
        status: 200,
        body: "User-agent: OAI-SearchBot\nDisallow: /",
        contentType: "text/plain",
      },
    });
    const report = await runReadiness("https://example.com", { fetcher, skipRendering: true });
    const findings = report.results.flatMap((r) => r.findings);
    const blocked = findings.find((f) => f.code === "robots.retrieval-blocked");
    expect(blocked?.severity).toBe("blocker");
    expect(blocked?.title).toContain("OpenAI");
  });

  it("does not treat a blocked training crawler as a blocker", async () => {
    const fetcher = site({
      "https://example.com/robots.txt": {
        url: "https://example.com/robots.txt",
        status: 200,
        body: "User-agent: GPTBot\nDisallow: /\nSitemap: https://example.com/sitemap.xml",
        contentType: "text/plain",
      },
    });
    const report = await runReadiness("https://example.com", { fetcher, skipRendering: true });
    const findings = report.results.flatMap((r) => r.findings);
    expect(findings.find((f) => f.code === "robots.training-blocked")?.severity).toBe("advice");
    expect(countBySeverity(report.results).blocker).toBe(0);
  });

  it("treats an absent robots.txt as permissive, not an error", async () => {
    const fetcher = site({
      "https://example.com/robots.txt": {
        url: "https://example.com/robots.txt",
        status: 404,
        body: "",
        contentType: undefined,
      },
    });
    const report = await runReadiness("https://example.com", { fetcher, skipRendering: true });
    const findings = report.results.flatMap((r) => r.findings);
    expect(findings.find((f) => f.code === "robots.absent")?.severity).toBe("advice");
  });

  it("calls a declared-but-missing sitemap a blocker", async () => {
    const fetcher = site({
      "https://example.com/sitemap.xml": {
        url: "https://example.com/sitemap.xml",
        status: 404,
        body: "",
        contentType: undefined,
      },
    });
    const report = await runReadiness("https://example.com", { fetcher, skipRendering: true });
    const findings = report.results.flatMap((r) => r.findings);
    expect(findings.find((f) => f.code === "sitemap.unreachable")?.severity).toBe("blocker");
  });

  it("flags a noindex meta tag as a blocker", async () => {
    const fetcher = site({
      "https://example.com/": {
        url: "https://example.com/",
        status: 200,
        body: `<html><head><title>x</title><meta name="robots" content="noindex"></head><body><h1>x</h1></body></html>`,
        contentType: "text/html",
      },
    });
    const report = await runReadiness("https://example.com", { fetcher, skipRendering: true });
    const findings = report.results.flatMap((r) => r.findings);
    expect(findings.find((f) => f.code === "page.noindex")?.severity).toBe("blocker");
  });

  it("marks a check inconclusive rather than passed when it cannot run", async () => {
    const fetcher = new StubFetcher({
      "https://example.com/robots.txt": { url: "https://example.com/robots.txt", error: "connection refused" },
    } as never);
    const report = await runReadiness("https://example.com", { fetcher, skipRendering: true });
    const robots = report.results.find((r) => r.check === "robots.txt");
    expect(robots?.inconclusive).toContain("connection refused");
    expect(robots?.findings).toEqual([]);
  });

  it("runs the rendering check with an injected renderer", async () => {
    const report = await runReadiness("https://example.com", {
      fetcher: site(),
      render: { renderHtml: () => Promise.resolve(`${goodHtml}<p>extra</p>`) },
    });
    const rendering = report.results.find((r) => r.check === "rendering");
    expect(rendering?.findings[0]?.code).toBe("render.content-in-html");
  });

  it("flags a JavaScript-dependent page as a blocker", async () => {
    const shell = `<html><head><title>App</title></head><body><div id="root"></div></body></html>`;
    const fetcher = site({
      "https://example.com/": { url: "https://example.com/", status: 200, body: shell, contentType: "text/html" },
    });
    const report = await runReadiness("https://example.com", {
      fetcher,
      render: { renderHtml: () => Promise.resolve(`<html><body><h1>App</h1><p>${"word ".repeat(300)}</p></body></html>`) },
    });
    const findings = report.results.flatMap((r) => r.findings);
    expect(findings.find((f) => f.code === "render.js-dependent")?.severity).toBe("blocker");
  });

  it("reports rendering as inconclusive when no browser is available", async () => {
    const report = await runReadiness("https://example.com", {
      fetcher: site(),
      render: { renderHtml: () => Promise.reject(new Error("no browser")) },
    });
    expect(report.results.find((r) => r.check === "rendering")?.inconclusive).toContain("no browser");
  });
});

describe("report rendering", () => {
  it("produces readable text with blockers called out", async () => {
    const fetcher = site({
      "https://example.com/robots.txt": {
        url: "https://example.com/robots.txt",
        status: 200,
        body: "User-agent: *\nDisallow: /",
        contentType: "text/plain",
      },
    });
    const report = await runReadiness("https://example.com", { fetcher, skipRendering: true });
    const text = toText(report);
    expect(text).toContain("WeRank — crawler readiness");
    expect(text).toContain("BLOCKER");
    expect(text).toContain("Blockers stop AI crawlers reading the site.");
  });

  it("says plainly when there are no blockers", async () => {
    const report = await runReadiness("https://example.com", { fetcher: site(), skipRendering: true });
    expect(toText(report)).toContain("No blockers");
  });

  it("produces valid JSON with a summary", async () => {
    const report = await runReadiness("https://example.com", { fetcher: site(), skipRendering: true });
    const parsed = JSON.parse(toJson(report)) as { summary: Record<string, number>; site: string };
    expect(parsed.site).toBe("https://example.com");
    expect(parsed.summary["blocker"]).toBe(0);
  });
});

describe("wording", () => {
  it("pluralises sitemap entry counts correctly", async () => {
    const one = await runReadiness("https://example.com", { fetcher: site(), skipRendering: true });
    const text = toText(one);
    expect(text).toContain("listing 1 URL.");
    expect(text).not.toContain("1 URLs");
  });
});
