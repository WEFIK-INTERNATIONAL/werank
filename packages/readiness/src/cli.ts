#!/usr/bin/env node
/** `readiness <site> [--json] [--no-render]` */
import { runReadiness } from "./run.js";
import { toJson, toText } from "./report.js";
import { countBySeverity } from "./types.js";

const main = async (): Promise<number> => {
  const args = process.argv.slice(2);
  const site = args.find((a) => !a.startsWith("--"));
  if (site === undefined) {
    process.stderr.write("usage: readiness <site> [--json] [--no-render]\n");
    return 2;
  }

  const report = await runReadiness(site, { skipRendering: args.includes("--no-render") });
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
