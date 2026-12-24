import { describe, expect, it } from "vitest";
import { toJson, toText } from "../src/report.js";
import type { ReadinessReport } from "../src/types.js";

const report = (results: ReadinessReport["results"]): ReadinessReport => ({
  site: "https://example.com",
  checkedAt: "2026-12-24T00:00:00.000Z",
  results,
});

describe("the all-clear is only given when the checks actually ran", () => {
  it("does not claim crawlers can read the site when the checks were inconclusive", () => {
    const text = toText(
      report([
        { check: "robots.txt", findings: [], inconclusive: "Could not fetch robots.txt: fetch failed" },
        { check: "page structure", findings: [], inconclusive: "Could not fetch the page: fetch failed" },
      ]),
    );
    // The bug this test exists for: an audit tool must never turn "we could
    // not tell" into "this is fine". See ADR-0008.
    expect(text).not.toContain("No blockers: AI crawlers can reach and read this site");
    expect(text).toContain("could not be checked");
  });

  it("gives the all-clear when every check ran and found no blocker", () => {
    const text = toText(
      report([
        {
          check: "robots.txt",
          findings: [{ code: "robots.retrieval-allowed", severity: "pass", title: "ok", detail: "ok" }],
        },
      ]),
    );
    expect(text).toContain("No blockers");
  });

  it("names how many checks could not run", () => {
    const text = toText(
      report([
        { check: "robots.txt", findings: [], inconclusive: "no network" },
        { check: "sitemap", findings: [], inconclusive: "no network" },
        {
          check: "page structure",
          findings: [{ code: "page.title", severity: "pass", title: "ok", detail: "ok" }],
        },
      ]),
    );
    expect(text).toContain("2 of 3 checks could not be checked");
  });

  it("still leads with blockers when some checks were inconclusive", () => {
    const text = toText(
      report([
        {
          check: "robots.txt",
          findings: [{ code: "robots.retrieval-blocked", severity: "blocker", title: "blocked", detail: "d" }],
        },
        { check: "rendering", findings: [], inconclusive: "no browser" },
      ]),
    );
    expect(text).toContain("Blockers stop AI crawlers reading the site.");
    expect(text).toContain("could not be checked");
  });

  it("reports inconclusive checks in the JSON summary", () => {
    const parsed = JSON.parse(
      toJson(report([{ check: "robots.txt", findings: [], inconclusive: "no network" }])),
    ) as { summary: Record<string, number>; inconclusiveChecks: string[] };
    expect(parsed.inconclusiveChecks).toEqual(["robots.txt"]);
  });
});
