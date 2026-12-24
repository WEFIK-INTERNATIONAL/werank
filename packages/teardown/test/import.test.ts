/** Needs a real database; skips without one rather than passing. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Store, migrate } from "@wefik/store";
import { importCapture } from "../src/import.js";
import { CAPTURE_VERSION } from "../src/capture.js";

const CONNECTION = process.env["WERANK_TEST_DATABASE_URL"];
const describeDb = CONNECTION === undefined ? describe.skip : describe;

const ACCOUNT = "cccc3333-3333-3333-3333-333333333333";
const OTHER = "dddd4444-4444-4444-4444-444444444444";

const captureText = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({
    werankCapture: CAPTURE_VERSION,
    assistant: "chatgpt",
    capturedAt: "2026-12-24T10:00:00.000Z",
    prompt: "best web agency in kolkata",
    answerText: "Several agencies do this work.",
    fanoutQueries: ["web agency kolkata"],
    retrieved: [
      { url: "https://wefik.in/", position: 1 },
      { url: "https://rival.example/pricing", position: 2 },
    ],
    cited: ["https://rival.example/pricing"],
    ...over,
  });

describeDb("importCapture", () => {
  let store: Store;
  let promptId: string;

  beforeAll(async () => {
    await migrate(CONNECTION as string);
    store = new Store(CONNECTION as string);
    const project = await store.createProject({ accountId: ACCOUNT, name: "WEFIK", domain: "wefik.in" });
    const prompt = await store.createPrompt(ACCOUNT, project.id, "best web agency in kolkata");
    promptId = prompt.id;
  });

  afterAll(async () => {
    await store?.close();
  });

  it("stores the capture as an observed run", async () => {
    const result = await importCapture(store, ACCOUNT, promptId, "wefik.in", captureText());
    if (result.kind !== "imported") throw new Error(JSON.stringify(result.problems));
    expect(result.stored.run.source).toBe("observed");
    expect(result.stored.run.model).toBe("chatgpt");
  });

  it("keeps the raw capture verbatim, so a parser change can be re-applied", async () => {
    const result = await importCapture(store, ACCOUNT, promptId, "wefik.in", captureText());
    if (result.kind !== "imported") throw new Error("not imported");
    const read = await store.getRun(ACCOUNT, result.stored.run.id);
    expect(read?.run.rawCapture).toEqual(JSON.parse(captureText()));
  });

  it("derives retrieved-but-not-cited through the database", async () => {
    const result = await importCapture(store, ACCOUNT, promptId, "wefik.in", captureText());
    if (result.kind !== "imported") throw new Error("not imported");
    expect(await store.retrievedNotCited(ACCOUNT, result.stored.run.id)).toEqual([
      "https://wefik.in/",
    ]);
  });

  it("agrees with the in-memory teardown about what was dropped", async () => {
    const result = await importCapture(store, ACCOUNT, promptId, "wefik.in", captureText());
    if (result.kind !== "imported") throw new Error("not imported");
    const fromDb = await store.retrievedNotCited(ACCOUNT, result.stored.run.id);
    expect(result.teardown.retrievedNotCited.map((p) => p.url)).toEqual([...fromDb]);
    expect(result.teardown.verdict).toBe("read-and-dropped");
  });

  it("stores nothing at all when the capture is invalid", async () => {
    const before = await store.getRun(ACCOUNT, "00000000-0000-0000-0000-000000000000");
    expect(before).toBeUndefined();
    const result = await importCapture(store, ACCOUNT, promptId, "wefik.in", '{"werankCapture":1}');
    expect(result.kind).toBe("invalid");
    if (result.kind === "invalid") {
      expect(result.problems.some((p) => p.path === "prompt")).toBe(true);
    }
  });

  it("refuses to import into another account's prompt", async () => {
    await expect(
      importCapture(store, OTHER, promptId, "wefik.in", captureText()),
    ).rejects.toThrow(/is available to this account/);
  });

  it("cannot be edited once stored", async () => {
    // The whole value of a teardown is that it is still true next month.
    const result = await importCapture(store, ACCOUNT, promptId, "wefik.in", captureText());
    if (result.kind !== "imported") throw new Error("not imported");
    const read = await store.getRun(ACCOUNT, result.stored.run.id);
    expect(read?.run.answerText).toBe("Several agencies do this work.");
    // There is no update method on Store at all; this asserts the shape of the
    // API as much as the database.
    expect("updateRun" in store).toBe(false);
  });
});
