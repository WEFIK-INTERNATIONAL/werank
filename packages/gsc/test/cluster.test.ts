import { describe, expect, it } from "vitest";
import { clusterQueries, gapsFrom } from "../src/cluster.js";
import type { QueryMatch } from "../src/types.js";

const match = (query: string, impressions: number, targeting: QueryMatch["targeting"] = "none"): QueryMatch => ({
  query,
  impressions,
  targeting,
});

describe("gapsFrom", () => {
  it("keeps queries no page targets", () => {
    expect(gapsFrom([match("drone videography", 80)]).map((g) => g.query)).toEqual(["drone videography"]);
  });

  it("keeps a weakly targeted query, because a mention is not a page", () => {
    expect(gapsFrom([match("drone videography", 80, "weak")])).toHaveLength(1);
  });

  it("drops a query a page already targets strongly", () => {
    expect(gapsFrom([match("wedding photography", 900, "strong")])).toEqual([]);
  });

  it("drops a query with no impressions, which is not evidence of demand", () => {
    expect(gapsFrom([match("nobody searches this", 0)])).toEqual([]);
  });

  it("ranks by impressions, largest first", () => {
    const ranked = gapsFrom([match("small", 10), match("big", 500), match("middle", 100)]);
    expect(ranked.map((g) => g.query)).toEqual(["big", "middle", "small"]);
  });
});

describe("clusterQueries", () => {
  it("groups queries that share their significant terms", () => {
    const clusters = clusterQueries([
      match("wedding photographer kolkata", 500),
      match("wedding photographers kolkata", 300),
      match("school admission form", 200),
    ]);
    expect(clusters).toHaveLength(2);
    expect(clusters[0]?.queries.map((q) => q.query)).toHaveLength(2);
  });

  it("seeds each cluster from its highest-impression query", () => {
    const clusters = clusterQueries([
      match("wedding photographer price", 100),
      match("wedding photographer", 900),
    ]);
    expect(clusters[0]?.primary.query).toBe("wedding photographer");
  });

  it("orders clusters by their combined impressions", () => {
    const clusters = clusterQueries([
      match("alpha one", 50),
      match("beta two", 200),
      match("beta twos", 100),
    ]);
    expect(clusters[0]?.totalImpressions).toBe(300);
    expect(clusters[1]?.totalImpressions).toBe(50);
  });

  it("does not merge two topics that happen to share one common word", () => {
    // Both mention "school", but an admission form and a bus route are not one
    // page. Over-merging produces briefs nobody can write.
    const clusters = clusterQueries([
      match("school admission form download", 300),
      match("school bus route timings", 250),
    ]);
    expect(clusters).toHaveLength(2);
  });

  it("leaves a query that resembles nothing else in a cluster of its own", () => {
    const clusters = clusterQueries([match("drone videography", 80), match("album design", 70)]);
    expect(clusters).toHaveLength(2);
    expect(clusters.every((c) => c.queries.length === 1)).toBe(true);
  });

  it("records the terms the cluster is built on, so a reader can judge it", () => {
    const clusters = clusterQueries([
      match("wedding photographer kolkata", 500),
      match("wedding photographer kolkata price", 200),
    ]);
    expect(clusters[0]?.sharedTerms).toContain("wedding");
    expect(clusters[0]?.sharedTerms).toContain("photographer");
  });

  it("returns nothing for no queries", () => {
    expect(clusterQueries([])).toEqual([]);
  });

  it("puts a query of only stopwords in its own cluster rather than merging it with everything", () => {
    const clusters = clusterQueries([match("the and of", 10), match("wedding photographer", 500)]);
    expect(clusters).toHaveLength(2);
  });
});
