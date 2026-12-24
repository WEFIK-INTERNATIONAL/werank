/**
 * The only supported way to read and write this schema.
 *
 * Callers do not write their own SQL against werank.* -- not as a style rule,
 * but because the append-only guarantee and the tenancy boundary are easy to
 * step around by accident. One client means one place where a transaction is
 * opened, one place where the acting account is set, and one place to audit.
 *
 * Every operation runs inside a transaction that first declares who is acting.
 * Row-level security reads that declaration, so an operation that forgets it
 * sees nothing rather than everything.
 */
import pg from "pg";
import type { Citation, Project, Prompt, RetrievedPage, Run, RunSource } from "./types.js";

export interface NewProject {
  readonly accountId: string;
  readonly name: string;
  readonly domain: string;
}

export interface NewRun {
  readonly promptId: string;
  readonly source: RunSource;
  readonly model?: string | null;
  readonly costCents?: number | null;
  readonly answerText?: string | null;
  readonly rawCapture?: unknown;
  /** Pages the assistant retrieved, in the order the capture gave them. */
  readonly retrieved: readonly { readonly url: string; readonly position?: number | null }[];
  /** URLs the answer actually cited. */
  readonly cited: readonly string[];
}

export interface StoredRun {
  readonly run: Run;
  readonly retrieved: readonly RetrievedPage[];
  readonly citations: readonly Citation[];
}

const toProject = (row: Record<string, unknown>): Project => ({
  id: row["id"] as string,
  accountId: row["account_id"] as string,
  name: row["name"] as string,
  domain: row["domain"] as string,
  createdAt: (row["created_at"] as Date).toISOString(),
});

const toPrompt = (row: Record<string, unknown>): Prompt => ({
  id: row["id"] as string,
  projectId: row["project_id"] as string,
  text: row["text"] as string,
  createdAt: (row["created_at"] as Date).toISOString(),
});

const toRun = (row: Record<string, unknown>): Run => ({
  id: row["id"] as string,
  promptId: row["prompt_id"] as string,
  source: row["source"] as RunSource,
  model: (row["model"] as string | null) ?? null,
  costCents: (row["cost_cents"] as number | null) ?? null,
  answerText: (row["answer_text"] as string | null) ?? null,
  rawCapture: row["raw_capture"] ?? null,
  createdAt: (row["created_at"] as Date).toISOString(),
});

const toRetrieved = (row: Record<string, unknown>): RetrievedPage => ({
  id: row["id"] as string,
  runId: row["run_id"] as string,
  url: row["url"] as string,
  position: (row["position"] as number | null) ?? null,
  createdAt: (row["created_at"] as Date).toISOString(),
});

const toCitation = (row: Record<string, unknown>): Citation => ({
  id: row["id"] as string,
  runId: row["run_id"] as string,
  url: row["url"] as string,
  retrievedPageId: (row["retrieved_page_id"] as string | null) ?? null,
  createdAt: (row["created_at"] as Date).toISOString(),
});

/**
 * The account was not allowed to write that row.
 *
 * Deliberately worded as "not available" rather than "denied" or "not found".
 * Both of those answer a question the caller has no right to ask: whether the
 * row exists at all. This wording is the same whichever is true.
 */
export class NotAvailableError extends Error {
  constructor(what: string, id: string, options?: { cause?: unknown }) {
    super(`No ${what} ${id} is available to this account.`, options);
    this.name = "NotAvailableError";
  }
}

/** Postgres raises 42501 when a row violates a row-level security policy. */
const RLS_VIOLATION = "42501";

const isRlsViolation = (error: unknown): boolean =>
  typeof error === "object" && error !== null && (error as { code?: string }).code === RLS_VIOLATION;

/** Postgres cannot parameterise an identifier, so the role name is checked. */
const SAFE_ROLE = /^[a-z_][a-z0-9_]{0,62}$/;

export interface StoreOptions {
  /**
   * The role every transaction drops to. Default "werank_app".
   *
   * The client sets this itself rather than trusting the connection to already
   * use it. A superuser bypasses row-level security entirely, so a connection
   * string pointing at one would silently turn every tenancy policy off -- the
   * queries succeed, the data comes back, and nothing says the boundary is gone.
   * Dropping the role inside the transaction means tenancy does not depend on
   * whoever wrote the connection string.
   */
  readonly role?: string;
}

export class Store {
  readonly #pool: pg.Pool;
  readonly #role: string;

