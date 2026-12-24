/**
 * Turning an export's columns into rows we can use.
 *
 * Search Console exports differ by where they came from: the UI's "Top queries"
 * download, the API, a file that went through a spreadsheet on the way. The
 * column names and number formats vary. What must never vary is the failure
 * mode -- a column we cannot find is named, not guessed at, because guessing
 * which column holds impressions produces a confident content plan built on the
 * wrong numbers.
 */
import { parseCsv, type CsvOptions } from "./csv.js";
import type { QueryRow } from "./types.js";

/** Header spellings seen in real exports, lower-cased. */
const HEADERS = {
  query: ["query", "queries", "top queries", "search query", "search queries", "keyword"],
  impressions: ["impressions", "impression", "total impressions"],
  clicks: ["clicks", "click", "total clicks"],
  ctr: ["ctr", "click through rate", "click-through rate", "site ctr", "average ctr"],
  position: ["position", "average position", "avg position", "avg. position"],
} as const;

type Field = keyof typeof HEADERS;

export type ExportResult =
  | {
      readonly kind: "ok";
      readonly rows: readonly QueryRow[];
      /** Rows dropped because they had no query or no readable impressions. */
      readonly skipped: number;
    }
  | { readonly kind: "empty" }
  | { readonly kind: "malformed"; readonly reason: string }
  | { readonly kind: "too-many-rows"; readonly limit: number }
  | { readonly kind: "no-data-rows" }
  | {
      readonly kind: "missing-columns";
      readonly missing: readonly Field[];
      readonly found: readonly string[];
    };

/**
 * Read a number as an export writes it.
 *
 * Returns undefined rather than 0 for anything unreadable, because a row whose
 * impressions say "n/a" must be dropped, not counted as a query nobody saw.
 */
const toNumber = (raw: string | undefined): number | undefined => {
  if (raw === undefined) return undefined;
  const cleaned = raw.trim().replace(/[,\s]/g, "");
  if (cleaned === "") return undefined;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : undefined;
};

/**
 * Read a click-through rate.
 *
 * Exports give this either as "3.5%" or as 0.035. A bare number above 1 can
 * only be a percentage, since a rate cannot exceed 100%.
 */
const toRate = (raw: string | undefined): number | undefined => {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (trimmed === "") return undefined;
  const isPercent = trimmed.endsWith("%");
  const value = toNumber(trimmed.replace(/%$/, ""));
  if (value === undefined) return undefined;
  return isPercent || value > 1 ? value / 100 : value;
};

export const readExport = (text: string, options: CsvOptions = {}): ExportResult => {
  const parsed = parseCsv(text, options);
  if (parsed.kind !== "ok") return parsed;

  const [header, ...dataRows] = parsed.rows;
  if (header === undefined) return { kind: "empty" };

  const normalised = header.map((h) => h.trim().toLowerCase());
  const indexOf = (field: Field): number =>
    normalised.findIndex((h) => (HEADERS[field] as readonly string[]).includes(h));

  const columns = {
    query: indexOf("query"),
    impressions: indexOf("impressions"),
    clicks: indexOf("clicks"),
    ctr: indexOf("ctr"),
    position: indexOf("position"),
  };

  // Query and impressions are the two the whole analysis rests on. The rest
  // enrich a brief but nothing depends on them.
  const missing = (["query", "impressions"] as const).filter((field) => columns[field] === -1);
  if (missing.length > 0) {
    return { kind: "missing-columns", missing, found: header.map((h) => h.trim()) };
  }
  if (dataRows.length === 0) return { kind: "no-data-rows" };

  const rows: QueryRow[] = [];
  let skipped = 0;

  for (const row of dataRows) {
    const query = row[columns.query]?.trim() ?? "";
    const impressions = toNumber(row[columns.impressions]);

    if (query === "" || impressions === undefined) {
      skipped += 1;
      continue;
    }

    const clicks = columns.clicks === -1 ? undefined : toNumber(row[columns.clicks]);
    const ctr = columns.ctr === -1 ? undefined : toRate(row[columns.ctr]);
    const position = columns.position === -1 ? undefined : toNumber(row[columns.position]);

    rows.push({
      query,
      impressions,
      ...(clicks === undefined ? {} : { clicks }),
      ...(ctr === undefined ? {} : { ctr }),
      ...(position === undefined ? {} : { position }),
    });
  }

  if (rows.length === 0) return { kind: "no-data-rows" };
  return { kind: "ok", rows, skipped };
};
