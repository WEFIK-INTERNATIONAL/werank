/**
 * Reading a Search Console export.
 *
 * This file is supplied by whoever is using WeRank, so it is untrusted input.
 * Two consequences run through this module: the row count is capped, and a file
 * that cannot be read is reported as such rather than partially recovered. A
 * half-parsed export silently dropping its last thousand rows would produce a
 * content plan with invisible holes in it.
 */

/** The most rows accepted from one file. */
export const MAX_ROWS = 50_000;

export type CsvResult =
  | { readonly kind: "ok"; readonly rows: readonly (readonly string[])[] }
  | { readonly kind: "empty" }
  | { readonly kind: "malformed"; readonly reason: string }
  | { readonly kind: "too-many-rows"; readonly limit: number };

export interface CsvOptions {
  readonly delimiter?: string;
  readonly maxRows?: number;
}

/**
 * Guess the delimiter from the first line.
 *
 * Search Console serves comma-separated files, but people paste exports through
 * spreadsheets that hand back tabs or semicolons. Counting candidates on the
 * header line is enough, and being wrong is visible immediately: the column
 * mapping then fails with a clear message rather than quietly reading one
 * giant column.
 */
const detectDelimiter = (text: string): string => {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const candidates = [",", "\t", ";"];
  let best = ",";
  let bestCount = 0;
  for (const candidate of candidates) {
    const count = firstLine.split(candidate).length - 1;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
};

/**
 * Parse CSV to rows of fields.
 *
 * Written out rather than taken from a library because the behaviour that
 * matters here is the refusal: an unterminated quote must be an error, and most
 * parsers treat it as end-of-file and hand back what they managed to read.
 */
export const parseCsv = (input: string, options: CsvOptions = {}): CsvResult => {
  // Excel and Search Console both emit a BOM. Left in place it becomes part of
  // the first column's name and every header lookup misses.
  const text = input.replace(/^\ufeff/, "");
  if (text.trim() === "") return { kind: "empty" };

  const delimiter = options.delimiter ?? detectDelimiter(text);
  const maxRows = options.maxRows ?? MAX_ROWS;

  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;

  const endField = (): void => {
    row.push(field);
    field = "";
  };
  const endRow = (): void => {
    endField();
    rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];

    if (inQuotes) {
      if (char === '"') {
        // A doubled quote is an escaped quote; a single one closes the field.
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"' && field === "") {
      inQuotes = true;
    } else if (char === delimiter) {
      endField();
    } else if (char === "\n") {
      endRow();
      if (rows.length > maxRows) return { kind: "too-many-rows", limit: maxRows };
    } else if (char !== "\r") {
      field += char;
    }
  }

  if (inQuotes) {
    return { kind: "malformed", reason: "A quoted field was never closed by a matching quote." };
  }

  // A file ending in a newline has already had its last row pushed; anything
  // left in the buffer is a final row with no trailing newline.
  if (field !== "" || row.length > 0) endRow();

  if (rows.length > maxRows) return { kind: "too-many-rows", limit: maxRows };
  if (rows.length === 0) return { kind: "empty" };
  return { kind: "ok", rows };
};
