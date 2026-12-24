import { describe, expect, it } from "vitest";
import { briefFor, safeSlug, renderBriefs } from "../src/brief.js";
import type { QueryCluster } from "../src/cluster.js";

const cluster = (over: Partial<QueryCluster> = {}): QueryCluster => ({
  primary: { query: "wedding photographer kolkata", impressions: 500, targeting: "none" },
  queries: [
    { query: "wedding photographer kolkata", impressions: 500, targeting: "none", position: 18.3 },
    { query: "wedding photographer kolkata price", impressions: 200, targeting: "none" },
  ],
  totalImpressions: 700,
  sharedTerms: ["wedding", "photographer", "kolkata"],
  ...over,
});

describe("safeSlug", () => {
  it("turns a query into a filename-safe slug", () => {
    expect(safeSlug("Wedding Photographer, Kolkata")).toBe("wedding-photographer-kolkata");
  });

  it("strips path separators so a query cannot escape the output directory", () => {
    expect(safeSlug("../../etc/passwd")).toBe("etc-passwd");
    expect(safeSlug("a/b\\c")).toBe("a-b-c");
  });

  it("refuses to produce a name that is only dots", () => {
    expect(safeSlug("..")).toBe("untitled");
    expect(safeSlug("...")).toBe("untitled");
  });

  it("produces something usable for a query of only punctuation", () => {
    expect(safeSlug("!!!")).toBe("untitled");
  });

  it("caps the length, because filesystems do", () => {
    expect(safeSlug("x".repeat(300)).length).toBeLessThanOrEqual(80);
  });
});

describe("briefFor", () => {
  it("names the queries the page must answer", () => {
    const text = briefFor(cluster());
    expect(text).toContain("wedding photographer kolkata price");
  });

  it("states the demand behind the page", () => {
    expect(briefFor(cluster())).toContain("700");
  });

  it("says plainly that no page covers this when none does", () => {
    expect(briefFor(cluster())).toContain("No page on the site targets");
  });

  it("points at the existing page to extend, rather than suggesting a duplicate", () => {
    const weak = {
      query: "wedding photographer kolkata",
      impressions: 500,
      targeting: "weak" as const,
      page: "https://example.com/about",
    };
    const text = briefFor(cluster({ primary: weak, queries: [weak] }));
    expect(text).toContain("https://example.com/about");
    expect(text).toContain("Extend");
  });

  it("reports the best position the site already holds", () => {
    expect(briefFor(cluster())).toContain("18.3");
  });

  it("does not invent a position when the export carried none", () => {
    const text = briefFor(
      cluster({ queries: [{ query: "q", impressions: 10, targeting: "none" }] }),
    );
    expect(text).not.toContain("Best current position");
  });

  it("carries the caveat that clustering is by shared words, not meaning", () => {
    expect(briefFor(cluster())).toContain("shared words");
  });

  it("neutralises a leading equals sign so a query cannot become a spreadsheet formula", () => {
    const text = briefFor(
      cluster({
        primary: { query: "=cmd|calc", impressions: 10, targeting: "none" },
        queries: [{ query: "=cmd|calc", impressions: 10, targeting: "none" }],
      }),
    );
    expect(text).not.toMatch(/^\s*=cmd/m);
    expect(text).toContain("cmd|calc");
  });
});

describe("renderBriefs", () => {
  it("writes one section per cluster, largest first", () => {
    const text = renderBriefs([
      cluster({
        totalImpressions: 100,
        primary: { query: "small topic", impressions: 100, targeting: "none" },
        queries: [{ query: "small topic", impressions: 100, targeting: "none" }],
      }),
      cluster({
        totalImpressions: 900,
        primary: { query: "big topic", impressions: 900, targeting: "none" },
        queries: [{ query: "big topic", impressions: 900, targeting: "none" }],
      }),
    ]);
    expect(text.indexOf("big topic")).toBeLessThan(text.indexOf("small topic"));
  });

  it("says so plainly when there are no gaps, rather than printing an empty plan", () => {
    expect(renderBriefs([])).toContain("No content gaps");
  });
});

describe("renderBriefs caveats", () => {
  it("warns loudly when pages were left unread, because those become false gaps", () => {
    const text = renderBriefs([cluster()], { pagesUnread: 74 });
    expect(text).toContain("74 pages of this site were not read");
    expect(text).toContain("appears below as a gap");
  });

  it("leaves the warning out when every page was read", () => {
    expect(renderBriefs([cluster()], { pagesUnread: 0 })).not.toContain("were not read");
  });

  it("says grouping is near-duplicates only, not topical", () => {
    expect(renderBriefs([cluster()])).toContain("near-duplicate queries only");
  });
});
