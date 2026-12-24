#!/usr/bin/env node
/** `readiness <site> [--json] [--no-render] [--pages N]` */
import { runReadiness } from "./run.js";
import { toJson, toText } from "./report.js";
import { countBySeverity } from "./types.js";

const main = async (): Promise<number> => {
  const args = process.argv.slice(2);
  const site = args.find((a) => !a.startsWith("--"));
  if (site === undefined) {
    process.stderr.write("usage: readiness <site> [--json] [--no-render] [--pages N]\n");
    return 2;
  }

  const pagesIndex = args.indexOf("--pages");
  const pageLimitArg = pagesIndex === -1 ? undefined : Number(args[pagesIndex + 1]);
  if (pageLimitArg !== undefined && (!Number.isInteger(pageLimitArg) || pageLimitArg < 1)) {
    process.stderr.write("--pages needs a whole number of 1 or more\n");
    return 2;
  }

  const report = await runReadiness(site, {
    skipRendering: args.includes("--no-render"),
    ...(pageLimitArg === undefined ? {} : { pageLimit: pageLimitArg }),
  });
  process.stdout.write(args.includes("--json") ? `${toJson(report)}\n` : `${toText(report)}\n`);

  // Non-zero when a blocker was found, so CI can gate on it.
  return countBySeverity(report.results).blocker > 0 ? 1 : 0;
};

main().then(
  (code) => process.exit(code),
  (cause: unknown) => {
    process.stderr.write(`readiness failed: ${cause instanceof Error ? cause.message : String(cause)}\n`);
    process.exit(2);
  },
);
