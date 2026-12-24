/** The teardown, written for a person. */
import type { Teardown } from "./teardown.js";

const VERDICT_LINE: Readonly<Record<Teardown["verdict"], string>> = {
  cited: "Your site was cited in the answer.",
  "read-and-dropped":
    "Your site was retrieved and then not cited. The assistant read it and chose something else.",
  absent: "Your site was not retrieved at all for this prompt.",
};

const VERDICT_MEANING: Readonly<Record<Teardown["verdict"], string>> = {
  cited: "Keep whatever that page is doing. Check it still reads as the best answer to the prompt.",
  "read-and-dropped":
    "This is a content problem, not a crawling one. The page was reachable and readable and still lost, " +
    "so the question is what the cited pages answered that it did not.",
  absent:
    "This is a discovery problem before it is a content one. Run the readiness check on the site, and " +
    "look at whether any page targets this prompt at all.",
};

const list = (pages: readonly { url: string; position?: number }[]): readonly string[] =>
  pages.map((page) => `  ${page.position === undefined ? "  " : String(page.position).padStart(2)}  ${page.url}`);

export const renderTeardown = (teardown: Teardown): string => {
  const lines: string[] = [
    "WeRank — answer teardown",
    "",
    `Prompt:    ${teardown.prompt}`,
    `Assistant: ${teardown.assistant}`,
    `Captured:  ${teardown.capturedAt ?? "not stated in the capture"}`,
    "Method:    observed — a manual capture from a real session, not a model's estimate.",
    "",
    VERDICT_LINE[teardown.verdict],
    "",
    VERDICT_MEANING[teardown.verdict],
    "",
  ];

  if (teardown.fanoutQueries.length > 0) {
    lines.push(
      "── what it searched for ────────────────────────────────────",
      ...teardown.fanoutQueries.map((query) => `  ${query}`),
      "",
      "These are the queries the assistant ran, which are rarely the prompt. A page that targets the",
      "prompt but not these is a page the assistant never had a reason to find.",
      "",
    );
  }

  if (teardown.ownRetrievedNotCited.length > 0) {
    lines.push(
      "── your pages that were read and dropped ───────────────────",
      ...list(teardown.ownRetrievedNotCited),
      "",
    );
  }

  if (teardown.ownCited.length > 0) {
    lines.push("── your pages that were cited ──────────────────────────────", ...list(teardown.ownCited), "");
  }

  if (teardown.competitorsCited.length > 0) {
    lines.push(
      "── what was cited instead ──────────────────────────────────",
      ...list(teardown.competitorsCited),
      "",
      `Domains cited: ${teardown.competitorDomains.join(", ")}.`,
      "",
    );
  }

  lines.push(
    "── everything retrieved and not cited ──────────────────────",
    ...(teardown.retrievedNotCited.length === 0
      ? ["  Every retrieved page was cited."]
      : list(teardown.retrievedNotCited)),
    "",
  );

  if (teardown.citedNotRetrieved.length > 0) {
    lines.push(
      "── cited without appearing in the retrieval set ────────────",
      ...list(teardown.citedNotRetrieved),
      "",
      "The capture shows these cited but does not show them being retrieved. That usually means the",
      "capture missed part of the exchange rather than that the assistant invented them, but it is",
      "worth checking before quoting it.",
      "",
    );
  }

  lines.push(
    "── what this does not tell you ─────────────────────────────",
    "  One prompt, one session, one moment. Assistants vary between accounts and between runs, so a",
    "  single capture is evidence of what happened once, not of what happens generally.",
    "",
  );

  return lines.join("\n");
};

export const renderProblems = (problems: readonly { path: string; problem: string }[]): string =>
  [
    "This capture was not imported. Nothing was stored.",
    "",
    ...problems.map((p) => (p.path === "" ? `  ${p.problem}` : `  ${p.path} — ${p.problem}`)),
    "",
    "The format is documented in docs/CAPTURE-FORMAT.md. Fix these and run it again; a capture is",
    "imported whole or not at all, so there is nothing half-written to clean up.",
    "",
  ].join("\n");
