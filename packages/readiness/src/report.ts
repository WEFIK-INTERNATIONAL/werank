/** Rendering a report for a person, and for a machine. */
import type { ReadinessReport, Severity } from "./types.js";
import { countBySeverity, SEVERITY_ORDER } from "./types.js";

const LABEL: Readonly<Record<Severity, string>> = {
  blocker: "BLOCKER",
  warning: "WARNING",
  advice: "ADVICE ",
  pass: "OK     ",
};

/**
 * A plain-text report.
 *
 * Written for a business owner: blockers first, each with what was seen and
 * what to do. No scores — a single number invites arguing with the number
 * instead of fixing the thing.
 */
export const toText = (report: ReadinessReport): string => {
  const counts = countBySeverity(report.results);
  const lines: string[] = [
    `WeRank — crawler readiness`,
    `Site:    ${report.site}`,
    `Checked: ${report.checkedAt}`,
    "",
    `${counts.blocker} blocker(s), ${counts.warning} warning(s), ${counts.advice} advisory item(s), ${counts.pass} passing.`,
    "",
  ];

  if (counts.blocker === 0) {
    lines.push("No blockers: AI crawlers can reach and read this site.", "");
  } else {
    lines.push("Blockers stop AI crawlers reading the site. Fix these before anything else.", "");
  }

  for (const result of report.results) {
    lines.push(`── ${result.check} ${"─".repeat(Math.max(0, 60 - result.check.length))}`);
    if (result.inconclusive !== undefined) {
      lines.push(`   INCONCLUSIVE  ${result.inconclusive}`);
      lines.push("");
      continue;
    }
    if (result.findings.length === 0) {
      lines.push("   Nothing to report.", "");
      continue;
    }
    const ordered = [...result.findings].sort(
      (a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity),
    );
    for (const finding of ordered) {
      lines.push(`   ${LABEL[finding.severity]}  ${finding.title}`);
      lines.push(`             ${finding.detail}`);
      if (finding.evidence !== undefined) lines.push(`             seen: ${finding.evidence}`);
      if (finding.remedy !== undefined) lines.push(`             fix:  ${finding.remedy}`);
      lines.push("");
    }
  }

  return lines.join("\n");
};

export const toJson = (report: ReadinessReport): string =>
  JSON.stringify({ ...report, summary: countBySeverity(report.results) }, null, 2);
