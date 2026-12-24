import { describe, expect, it } from "vitest";
import { tearDown, sameSite } from "../src/teardown.js";
import type { Capture } from "../src/capture.js";

const capture = (over: Partial<Capture> = {}): Capture => ({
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
  raw: {},
  ...over,
});

describe("sameSite", () => {
  it("matches the same host", () => {
    expect(sameSite("https://wefik.in/about", "wefik.in")).toBe(true);
  });

  it("matches a subdomain of the site", () => {
    expect(sameSite("https://wekids.wefik.in/", "wefik.in")).toBe(true);
  });

  it("ignores a leading www on either side", () => {
    expect(sameSite("https://www.wefik.in/", "wefik.in")).toBe(true);
    expect(sameSite("https://wefik.in/", "www.wefik.in")).toBe(true);
  });

  it("does not match a domain that merely ends with the same text", () => {
    // notwefik.in must not count as wefik.in.
    expect(sameSite("https://notwefik.in/", "wefik.in")).toBe(false);
  });

  it("does not match a different domain", () => {
    expect(sameSite("https://rival.example/", "wefik.in")).toBe(false);
  });

  it("is false for something that is not a URL", () => {
    expect(sameSite("nonsense", "wefik.in")).toBe(false);
  });
});

describe("tearDown", () => {
  it("finds pages retrieved and then not cited", () => {
    const result = tearDown(capture(), "wefik.in");
    expect(result.retrievedNotCited.map((p) => p.url)).toEqual(["https://wefik.in/"]);
  });

  it("names the headline finding when our own page was read and dropped", () => {
    // This is the thing a rank tracker cannot tell you, so it is the first
    // thing the teardown should say.
    const result = tearDown(capture(), "wefik.in");
    expect(result.ownRetrievedNotCited.map((p) => p.url)).toEqual(["https://wefik.in/"]);
    expect(result.verdict).toBe("read-and-dropped");
  });

  it("says we were cited when we were", () => {
    const result = tearDown(
      capture({ cited: ["https://wefik.in/", "https://rival.example/pricing"] }),
      "wefik.in",
    );
    expect(result.verdict).toBe("cited");
    expect(result.ownCited.map((p) => p.url)).toEqual(["https://wefik.in/"]);
  });

  it("says we were not retrieved at all when no page of ours appears", () => {
    const result = tearDown(
      capture({ retrieved: [{ url: "https://rival.example/pricing", position: 1 }] }),
      "wefik.in",
    );
    expect(result.verdict).toBe("absent");
    expect(result.ownRetrieved).toEqual([]);
  });

  it("lists the competitors that were cited", () => {
    const result = tearDown(capture(), "wefik.in");
    expect(result.competitorsCited.map((p) => p.url)).toEqual(["https://rival.example/pricing"]);
  });

  it("counts a competitor's domain once even across several pages", () => {
    const result = tearDown(
      capture({
        retrieved: [
          { url: "https://rival.example/a", position: 1 },
          { url: "https://rival.example/b", position: 2 },
        ],
        cited: ["https://rival.example/a", "https://rival.example/b"],
      }),
      "wefik.in",
    );
    expect(result.competitorDomains).toEqual(["rival.example"]);
  });

  it("keeps a citation that was never retrieved, and marks it as such", () => {
    const result = tearDown(
      capture({ cited: ["https://surprise.example/"] }),
      "wefik.in",
    );
    expect(result.citedNotRetrieved.map((p) => p.url)).toEqual(["https://surprise.example/"]);
  });

  it("preserves retrieval order by position", () => {
    const result = tearDown(
      capture({
        retrieved: [
          { url: "https://c.example/", position: 3 },
          { url: "https://a.example/", position: 1 },
          { url: "https://b.example/", position: 2 },
        ],
        cited: [],
      }),
      "wefik.in",
    );
    expect(result.retrievedNotCited.map((p) => p.url)).toEqual([
      "https://a.example/",
      "https://b.example/",
      "https://c.example/",
    ]);
  });

  it("puts pages with no position after those that have one", () => {
    const result = tearDown(
      capture({
        retrieved: [{ url: "https://no-pos.example/" }, { url: "https://pos.example/", position: 1 }],
        cited: [],
      }),
      "wefik.in",
    );
    expect(result.retrievedNotCited.map((p) => p.url)).toEqual([
      "https://pos.example/",
      "https://no-pos.example/",
    ]);
  });
});
