import { describe, expect, it } from "vitest";
import {
  conventionalSitemapUrls,
  nonAbsoluteEntries,
  offHostEntries,
  parseSitemap,
} from "../src/sitemap.js";

describe("parseSitemap", () => {
  it("reads a urlset", () => {
    const result = parseSitemap(`<?xml version="1.0"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.com/</loc></url>
  <url><loc>https://example.com/about</loc></url>
</urlset>`);
    expect(result.kind).toBe("urlset");
    expect(result.entries).toEqual(["https://example.com/", "https://example.com/about"]);
  });

  it("reads a single-entry urlset as an array", () => {
    const result = parseSitemap(`<urlset><url><loc>https://example.com/</loc></url></urlset>`);
    expect(result.entries).toEqual(["https://example.com/"]);
  });

  it("reads a sitemapindex", () => {
    const result = parseSitemap(`<sitemapindex>
  <sitemap><loc>https://example.com/a.xml</loc></sitemap>
  <sitemap><loc>https://example.com/b.xml</loc></sitemap>
</sitemapindex>`);
    expect(result.kind).toBe("sitemapindex");
    expect(result.entries).toHaveLength(2);
  });

  it("reports a root element it does not recognise", () => {
    const result = parseSitemap("<html><body>not a sitemap</body></html>");
    expect(result.kind).toBe("unknown");
    expect(result.error).toBeDefined();
  });

  it("reports malformed XML rather than throwing", () => {
    const result = parseSitemap("<urlset><url><loc>broken");
    expect(result.kind).toBe("unknown");
    expect(result.error).toBeDefined();
  });

  it("ignores entries with no loc", () => {
    const result = parseSitemap(`<urlset><url><lastmod>2026-01-01</lastmod></url></urlset>`);
    expect(result.entries).toEqual([]);
  });
});

describe("entry validation", () => {
  it("finds entries on another host", () => {
    const entries = ["https://example.com/a", "https://other.com/b"];
    expect(offHostEntries("https://example.com/sitemap.xml", entries)).toEqual(["https://other.com/b"]);
  });

  it("treats a subdomain as another host", () => {
    const entries = ["https://www.example.com/a"];
    expect(offHostEntries("https://example.com/sitemap.xml", entries)).toEqual(["https://www.example.com/a"]);
  });

  it("finds entries that are not absolute http URLs", () => {
    const entries = ["/relative", "https://example.com/ok", "ftp://example.com/x", "not a url"];
    expect(nonAbsoluteEntries(entries)).toEqual(["/relative", "ftp://example.com/x", "not a url"]);
  });
});

describe("conventionalSitemapUrls", () => {
  it("suggests the standard locations for an origin", () => {
    expect(conventionalSitemapUrls("https://example.com")).toEqual([
      "https://example.com/sitemap.xml",
      "https://example.com/sitemap_index.xml",
    ]);
  });
});
