/**
 * `teardown <capture.json> [--domain example.com] [--import]`
 *
 * Without --import it validates and prints the teardown, touching no database.
 * That is the common case: a consultant checking a capture before committing it.
 */
import { readFile } from "node:fs/promises";
import { Store } from "@wefik/store";
import { readCapture } from "./capture.js";
import { importCapture } from "./import.js";
import { renderProblems, renderTeardown } from "./report.js";
import { tearDown } from "./teardown.js";

const flagValue = (args: readonly string[], flag: string): string | undefined => {
  const index = args.indexOf(flag);
  return index === -1 ? undefined : args[index + 1];
};

export const main = async (args: readonly string[]): Promise<number> => {
  const positional = args.filter((arg, index) => !arg.startsWith("--") && !args[index - 1]?.startsWith("--"));
  const capturePath = positional[0];

  if (capturePath === undefined) {
    process.stderr.write("usage: teardown <capture.json> [--domain example.com] [--import]\n");
    return 2;
  }

  const captureText = await readFile(capturePath, "utf8");
  const domain = flagValue(args, "--domain") ?? "";

  if (!args.includes("--import")) {
    const parsed = readCapture(captureText);
    if (parsed.kind !== "ok") {
      process.stderr.write(renderProblems(parsed.problems));
      return 1;
    }
    process.stdout.write(renderTeardown(tearDown(parsed.capture, domain)));
    return 0;
  }

  const connectionString = process.env["DATABASE_URL"];
  const accountId = flagValue(args, "--account");
  const promptId = flagValue(args, "--prompt");

  if (connectionString === undefined || accountId === undefined || promptId === undefined) {
    process.stderr.write(
      "--import needs DATABASE_URL in the environment, and --account and --prompt.\n",
    );
    return 2;
  }

  const store = new Store(connectionString);
  try {
    const result = await importCapture(store, accountId, promptId, domain, captureText);
    if (result.kind === "invalid") {
      process.stderr.write(renderProblems(result.problems));
      return 1;
    }
    process.stdout.write(renderTeardown(result.teardown));
    process.stdout.write(`\nStored as run ${result.stored.run.id}, labelled observed.\n`);
    return 0;
  } finally {
    await store.close();
  }
};

const exitCode = await main(process.argv.slice(2));
process.exitCode = exitCode;
