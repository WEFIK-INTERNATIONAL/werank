/** `migrate` — apply pending migrations to the database in DATABASE_URL. */
import { migrate } from "./migrate.js";

const connectionString = process.env["DATABASE_URL"] ?? process.env["WERANK_TEST_DATABASE_URL"];

if (connectionString === undefined) {
  process.stderr.write("Set DATABASE_URL to the database to migrate.\n");
  process.exitCode = 2;
} else {
  const result = await migrate(connectionString);
  for (const file of result.skipped) process.stdout.write(`already applied  ${file}\n`);
  for (const file of result.applied) process.stdout.write(`applied          ${file}\n`);
  if (result.applied.length === 0) process.stdout.write("Nothing to apply.\n");
}
