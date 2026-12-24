/**
 * These assert properties of a real Postgres, so they need one.
 *
 * Without WERANK_TEST_DATABASE_URL they skip rather than pass. A tenancy suite
 * that silently passes when it ran nothing is worse than no suite: it reports
 * safety it never checked.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { migrate } from "../src/migrate.js";

const CONNECTION = process.env["WERANK_TEST_DATABASE_URL"];
const describeDb = CONNECTION === undefined ? describe.skip : describe;

const ACCOUNT_A = "11111111-1111-1111-1111-111111111111";
const ACCOUNT_B = "22222222-2222-2222-2222-222222222222";

describeDb("schema", () => {
  let client: pg.Client;

  /**
   * Run a statement as the app role, acting as one account.
   *
   * Plain SET, not SET LOCAL: outside an explicit transaction SET LOCAL does
   * nothing, which silently leaves the statement running as the superuser --
   * bypassing both the privilege checks and row-level security this suite
   * exists to test.
   */
  const as = async (account: string, sql: string, params: unknown[] = []): Promise<pg.QueryResult> => {
    await client.query("reset role");
    await client.query(`set request.jwt.claims = '${JSON.stringify({ sub: account })}'`);
    await client.query("set role werank_app");
    return client.query(sql, params);
  };

  /** Run a statement as the owning role, for fixture setup only. */
  const asOwner = async (sql: string): Promise<pg.QueryResult> => {
    await client.query("reset role");
    return client.query(sql);
  };

  it("really is running as the app role, not as a superuser", async () => {
    // If this fails, every assertion below is meaningless.
    const result = await as(ACCOUNT_A, "select current_user as role, (select rolsuper from pg_roles where rolname = current_user) as is_super");
    expect(result.rows[0]).toEqual({ role: "werank_app", is_super: false });
  });

  const refused = async (account: string, sql: string): Promise<string> => {
    try {
      await as(account, sql);
      return "NOT REFUSED";
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };

  const refusedWithParams = async (
    account: string,
    sql: string,
    params: unknown[],
  ): Promise<string> => {
    try {
      await as(account, sql, params);
      return "NOT REFUSED";
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };

  beforeAll(async () => {
    client = new pg.Client({ connectionString: CONNECTION });
    await client.connect();
    await client.query("do $$ begin if not exists (select 1 from pg_roles where rolname='werank_app') then create role werank_app nologin; end if; end $$;");
    await migrate(CONNECTION as string);

    // Clear only this suite's accounts, so the suite can be run twice and does
    // not fight another test file sharing the database. Deleting the project
    // cascades, which the append-only trigger permits; a direct delete of a run
    // would not be, and that is the behaviour under test.
    await asOwner(`delete from werank.project where account_id in ('${ACCOUNT_A}', '${ACCOUNT_B}')`);

    await as(ACCOUNT_A, `insert into werank.project (id, account_id, name, domain)
      values ('aaaaaaaa-0000-0000-0000-00000000000a', $1, 'WEFIK', 'wefik.in')`, [ACCOUNT_A]);
    await as(ACCOUNT_A, `insert into werank.prompt (id, project_id, text)
      values ('bbbbbbbb-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-00000000000a', 'best web agency kolkata')`);
    await as(ACCOUNT_A, `insert into werank.run (id, prompt_id, source, cost_cents, answer_text, raw_capture)
      values ('cccccccc-0000-0000-0000-00000000000a', 'bbbbbbbb-0000-0000-0000-00000000000a',
              'observed', 250, 'WEFIK is one option.', '{"fanout":["web agency kolkata"]}')`);
    await as(ACCOUNT_A, `insert into werank.retrieved_page (run_id, url, position) values
      ('cccccccc-0000-0000-0000-00000000000a', 'https://wefik.in/', 1),
      ('cccccccc-0000-0000-0000-00000000000a', 'https://rival.example/', 2)`);
    await as(ACCOUNT_A, `insert into werank.citation (run_id, url)
      values ('cccccccc-0000-0000-0000-00000000000a', 'https://wefik.in/')`);
  });

  afterAll(async () => {
    await client?.end();
  });

  describe("a run is stored and read back identically", () => {
    it("keeps every column as it was written, jsonb included", async () => {
      const result = await as(ACCOUNT_A, `select source, model, cost_cents, answer_text, raw_capture
        from werank.run where id = 'cccccccc-0000-0000-0000-00000000000a'`);
      expect(result.rows[0]).toEqual({
        source: "observed",
        model: null,
        cost_cents: 250,
        answer_text: "WEFIK is one option.",
        raw_capture: { fanout: ["web agency kolkata"] },
      });
    });

    it("derives retrieved-but-not-cited", async () => {
      const result = await as(ACCOUNT_A, "select url from werank.retrieved_not_cited");
      expect(result.rows).toEqual([{ url: "https://rival.example/" }]);
    });
  });

  describe("a run cannot be mutated", () => {
    it("refuses to update the answer", async () => {
      expect(await refused(ACCOUNT_A, "update werank.run set answer_text = 'tampered'")).toMatch(/permission denied/);
    });

    it("refuses to relabel an observed run as API-sourced", async () => {
      // The whole point of ADR-0004 is that this label cannot drift.
      expect(await refused(ACCOUNT_A, "update werank.run set source = 'api'")).toMatch(/permission denied/);
    });

    it("refuses to delete a single run", async () => {
      expect(await refused(ACCOUNT_A, "delete from werank.run")).toMatch(/permission denied/);
    });

    it("refuses to edit a retrieved page or a citation", async () => {
      expect(await refused(ACCOUNT_A, "update werank.retrieved_page set url = 'x'")).toMatch(/permission denied/);
      expect(await refused(ACCOUNT_A, "delete from werank.citation")).toMatch(/permission denied/);
    });

    it("leaves the data untouched after every refused attempt", async () => {
      const result = await as(ACCOUNT_A, "select source, answer_text from werank.run");
      expect(result.rows[0]).toEqual({ source: "observed", answer_text: "WEFIK is one option." });
    });

    it("requires a source, rather than defaulting one", async () => {
      const message = await refused(
        ACCOUNT_A,
        `insert into werank.run (prompt_id) values ('bbbbbbbb-0000-0000-0000-00000000000a')`,
      );
      expect(message).toMatch(/source/);
    });
  });

  describe("one account cannot reach another's data", () => {
    it("shows no projects, runs or pages to the other account", async () => {
      for (const table of ["project", "prompt", "run", "retrieved_page", "citation"]) {
        const result = await as(ACCOUNT_B, `select count(*)::int as n from werank.${table}`);
        expect(result.rows[0]).toEqual({ n: 0 });
      }
    });

    it("shows nothing through the derived view either", async () => {
      // A view runs as its owner unless security_invoker is set, which would
      // read straight past row-level security.
      const result = await as(ACCOUNT_B, "select count(*)::int as n from werank.retrieved_not_cited");
      expect(result.rows[0]).toEqual({ n: 0 });
    });

    it("refuses an insert into another account's project", async () => {
      expect(
        await refused(ACCOUNT_B, `insert into werank.prompt (project_id, text)
          values ('aaaaaaaa-0000-0000-0000-00000000000a', 'stolen')`),
      ).toMatch(/row-level security/);
    });

    it("refuses a run attached to another account's prompt", async () => {
      expect(
        await refused(ACCOUNT_B, `insert into werank.run (prompt_id, source)
          values ('bbbbbbbb-0000-0000-0000-00000000000a', 'api')`),
      ).toMatch(/row-level security/);
    });

    it("gives no identity, and therefore no access, without a subject", async () => {
      await client.query("reset role");
      await client.query(`set request.jwt.claims = '{}'`);
      await client.query("set role werank_app");
      const identity = await client.query("select werank.current_account() as id");
      expect(identity.rows[0]).toEqual({ id: null });
      const rows = await client.query("select count(*)::int as n from werank.project");
      expect(rows.rows[0]).toEqual({ n: 0 });
    });
  });

  describe("the schema itself stays safe as it grows", () => {
    it("has row-level security enabled and forced on every table", async () => {
      // A later migration that adds a table and forgets this is a tenancy hole
      // with nothing else to catch it. FORCE matters too: without it the owning
      // role reads every account's rows.
      const result = await asOwner(`
        select c.relname, c.relrowsecurity as enabled, c.relforcerowsecurity as forced
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'werank' and c.relkind = 'r'
        order by c.relname`);
      expect(result.rows.length).toBeGreaterThan(0);
      for (const row of result.rows) {
        expect({ table: row["relname"], enabled: row["enabled"], forced: row["forced"] }).toEqual({
          table: row["relname"],
          enabled: true,
          forced: true,
        });
      }
    });

    it("grants no update or delete on the append-only tables", async () => {
      const result = await asOwner(`
        select table_name, privilege_type
        from information_schema.table_privileges
        where table_schema = 'werank'
          and grantee = 'werank_app'
          and table_name in ('run', 'retrieved_page', 'citation')
          and privilege_type in ('UPDATE', 'DELETE')`);
      expect(result.rows).toEqual([]);
    });

    it("refuses a citation that points at another account's retrieved page", async () => {
      // Found by review: foreign keys are not subject to row-level security, so
      // a plain reference to retrieved_page(id) resolved across tenants. The key
      // is composite on (run_id, id) so the page must belong to the same run.
      await as(ACCOUNT_B, `insert into werank.project (id, account_id, name, domain)
        values ('dddddddd-0000-0000-0000-00000000000b', $1, 'B', 'b.example')`, [ACCOUNT_B]);
      await as(ACCOUNT_B, `insert into werank.prompt (id, project_id, text)
        values ('eeeeeeee-0000-0000-0000-00000000000b', 'dddddddd-0000-0000-0000-00000000000b', 'q')`);
      await as(ACCOUNT_B, `insert into werank.run (id, prompt_id, source)
        values ('ffffffff-0000-0000-0000-00000000000b', 'eeeeeeee-0000-0000-0000-00000000000b', 'observed')`);

      const pageOfA = await asOwner(
        `select id from werank.retrieved_page where url = 'https://rival.example/'`);
      const stolen = pageOfA.rows[0]?.["id"] as string;

      const message = await refusedWithParams(
        ACCOUNT_B,
        `insert into werank.citation (run_id, url, retrieved_page_id)
         values ('ffffffff-0000-0000-0000-00000000000b', 'https://x.example/', $1)`,
        [stolen],
      );
      expect(message).toMatch(/violates foreign key constraint/);
    });
  });

  describe("an account can still withdraw its own data", () => {
    it("deletes a project and everything under it", async () => {
      await as(ACCOUNT_A, "begin");
      await as(ACCOUNT_A, "delete from werank.project where id = 'aaaaaaaa-0000-0000-0000-00000000000a'");
      const remaining = await as(ACCOUNT_A, "select count(*)::int as n from werank.run");
      expect(remaining.rows[0]).toEqual({ n: 0 });
      // Rolled back so the other tests keep their fixture, whatever order they run in.
      await asOwner("rollback");
    });
  });
});
