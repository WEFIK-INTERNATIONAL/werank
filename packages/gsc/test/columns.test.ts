import { describe, expect, it } from "vitest";
import { readExport } from "../src/columns.js";

const ok = (text: string) => {
  const result = readExport(text);
  if (result.kind !== "ok") throw new Error(`expected ok, got ${result.kind}`);
  return result;
};

describe("readExport column mapping", () => {
  it("reads the plain Search Console header", () => {
    const result = ok("Query,Clicks,Impressions,CTR,Position\nphotographer,2,100,2%,12.4");
    expect(result.rows[0]).toEqual({
      query: "photographer",
      clicks: 2,
      impressions: 100,
      ctr: 0.02,
      position: 12.4,
    });
  });

  it('accepts "Top queries", which the UI export uses', () => {
    expect(ok("Top queries,Impressions\nphotographer,100").rows[0]?.query).toBe("photographer");
  });

  it("ignores case and surrounding spaces in headers", () => {
    expect(ok("  QUERY ,  impressions \nx,5").rows[0]?.impressions).toBe(5);
  });

  it("accepts columns in any order", () => {
    const result = ok("Impressions,Query\n100,photographer");
    expect(result.rows[0]).toMatchObject({ query: "photographer", impressions: 100 });
  });

  it('accepts "Average position" as well as "Position"', () => {
    expect(ok("Query,Impressions,Average position\nx,5,9.1").rows[0]?.position).toBe(9.1);
  });

  it("reads a thousands separator in impressions", () => {
    expect(ok('Query,Impressions\nx,"12,345"').rows[0]?.impressions).toBe(12345);
  });

  it("reads CTR given as a percentage", () => {
    expect(ok("Query,Impressions,CTR\nx,5,3.5%").rows[0]?.ctr).toBeCloseTo(0.035);
  });

  it("reads CTR already given as a fraction", () => {
    expect(ok("Query,Impressions,CTR\nx,5,0.035").rows[0]?.ctr).toBeCloseTo(0.035);
  });

  it("leaves optional measures undefined rather than defaulting them to zero", () => {
    const row = ok("Query,Impressions\nx,5").rows[0];
    expect(row?.clicks).toBeUndefined();
    expect(row?.position).toBeUndefined();
    // Zero clicks and unknown clicks are different facts.
  });
});

describe("readExport says what is missing instead of guessing", () => {
  it("names the query column when it is absent", () => {
    const result = readExport("Clicks,Impressions\n2,100");
    expect(result.kind).toBe("missing-columns");
    if (result.kind === "missing-columns") {
      expect(result.missing).toContain("query");
      expect(result.found).toEqual(["Clicks", "Impressions"]);
    }
  });

  it("names the impressions column when it is absent", () => {
    const result = readExport("Query,Clicks\nx,2");
    expect(result.kind).toBe("missing-columns");
    if (result.kind === "missing-columns") expect(result.missing).toContain("impressions");
  });

  it("passes a CSV failure through rather than reporting it as a column problem", () => {
    expect(readExport("").kind).toBe("empty");
    expect(readExport('Query,Impressions\n"never closed,1').kind).toBe("malformed");
  });

  it("reports a header-only file as having no data rows", () => {
    expect(readExport("Query,Impressions").kind).toBe("no-data-rows");
  });
});

describe("readExport row handling", () => {
  it("skips a row whose query is blank", () => {
    expect(ok("Query,Impressions\n,5\nreal,6").rows).toHaveLength(1);
  });

  it("skips a row whose impressions are not a number", () => {
    const result = ok("Query,Impressions\nbad,n/a\ngood,6");
    expect(result.rows).toHaveLength(1);
    expect(result.skipped).toBe(1);
  });

  it("tolerates a short row rather than throwing", () => {
    const result = ok("Query,Clicks,Impressions\nx,2,100\nshort");
    expect(result.rows).toHaveLength(1);
    expect(result.skipped).toBe(1);
  });

  it("counts how many rows it skipped, so the caller can report it", () => {
    expect(ok("Query,Impressions\n,1\nbad,x\nfine,2").skipped).toBe(2);
  });

  it("trims whitespace around a query", () => {
    expect(ok("Query,Impressions\n  spaced  ,5").rows[0]?.query).toBe("spaced");
  });

  it("does not evaluate a formula, it keeps it as text", () => {
    // A CSV cell beginning with = is a spreadsheet injection vector. We never
    // evaluate; this pins that we also do not silently strip it, because the
    // query genuinely was that string.
    const result = ok('Query,Impressions\n"=SUM(A1:A9)",5');
    expect(result.rows[0]?.query).toBe("=SUM(A1:A9)");
  });
});
