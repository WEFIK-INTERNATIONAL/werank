import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { NotAvailableError, Store } from "../src/client.js";
import { migrate } from "../src/migrate.js";

const CONNECTION = process.env["WERANK_TEST_DATABASE_URL"];
const describeDb = CONNECTION === undefined ? describe.skip : describe;

const ACCOUNT_A = "aaaa1111-1111-1111-1111-111111111111";
const ACCOUNT_B = "bbbb2222-2222-2222-2222-222222222222";

describeDb("Store", () => {
  let store: Store;
  let admin: pg.Client;
  let projectId: string;
  let promptId: string;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: CONNECTION });
    await admin.connect();
    await admin.query("do $$ begin if not exists (select 1 from pg_roles where rolname='werank_app') then create role werank_app nologin; end if; end $$;");
    await migrate(CONNECTION as string);
    // Only this suite's accounts: the schema suite shares this database.
    await admin.query(
      `delete from werank.project where account_id in ('${ACCOUNT_A}', '${ACCOUNT_B}')`);

    store = new Store(CONNECTION as string);
    const project = await store.createProject({ accountId: ACCOUNT_A, name: "WEFIK", domain: "wefik.in" });
    projectId = project.id;
    const prompt = await store.createPrompt(ACCOUNT_A, projectId, "best web agency in kolkata");
    promptId = prompt.id;
  });

  afterAll(async () => {
    await store?.close();
    await admin?.end();
  });

  describe("recording a run", () => {
    it("stores the run, its retrieved pages and its citations together", async () => {
      const stored = await store.recordRun(ACCOUNT_A, {
        promptId,
        source: "observed",
        answerText: "WEFIK is one option.",
        rawCapture: { fanout: ["web agency kolkata"] },
        retrieved: [
          { url: "https://wefik.in/", position: 1 },
          { url: "https://rival.example/", position: 2 },
        ],
        cited: ["https://wefik.in/"],
      });

      expect(stored.run.source).toBe("observed");
      expect(stored.retrieved).toHaveLength(2);
      expect(stored.citations).toHaveLength(1);
    });

    it("reads back identically, raw capture included", async () => {
      const stored = await store.recordRun(ACCOUNT_A, {
        promptId,
        source: "observed",
        answerText: "Answer text.",
        rawCapture: { nested: { deep: [1, 2, 3] } },
        retrieved: [{ url: "https://example.com/a", position: 1 }],
        cited: ["https://example.com/a"],
      });
      const read = await store.getRun(ACCOUNT_A, stored.run.id);
      expect(read?.run.rawCapture).toEqual({ nested: { deep: [1, 2, 3] } });
      expect(read?.run.answerText).toBe("Answer text.");
      expect(read?.retrieved.map((p) => p.url)).toEqual(["https://example.com/a"]);
    });

    it("links a citation to the retrieved page it refers to", async () => {
      const stored = await store.recordRun(ACCOUNT_A, {
        promptId,
        source: "observed",
        retrieved: [{ url: "https://linked.example/", position: 1 }],
        cited: ["https://linked.example/"],
      });
      expect(stored.citations[0]?.retrievedPageId).toBe(stored.retrieved[0]?.id);
    });

    it("records a citation with no matching retrieved page, rather than inventing one", async () => {
      // A capture can show a citation without the retrieval behind it. Creating
      // a retrieved_page row to satisfy the link would be fabricating evidence.
      const stored = await store.recordRun(ACCOUNT_A, {
        promptId,
        source: "observed",
        retrieved: [],
        cited: ["https://cited-only.example/"],
      });
      expect(stored.citations).toHaveLength(1);
      expect(stored.citations[0]?.retrievedPageId).toBeNull();
    });

    it("treats a URL listed twice in one capture as one page", async () => {
      const stored = await store.recordRun(ACCOUNT_A, {
        promptId,
        source: "observed",
        retrieved: [
          { url: "https://dup.example/", position: 1 },
          { url: "https://dup.example/", position: 5 },
        ],
        cited: [],
      });
      expect(stored.retrieved).toHaveLength(1);
    });

    it("derives retrieved-but-not-cited", async () => {
      const stored = await store.recordRun(ACCOUNT_A, {
        promptId,
        source: "observed",
        retrieved: [
          { url: "https://kept.example/", position: 1 },
          { url: "https://dropped.example/", position: 2 },
        ],
        cited: ["https://kept.example/"],
      });
      expect(await store.retrievedNotCited(ACCOUNT_A, stored.run.id)).toEqual([
        "https://dropped.example/",
      ]);
    });

    it("leaves nothing behind when part of the import fails", async () => {
      // All or nothing: a run holding half its evidence cannot be told apart
      // from a run where the assistant retrieved half as much.
      const before = await admin.query("select count(*)::int as n from werank.run");
      await expect(
        store.recordRun(ACCOUNT_A, {
          promptId,
          source: "observed",
          retrieved: [{ url: "https://fine.example/", position: 1 }],
          // An empty URL violates the table's check constraint, partway through.
          cited: [""],
        }),
      ).rejects.toThrow();
      const after = await admin.query("select count(*)::int as n from werank.run");
      expect(after.rows[0]?.["n"]).toBe(before.rows[0]?.["n"]);
    });
  });

  describe("the tenancy boundary holds through the client", () => {
    it("refuses a prompt on another account's project", async () => {
      // The policy raises rather than returning no row, so the client
      // translates it; a caller should not parse Postgres error text.
      await expect(store.createPrompt(ACCOUNT_B, projectId, "stolen")).rejects.toThrow(
        NotAvailableError,
      );
      await expect(store.createPrompt(ACCOUNT_B, projectId, "stolen")).rejects.toThrow(
        /No project .* is available to this account/,
      );
    });

    it("refuses a run on another account's prompt", async () => {
      await expect(
        store.recordRun(ACCOUNT_B, { promptId, source: "api", retrieved: [], cited: [] }),
      ).rejects.toThrow(NotAvailableError);
    });

    it("does not return another account's run", async () => {
      const stored = await store.recordRun(ACCOUNT_A, {
        promptId,
        source: "observed",
        retrieved: [],
        cited: [],
      });
      expect(await store.getRun(ACCOUNT_B, stored.run.id)).toBeUndefined();
      expect(await store.getRun(ACCOUNT_A, stored.run.id)).toBeDefined();
    });

    it("gives an account nothing from another account's derived view", async () => {
      const stored = await store.recordRun(ACCOUNT_A, {
        promptId,
        source: "observed",
        retrieved: [{ url: "https://private.example/", position: 1 }],
        cited: [],
      });
      expect(await store.retrievedNotCited(ACCOUNT_B, stored.run.id)).toEqual([]);
      expect(await store.retrievedNotCited(ACCOUNT_A, stored.run.id)).toEqual([
        "https://private.example/",
      ]);
    });

    it("does not leak an identity to the next caller on a pooled connection", async () => {
      // SET LOCAL is scoped to the transaction. If it were a session SET, the
      // next borrower of this connection would inherit the previous account.
      const stored = await store.recordRun(ACCOUNT_A, {
        promptId,
        source: "observed",
        retrieved: [],
        cited: [],
      });
      for (let i = 0; i < 5; i += 1) {
        expect(await store.getRun(ACCOUNT_B, stored.run.id)).toBeUndefined();
      }
    });
  });
});

describeDb("Store does not depend on the connection string for tenancy", () => {
  it("runs as the app role even when handed a superuser connection", async () => {
    // This suite connects as postgres. Without the client dropping its role,
    // every tenancy assertion above passes for the wrong reason: a superuser
    // bypasses row-level security and the policies are simply not consulted.
    const store = new Store(CONNECTION as string);
    const seen = await store.whoAmI();
    expect(seen).toEqual({ role: "werank_app", isSuperuser: false });
    await store.close();
  });

  it("refuses a role name that is not a plain identifier", () => {
    expect(() => new Store(CONNECTION as string, { role: "app; drop schema werank cascade" })).toThrow(
      /Not a usable Postgres role name/,
    );
  });
});
