/** Shared shapes for the gap finder. */

/** One row of a Search Console performance export. */
export interface QueryRow {
  readonly query: string;
  readonly impressions: number;
  /** Absent means the export did not carry the column, which is not zero. */
  readonly clicks?: number;
  /** A fraction, not a percentage: 0.035, never 3.5. */
  readonly ctr?: number;
  readonly position?: number;
}

/** What a page on the site looks like to the matcher. */
export interface PageText {
  readonly url: string;
  /** Terms from the URL path. A slug is a deliberate statement of a page's topic. */
  readonly pathWords: ReadonlySet<string>;
  readonly title: string;
  readonly headings: readonly string[];
  readonly bodyWords: ReadonlySet<string>;
}

/** How strongly a page targets a query. */
export type Targeting = "strong" | "weak" | "none";

export interface QueryMatch {
  readonly query: string;
  readonly impressions: number;
  readonly targeting: Targeting;
  /** The best-matching page, when there is one. */
  readonly page?: string;
  /** Carried from the export so a brief can say how close the site already is. */
  readonly position?: number;
  readonly clicks?: number;
}
