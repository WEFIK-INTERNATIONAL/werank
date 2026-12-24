/** Shared vocabulary for readiness checks. */

/**
 * How much a finding matters.
 *
 * `blocker` is reserved for things that stop an AI crawler reading the site at
 * all. Everything in the product rests on that floor, so it is never merged
 * with ordinary advice.
 */
export type Severity = "blocker" | "warning" | "advice" | "pass";

export const SEVERITY_ORDER: readonly Severity[] = ["blocker", "warning", "advice", "pass"];

export interface Finding {
  /** Stable identifier, so a report can be diffed across runs. */
  readonly code: string;
  readonly severity: Severity;
  /** One line, written for a business owner rather than an engineer. */
  readonly title: string;
  /** What was actually observed. Never a guess. */
  readonly detail: string;
  /** What to do about it. Omitted for a pass. */
  readonly remedy?: string;
  /** Where the observation came from, so a reader can check it. */
  readonly evidence?: string;
}

export interface CheckResult {
  readonly check: string;
  readonly findings: readonly Finding[];
  /** Set when the check could not run at all, rather than running and passing. */
  readonly inconclusive?: string;
}

export interface ReadinessReport {
  readonly site: string;
  readonly checkedAt: string;
  readonly results: readonly CheckResult[];
}

/** A page or file retrieved from the network. */
export interface FetchedResource {
  readonly url: string;
  readonly status: number;
  readonly body: string;
  readonly contentType: string | undefined;
  /** URL after redirects, when it differs from the requested one. */
  readonly finalUrl?: string;
}

export interface FetchFailure {
  readonly url: string;
  readonly error: string;
}

export type FetchOutcome = FetchedResource | FetchFailure;

export const isFetchFailure = (o: FetchOutcome): o is FetchFailure =>
  (o as FetchFailure).error !== undefined;

/**
 * Everything that touches the network goes through this, so every check is
 * testable against fixtures without a live site.
 */
export interface Fetcher {
  get(url: string): Promise<FetchOutcome>;
}

export const countBySeverity = (
  results: readonly CheckResult[],
): Readonly<Record<Severity, number>> => {
  const counts: Record<Severity, number> = { blocker: 0, warning: 0, advice: 0, pass: 0 };
  for (const result of results) {
    for (const finding of result.findings) counts[finding.severity] += 1;
  }
  return counts;
};
