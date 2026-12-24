/**
 * Applying migrations, in order, once each.
 *
 * Deliberately small: a migration is plain SQL in `migrations/`, applied in
 * filename order and recorded so it is not applied twice. Each file runs in its
 * own transaction, so a failure leaves the database at the last complete
 * migration rather than halfway through one.
 */
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");

const LEDGER = `
  create table if not exists werank_migration (
    filename    text primary key,
    applied_at  timestamptz not null default now()
  );
`;

export interface MigrateResult {
  readonly applied: readonly string[];
  readonly skipped: readonly string[];
}

export const migrate = async (connectionString: string): Promise<MigrateResult> => {
  const client = new pg.Client({ connectionString });
  await client.connect();
  const applied: string[] = [];
  const skipped: string[] = [];

  try {
    await client.query(LEDGER);
    const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();

    for (const filename of files) {
      const done = await client.query("select 1 from werank_migration where filename = $1", [filename]);
      if ((done.rowCount ?? 0) > 0) {
        skipped.push(filename);
        continue;
      }

      const sql = await readFile(join(MIGRATIONS_DIR, filename), "utf8");
      // One transaction per file: a half-applied migration is worse than none.
      await client.query("begin");
      try {
        await client.query(sql);
        await client.query("insert into werank_migration (filename) values ($1)", [filename]);
        await client.query("commit");
        applied.push(filename);
      } catch (error) {
        await client.query("rollback");
        throw new Error(`Migration ${filename} failed and was rolled back: ${String(error)}`);
      }
    }
  } finally {
    await client.end();
  }

  return { applied, skipped };
};

export const migrationFiles = async (): Promise<readonly string[]> =>
  (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();
