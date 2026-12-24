import { describe, expect, it } from "vitest";
import { MAX_ROWS, parseCsv } from "../src/csv.js";

describe("parseCsv", () => {
  it("splits a plain file into rows and fields", () => {
    expect(parseCsv("a,b\n1,2")).toEqual({ kind: "ok", rows: [["a", "b"], ["1", "2"]] });
  });

  it("keeps a comma that sits inside quotes", () => {
    const result = parseCsv('query,impressions\n"wedding photographer, kolkata",120');
    expect(result).toMatchObject({ rows: [["query", "impressions"], ["wedding photographer, kolkata", "120"]] });
  });

  it("keeps a newline that sits inside quotes", () => {
    const result = parseCsv('a,b\n"line one\nline two",2');
    expect(result).toMatchObject({ rows: [["a", "b"], ["line one\nline two", "2"]] });
  });

  it("reads a doubled quote as one quote character", () => {
    const result = parseCsv('a\n"she said ""hello"""');
    expect(result).toMatchObject({ rows: [["a"], ['she said "hello"']] });
  });

  it("strips a UTF-8 byte order mark, which Search Console exports carry", () => {
    const result = parseCsv("\ufeffquery,impressions\nx,1");
    expect(result).toMatchObject({ rows: [["query", "impressions"], ["x", "1"]] });
  });

  it("handles CRLF line endings", () => {
    expect(parseCsv("a,b\r\n1,2")).toMatchObject({ rows: [["a", "b"], ["1", "2"]] });
  });

  it("ignores a trailing newline rather than inventing an empty row", () => {
    expect(parseCsv("a,b\n1,2\n")).toMatchObject({ rows: [["a", "b"], ["1", "2"]] });
  });

  it("keeps a genuinely empty field", () => {
    expect(parseCsv("a,b,c\n1,,3")).toMatchObject({ rows: [["a", "b", "c"], ["1", "", "3"]] });
  });

  it("refuses a file with no rows rather than returning an empty success", () => {
    expect(parseCsv("")).toMatchObject({ kind: "empty" });
    expect(parseCsv("   \n  ")).toMatchObject({ kind: "empty" });
  });

  it("refuses a quoted field that is never closed, instead of guessing where it ended", () => {
    const result = parseCsv('a,b\n"unterminated,2');
    expect(result.kind).toBe("malformed");
    if (result.kind === "malformed") expect(result.reason).toContain("quote");
  });

  it("caps the row count, because the file is user-supplied", () => {
    const many = ["query,impressions", ...Array.from({ length: MAX_ROWS + 50 }, (_, i) => `q${i},1`)].join("\n");
    const result = parseCsv(many);
    expect(result.kind).toBe("too-many-rows");
  });

  it("accepts a file exactly at the cap", () => {
    const exact = ["query,impressions", ...Array.from({ length: MAX_ROWS - 1 }, (_, i) => `q${i},1`)].join("\n");
    expect(parseCsv(exact).kind).toBe("ok");
  });

  it("accepts a lower cap when one is given", () => {
    expect(parseCsv("a\n1\n2\n3", { maxRows: 2 }).kind).toBe("too-many-rows");
  });

  it("supports a tab-separated export", () => {
    expect(parseCsv("a\tb\n1\t2", { delimiter: "\t" })).toMatchObject({ rows: [["a", "b"], ["1", "2"]] });
  });

  it("detects a tab-separated export without being told", () => {
    expect(parseCsv("query\timpressions\nx\t1")).toMatchObject({
      rows: [["query", "impressions"], ["x", "1"]],
    });
  });
});
