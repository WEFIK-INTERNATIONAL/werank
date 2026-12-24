/**
 * Turning a cluster into something a writer can start from.
 *
 * The test of a brief is whether someone can open it and write the page without
 * coming back with questions. That means it has to say what the page is for,
 * which searches it must answer, what already exists, and how close the site
 * already is -- and it has to be honest about the parts the analysis cannot
 * know.
 */
import type { QueryCluster } from "./cluster.js";

/**
 * A filename-safe slug.
 *
 * Queries come from a user-supplied file and are used to name output files, so
 * this is a path-traversal boundary: separators and dot segments must not
 * survive. It returns a usable name for every input rather than throwing,
 * because one odd query should not stop a plan being written.
 */
export const safeSlug = (text: string): string => {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
  return slug === "" ? "untitled" : slug;
};

/**
 * Stop a value being read as a formula.
 *
 * Briefs are markdown, but they get pasted into spreadsheets and docs. A query
 * beginning with =, +, - or @ is a spreadsheet injection vector, so it is
 * prefixed rather than altered: the query really was that string, and silently
 * rewriting it would misreport what people searched.
 */
const neutralise = (value: string): string =>
  /^[=+\-@]/.test(value) ? `'${value}` : value;

const asPercent = (rate: number): string => `${(rate * 100).toFixed(1)}%`;

export const briefFor = (cluster: QueryCluster): string => {
  const { primary, queries, totalImpressions, sharedTerms } = cluster;
  const existing = queries.find((q) => q.page !== undefined);

  // Only the best position matters: it says how close the site already is.
  const positions = queries.map((q) => q.position).filter((p): p is number => p !== undefined);
  const bestPosition = positions.length > 0 ? Math.min(...positions) : undefined;
  const totalClicks = queries.reduce((sum, q) => sum + (q.clicks ?? 0), 0);

  const lines: string[] = [
    `## ${neutralise(primary.query)}`,
    "",
    `**Searches behind this page:** ${totalImpressions.toLocaleString("en-IN")} impressions across ${queries.length} ${queries.length === 1 ? "query" : "queries"}.`,
  ];

  if (bestPosition !== undefined) {
    lines.push(
      `**Best current position:** ${bestPosition.toFixed(1)}. ${
        bestPosition <= 20
          ? "The site already appears for this; it is being seen and not clicked."
          : "The site barely appears for this."
      }`,
    );
  }
  if (totalClicks > 0) {
    lines.push(`**Clicks today:** ${totalClicks}.`);
  }

  lines.push("");

  if (existing?.page !== undefined) {
    lines.push(
      `**Extend, do not duplicate.** ${existing.page} mentions these words but does not target them — nothing in its title or headings says the page is about this. Decide whether that page becomes this page, or whether this is a new page it links to. A second page covering the same ground competes with the first.`,
    );
  } else {
    lines.push(
      "**No page on the site targets this.** Nothing in any sampled page's title or headings addresses these searches.",
    );
  }

  lines.push(
    "",
    "### The searches this page must answer",
    "",
    "| Query | Impressions | Position |",
    "|---|---|---|",
    ...queries.map(
      (q) =>
        `| ${neutralise(q.query)} | ${q.impressions.toLocaleString("en-IN")} | ${
          q.position === undefined ? "—" : q.position.toFixed(1)
        } |`,
    ),
    "",
    "### Before writing",
    "",
    `- The page's title and main heading should contain ${sharedTerms.length > 0 ? sharedTerms.map((t) => `\`${t}\``).join(", ") : "the primary query's terms"}. That is what the matcher looked for and did not find, and it is what an assistant reads first.`,
    "- Answer the longest query in the table directly, in its own section. Long queries are specific questions, and a direct answer is what gets quoted.",
    `- Write for someone who searched "${neutralise(primary.query)}" and did not find what they needed. ${
      bestPosition !== undefined && bestPosition <= 20
        ? "They have seen this site in the results and chosen something else."
        : ""
    }`.trimEnd(),
    "",
    "### What this analysis does not know",
    "",
    "- Queries were grouped by **shared words**, not by meaning. A query asking the same thing in different vocabulary sits in another cluster. Read the table and merge by hand where that has happened.",
    "- Impressions are historical. They say what was searched, not what will be.",
    "- A page can target a query and still not be cited. Targeting is the floor, not the goal.",
    "",
  );

  return lines.join("\n");
};

export interface RenderContext {
  /** Pages in the sitemap not read, because of a cap or a fetch failure. */
  readonly pagesUnread: number;
}

export const renderBriefs = (
  unordered: readonly QueryCluster[],
  context: RenderContext = { pagesUnread: 0 },
): string => {
  // Sorted here rather than trusting the caller. clusterQueries already returns
  // them ordered, but a report that silently depends on that puts the smallest
  // topic first the day someone filters the list.
  const clusters = unordered.toSorted((a, b) => b.totalImpressions - a.totalImpressions);

  if (clusters.length === 0) {
    return [
      "# Content gaps",
      "",
      "No content gaps found. Every query in the export with impressions is targeted by a page",
      "whose title or headings address it.",
      "",
      "Worth checking before taking that as good news: the export may cover a short period, and",
      "only the pages sampled from the sitemap were compared.",
      "",
    ].join("\n");
  }

  const total = clusters.reduce((sum, c) => sum + c.totalImpressions, 0);
  const warning =
    context.pagesUnread > 0
      ? [
          "",
          `> **${context.pagesUnread} pages of this site were not read.** A page that was not read`,
          "> cannot be matched, so anything it already covers appears below as a gap. Before writing",
          "> any of these, search the site for the topic. Re-run without a page cap to remove this",
          "> caveat.",
        ]
      : [];

  return [
    "# Content gaps",
    "",
    `${clusters.length} ${clusters.length === 1 ? "query group" : "query groups"} with demand and no page targeting them, ` +
      `${total.toLocaleString("en-IN")} impressions in total. Largest first.`,
    "",
    "Groups are **near-duplicate queries only** — plural and word-order variants. Queries about",
    "the same topic in different words are listed separately, because grouping them needs to know",
    "what the words mean. Read the list as a whole and merge by hand.",
    ...warning,
    "",
    ...clusters.map(briefFor),
  ].join("\n");
};
