/**
 * Grouping gap queries into page-sized topics.
 *
 * This clusters by shared words, not by meaning. Two queries that mean the same
 * thing in different vocabulary end up in separate clusters, and the report
 * says so. That is the honest version: a semantic claim would need a model we
 * do not have here, and a wrong merge is expensive -- it produces a brief for a
 * page that cannot coherently be written.
 */
import { significantTerms } from "./targeting.js";
import type { QueryMatch } from "./types.js";

export interface QueryCluster {
  /** The highest-impression query in the cluster; the page's reason to exist. */
  readonly primary: QueryMatch;
  readonly queries: readonly QueryMatch[];
  readonly totalImpressions: number;
  /** The terms every query in the cluster shares, for a reader to sanity-check. */
  readonly sharedTerms: readonly string[];
}

/**
 * Queries worth writing for.
 *
 * A weakly targeted query stays in: a page that mentions the words somewhere in
 * its body is not a page that answers the query, and treating it as covered is
 * how a gap analysis finds nothing. A query with no impressions goes, because
 * there is no evidence anyone searches it.
 */
export const gapsFrom = (matches: readonly QueryMatch[]): readonly QueryMatch[] =>
  matches
    .filter((m) => m.impressions > 0 && m.targeting !== "strong")
    .toSorted((a, b) => b.impressions - a.impressions);

/**
 * How much two queries must overlap to belong on one page.
 *
 * Set high enough that only near-duplicates group: plural variants, word-order
 * variants, a query and the same query with one extra word. That much is
 * reliable from words alone.
 *
 * Topical grouping is not, and the threshold is not lowered to fake it. At 0.6
 * this merged "shopify developer kolkata" with "react developer kolkata" on the
 * shared words "developer" and "kolkata" -- two different pages, and a brief
 * asking for both would be unwritable. Grouping by topic needs to know that
 * Shopify and React are different things, which words cannot say. See
 * docs/TASKS.md.
 */
const OVERLAP_THRESHOLD = 0.8;

/**
 * The least number of shared terms before two queries can group.
 *
 * One shared word is not a topic. Without this, "school admission form" and
 * "school bus route" merge on the word "school", and the resulting brief asks a
 * writer to cover both on one page.
 */
const MIN_SHARED_TERMS = 2;

/** Containment: shared terms over the smaller set. */
const overlap = (a: ReadonlySet<string>, b: ReadonlySet<string>): number => {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const term of a) if (b.has(term)) shared += 1;
  if (shared < MIN_SHARED_TERMS) return 0;
  return shared / Math.min(a.size, b.size);
};

export const clusterQueries = (matches: readonly QueryMatch[]): readonly QueryCluster[] => {
  // Seeding from the largest query means a cluster is named by the thing most
  // people actually searched for, not by whichever row happened to come first.
  const remaining = [...matches].sort((a, b) => b.impressions - a.impressions);
  const termsFor = new Map(remaining.map((m) => [m.query, new Set(significantTerms(m.query))]));
  const clusters: QueryCluster[] = [];

  while (remaining.length > 0) {
    const primary = remaining.shift();
    if (primary === undefined) break;
    const seedTerms = termsFor.get(primary.query) ?? new Set<string>();

    const members: QueryMatch[] = [primary];
    for (let i = remaining.length - 1; i >= 0; i -= 1) {
      const candidate = remaining[i];
      if (candidate === undefined) continue;
      const candidateTerms = termsFor.get(candidate.query) ?? new Set<string>();
      if (overlap(seedTerms, candidateTerms) >= OVERLAP_THRESHOLD) {
        members.unshift(candidate);
        remaining.splice(i, 1);
      }
    }

    // Terms common to every member, which is what the cluster is really about.
    const shared = [...seedTerms].filter((term) =>
      members.every((m) => (termsFor.get(m.query) ?? new Set()).has(term)),
    );

    clusters.push({
      primary,
      queries: members.toSorted((a, b) => b.impressions - a.impressions),
      totalImpressions: members.reduce((sum, m) => sum + m.impressions, 0),
      sharedTerms: shared,
    });
  }

  return clusters.toSorted((a, b) => b.totalImpressions - a.totalImpressions);
};
