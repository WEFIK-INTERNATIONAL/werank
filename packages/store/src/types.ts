/** The shapes the schema stores. Kept in step with migrations/ by hand. */

/**
 * How a run's data was obtained.
 *
 * ADR-0004: this is never absent and never inferred. An observed run and a
 * modelled estimate must not be presentable as the same thing.
 */
export type RunSource = "observed" | "api" | "modelled";

export type ActionKind = "get_listed" | "build_page" | "fix_page";

export interface Project {
  readonly id: string;
  readonly accountId: string;
  readonly name: string;
  readonly domain: string;
  readonly createdAt: string;
}

export interface Prompt {
  readonly id: string;
  readonly projectId: string;
  readonly text: string;
  readonly createdAt: string;
}

export interface Run {
  readonly id: string;
  readonly promptId: string;
  readonly source: RunSource;
  /** Null for an observed run where the model is genuinely not knowable. */
  readonly model: string | null;
  readonly costCents: number | null;
  readonly answerText: string | null;
  readonly rawCapture: unknown;
  readonly createdAt: string;
}

export interface RetrievedPage {
  readonly id: string;
  readonly runId: string;
  readonly url: string;
  readonly position: number | null;
  readonly createdAt: string;
}

export interface Citation {
  readonly id: string;
  readonly runId: string;
  readonly url: string;
  readonly retrievedPageId: string | null;
  readonly createdAt: string;
}
