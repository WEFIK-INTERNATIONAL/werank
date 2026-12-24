/** `gap <export.csv> <site> [--json] [--pages N]` */
import { readFile } from "node:fs/promises";
import { renderBriefs } from "./brief.js";
import { findGaps } from "./run.js";

const describeProblem = (problem: { kind: string } & Record<string, unknown>): string => {
  switch (problem.kind) {
    case "empty":
      return "The export is empty.";
    case "malformed":
      return `The export could not be read: ${String(problem["reason"])}`;
    case "too-many-rows":
      return `The export has more than ${String(problem["limit"])} rows. Split it and run again.`;
    case "no-data-rows":
      return "The export has a header but no readable data rows.";
    case "missing-columns":
      return [
        `The export is missing: ${(problem["missing"] as string[]).join(", ")}.`,
        `Columns found: ${(problem["found"] as string[]).join(", ")}.`,
        "Export the Queries tab from Search Console performance, with impressions included.",
      ].join("\n");
    default:
      return `The export could not be read (${problem.kind}).`;
  }
};

export const main = async (args: readonly string[]): Promise<number> => {
  const positional = args.filter((a) => !a.startsWith("--"));
  const [csvPath, site] = positional;

  if (csvPath === undefined || site === undefined) {
    process.stderr.write("usage: gap <export.csv> <site> [--json] [--pages N]\n");
    return 2;
  }

  const pagesIndex = args.indexOf("--pages");
  const pageLimit = pagesIndex === -1 ? undefined : Number(args[pagesIndex + 1]);
  if (pageLimit !== undefined && (!Number.isInteger(pageLimit) || pageLimit < 1)) {
    process.stderr.write("--pages needs a whole number of 1 or more\n");
    return 2;
  }

  const csvText = await readFile(csvPath, "utf8");
  const result = await findGaps(csvText, site, {
    ...(pageLimit === undefined ? {} : { pageLimit }),
  });

  if (result.kind === "export-problem") {
    process.stderr.write(`${describeProblem(result.problem)}\n`);
    return 1;
  }
  if (result.kind === "no-pages") {
    process.stderr.write(`${result.reason}\n`);
    return 1;
  }

  const { report } = result;

  if (args.includes("--json")) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return 0;
  }

  const header = [
    `Site:      ${report.site}`,
    `Export:    ${report.queryCount.toLocaleString("en-IN")} queries${report.skippedRows > 0 ? `, ${report.skippedRows} rows skipped as unreadable` : ""}`,
    `Pages read: ${report.pagesRead.length}${report.pagesUnreadable.length > 0 ? `, ${report.pagesUnreadable.length} unreadable` : ""}${report.pagesSkippedByCap > 0 ? `, ${report.pagesSkippedByCap} not read because of --pages` : ""}`,
    `Checked:   ${report.checkedAt}`,
    "",
  ].join("\n");

  const unread = report.pagesSkippedByCap + report.pagesUnreadable.length;
  process.stdout.write(`${header}\n${renderBriefs(report.clusters, { pagesUnread: unread })}`);
  return 0;
};

const exitCode = await main(process.argv.slice(2));
process.exitCode = exitCode;
