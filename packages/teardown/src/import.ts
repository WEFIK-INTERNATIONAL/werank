/**
 * Validating a capture and storing it as an observed run.
 *
 * Validation happens before anything is written. The store's recordRun is one
 * transaction, so between them a capture is either entirely imported or entirely
 * absent -- which is what S3 asks for and what makes a stored run worth trusting
 * later.
 */
import { Store, type StoredRun } from "@wefik/store";
import { readCapture, type CaptureProblem } from "./capture.js";
import { tearDown, type Teardown } from "./teardown.js";

export type ImportResult =
  | { readonly kind: "imported"; readonly stored: StoredRun; readonly teardown: Teardown }
  | { readonly kind: "invalid"; readonly problems: readonly CaptureProblem[] };

export const importCapture = async (
  store: Store,
  accountId: string,
  promptId: string,
  domain: string,
  captureText: string,
): Promise<ImportResult> => {
  const parsed = readCapture(captureText);
  if (parsed.kind !== "ok") return { kind: "invalid", problems: parsed.problems };

  const { capture } = parsed;
  const stored = await store.recordRun(accountId, {
    promptId,
    // ADR-0004: a manual capture is an observation, and is labelled as one.
    source: "observed",
    model: capture.assistant,
    answerText: capture.answerText ?? null,
    rawCapture: capture.raw,
    retrieved: capture.retrieved.map((entry) => ({
      url: entry.url,
      position: entry.position ?? null,
    })),
    cited: capture.cited,
  });

  return { kind: "imported", stored, teardown: tearDown(capture, domain) };
};