  constructor(connectionString: string, options: StoreOptions = {}) {
    this.#pool = new pg.Pool({ connectionString });
    this.#role = options.role ?? "werank_app";
    if (!SAFE_ROLE.test(this.#role)) {
      throw new Error(`Not a usable Postgres role name: ${this.#role}`);
    }
  }

  async close(): Promise<void> {
    await this.#pool.end();
  }

  /**
   * Run work as one account, in one transaction.
   *
   * SET LOCAL, so the identity is scoped to this transaction and cannot leak to
   * the next caller that borrows the same pooled connection. SET LOCAL only
   * takes effect inside a transaction, which is why the BEGIN comes first --
   * outside one it is silently ignored and the work runs with no identity.
   */
  async #asAccount<T>(accountId: string, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.#pool.connect();
    try {
      await client.query("begin");
      // Checked against SAFE_ROLE in the constructor; Postgres will not take an
      // identifier as a parameter.
      await client.query(`set local role ${this.#role}`);
      await client.query("select set_config('werank.account_id', $1, true)", [accountId]);
      const result = await work(client);
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }

  /** Which role and privilege level the client actually operates with. */
  async whoAmI(): Promise<{ readonly role: string; readonly isSuperuser: boolean }> {
    return this.#asAccount("00000000-0000-0000-0000-000000000000", async (client) => {
      const result = await client.query(
        `select current_user as role,
                coalesce((select rolsuper from pg_roles where rolname = current_user), false) as super`,
      );
      const row = result.rows[0] as Record<string, unknown>;
      return { role: row["role"] as string, isSuperuser: row["super"] as boolean };
    });
  }

  async createProject(project: NewProject): Promise<Project> {
    return this.#asAccount(project.accountId, async (client) => {
      const result = await client.query(
        `insert into werank.project (account_id, name, domain) values ($1, $2, $3) returning *`,
        [project.accountId, project.name, project.domain],
      );
      const row = result.rows[0];
      if (row === undefined) throw new Error("Project insert returned no row.");
      return toProject(row as Record<string, unknown>);
    });
  }

  async createPrompt(accountId: string, projectId: string, text: string): Promise<Prompt> {
    return this.#asAccount(accountId, async (client) => {
      let result: pg.QueryResult;
      try {
        result = await client.query(
          `insert into werank.prompt (project_id, text) values ($1, $2) returning *`,
          [projectId, text],
        );
      } catch (error) {
        // The policy's WITH CHECK raises rather than returning no row. Callers
        // should not have to read Postgres error strings to tell a tenancy
        // refusal from a broken query.
        if (isRlsViolation(error)) throw new NotAvailableError("project", projectId, { cause: error });
        throw error;
      }
      const row = result.rows[0];
      if (row === undefined) throw new NotAvailableError("project", projectId);
      return toPrompt(row as Record<string, unknown>);
    });
  }

  /**
   * Store a run with its evidence, all of it or none of it.
   *
   * One transaction covers the run, every retrieved page and every citation. A
   * capture that fails halfway must leave nothing behind: a run recorded with
   * half its retrieved pages is indistinguishable from a run where the assistant
   * retrieved half as much, and no later reader could tell the difference.
   */
  async recordRun(accountId: string, run: NewRun): Promise<StoredRun> {
    return this.#asAccount(accountId, async (client) => {
      let runResult: pg.QueryResult;
      try {
        runResult = await client.query(
          `insert into werank.run (prompt_id, source, model, cost_cents, answer_text, raw_capture)
           values ($1, $2, $3, $4, $5, $6) returning *`,
          [
            run.promptId,
            run.source,
            run.model ?? null,
            run.costCents ?? null,
            run.answerText ?? null,
            run.rawCapture === undefined ? null : JSON.stringify(run.rawCapture),
          ],
        );
      } catch (error) {
        if (isRlsViolation(error)) throw new NotAvailableError("prompt", run.promptId, { cause: error });
        throw error;
      }
      const runRow = runResult.rows[0];
      if (runRow === undefined) throw new NotAvailableError("prompt", run.promptId);
      const stored = toRun(runRow as Record<string, unknown>);

      const retrieved: RetrievedPage[] = [];
      for (const page of run.retrieved) {
        const result = await client.query(
          `insert into werank.retrieved_page (run_id, url, position) values ($1, $2, $3)
           on conflict (run_id, url) do nothing returning *`,
          [stored.id, page.url, page.position ?? null],
        );
        const row = result.rows[0];
        // A capture listing the same URL twice is one page, not two. The
        // conflict is expected and not an error.
        if (row !== undefined) retrieved.push(toRetrieved(row as Record<string, unknown>));
      }

      const byUrl = new Map(retrieved.map((page) => [page.url, page.id]));
      const citations: Citation[] = [];
      for (const url of new Set(run.cited)) {
        const result = await client.query(
          `insert into werank.citation (run_id, url, retrieved_page_id) values ($1, $2, $3)
           on conflict (run_id, url) do nothing returning *`,
          [stored.id, url, byUrl.get(url) ?? null],
        );
        const row = result.rows[0];
        if (row !== undefined) citations.push(toCitation(row as Record<string, unknown>));
      }

      return { run: stored, retrieved, citations };
    });
  }

  async getRun(accountId: string, runId: string): Promise<StoredRun | undefined> {
    return this.#asAccount(accountId, async (client) => {
      const runResult = await client.query(`select * from werank.run where id = $1`, [runId]);
      const runRow = runResult.rows[0];
      if (runRow === undefined) return undefined;

      const pages = await client.query(
        `select * from werank.retrieved_page where run_id = $1 order by position nulls last, url`,
        [runId],
      );
      const cites = await client.query(
        `select * from werank.citation where run_id = $1 order by url`,
        [runId],
      );

      return {
        run: toRun(runRow as Record<string, unknown>),
        retrieved: pages.rows.map((r) => toRetrieved(r as Record<string, unknown>)),
        citations: cites.rows.map((r) => toCitation(r as Record<string, unknown>)),
      };
    });
  }

  /** Pages a run retrieved and then did not cite. */
  async retrievedNotCited(accountId: string, runId: string): Promise<readonly string[]> {
    return this.#asAccount(accountId, async (client) => {
      const result = await client.query(
        `select url from werank.retrieved_not_cited where run_id = $1 order by position nulls last, url`,
        [runId],
      );
      return result.rows.map((row) => (row as Record<string, unknown>)["url"] as string);
    });
  }
}
