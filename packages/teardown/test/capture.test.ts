import { describe, expect, it } from "vitest";
import { readCapture, CAPTURE_VERSION } from "../src/capture.js";

const valid = {
  werankCapture: CAPTURE_VERSION,
  assistant: "chatgpt",
  capturedAt: "2026-12-24T10:00:00.000Z",
  prompt: "best web agency in kolkata",
  answerText: "WEFIK is one option.",
  fanoutQueries: ["web agency kolkata", "top web designers kolkata"],
  retrieved: [
    { url: "https://wefik.in/", position: 1 },
    { url: "https://rival.example/", position: 2 },
  ],
  cited: ["https://wefik.in/"],
};

const ok = (input: unknown) => {
  const result = readCapture(JSON.stringify(input));
  if (result.kind !== "ok") throw new Error(`expected ok, got ${result.kind}: ${JSON.stringify(result)}`);
  return result.capture;
};

const problems = (input: unknown): readonly string[] => {
  const result = readCapture(typeof input === "string" ? input : JSON.stringify(input));
  if (result.kind !== "invalid") throw new Error(`expected invalid, got ${result.kind}`);
  return result.problems.map((p) => `${p.path}: ${p.problem}`);
};

describe("a well-formed capture", () => {
  it("is read whole", () => {
    const capture = ok(valid);
    expect(capture.prompt).toBe("best web agency in kolkata");
    expect(capture.retrieved).toHaveLength(2);
    expect(capture.cited).toEqual(["https://wefik.in/"]);
    expect(capture.fanoutQueries).toHaveLength(2);
  });

  it("keeps the untouched original, so a later parser change can be re-applied", () => {
    expect(ok(valid).raw).toEqual(valid);
  });

  it("accepts a capture with no fan-out queries, which some assistants do not expose", () => {
    const { fanoutQueries: _omitted, ...withoutFanout } = valid;
    expect(ok(withoutFanout).fanoutQueries).toEqual([]);
  });

  it("accepts a cited URL that was never in the retrieved list", () => {
    // A capture can show one without the other. Inventing the missing
    // retrieval to make them agree would be fabricating evidence.
    const capture = ok({ ...valid, cited: ["https://not-retrieved.example/"] });
    expect(capture.cited).toEqual(["https://not-retrieved.example/"]);
  });

  it("accepts a retrieved page with no position", () => {
    expect(ok({ ...valid, retrieved: [{ url: "https://wefik.in/" }] })[
      "retrieved"
    ][0]?.position).toBeUndefined();
  });

  it("removes a duplicate retrieved URL, counting it once", () => {
    const capture = ok({
      ...valid,
      retrieved: [{ url: "https://a.example/", position: 1 }, { url: "https://a.example/", position: 4 }],
    });
    expect(capture.retrieved).toHaveLength(1);
  });
});

describe("a capture that cannot be read is refused, naming what was wrong", () => {
  it("refuses text that is not JSON at all", () => {
    const result = readCapture("not json {");
    expect(result.kind).toBe("invalid");
    if (result.kind === "invalid") expect(result.problems[0]?.problem).toMatch(/not valid JSON/);
  });

  it("refuses a JSON array, naming the shape it wanted", () => {
    expect(problems([1, 2, 3]).join()).toMatch(/object/);
  });

  it("refuses a capture with no version marker", () => {
    const { werankCapture: _omitted, ...noVersion } = valid;
    expect(problems(noVersion).join()).toMatch(/werankCapture/);
  });

  it("refuses a version it does not understand, rather than guessing", () => {
    expect(problems({ ...valid, werankCapture: 99 }).join()).toMatch(/version 99/);
  });

  it("names a missing prompt", () => {
    const { prompt: _omitted, ...noPrompt } = valid;
    expect(problems(noPrompt)).toContain("prompt: required, and must be a non-empty string");
  });

  it("names an empty prompt as well as an absent one", () => {
    expect(problems({ ...valid, prompt: "   " })).toContain(
      "prompt: required, and must be a non-empty string",
    );
  });

  it("names the exact retrieved entry that is wrong", () => {
    const broken = { ...valid, retrieved: [{ url: "https://ok.example/" }, { url: "not-a-url" }] };
    expect(problems(broken).join()).toMatch(/retrieved\[1\]\.url/);
  });

  it("rejects a relative URL, which cannot identify a page", () => {
    expect(problems({ ...valid, retrieved: [{ url: "/about" }] }).join()).toMatch(/absolute http/);
  });

  it("rejects a non-http scheme", () => {
    expect(problems({ ...valid, cited: ["javascript:alert(1)"] }).join()).toMatch(/absolute http/);
  });

  it("rejects a position that is not a positive whole number", () => {
    expect(problems({ ...valid, retrieved: [{ url: "https://a.example/", position: 0 }] }).join()).toMatch(
      /position/,
    );
    expect(problems({ ...valid, retrieved: [{ url: "https://a.example/", position: 1.5 }] }).join()).toMatch(
      /position/,
    );
  });

  it("reports every problem at once, not just the first", () => {
    const broken = { werankCapture: CAPTURE_VERSION, prompt: "", retrieved: [{ url: "bad" }], cited: ["also-bad"] };
    const found = problems(broken);
    expect(found.length).toBeGreaterThanOrEqual(3);
    // One round trip should tell a consultant everything to fix.
  });

  it("refuses a capture with neither retrieved pages nor citations", () => {
    // There is nothing to tear down, and storing it would add a run that says
    // an assistant retrieved nothing -- which is a claim, not an absence.
    expect(problems({ ...valid, retrieved: [], cited: [] }).join()).toMatch(/retrieved|cited/);
  });

  it("caps the size of a capture, since it is user-supplied", () => {
    const huge = { ...valid, retrieved: Array.from({ length: 6000 }, (_, i) => ({ url: `https://e.example/${i}` })) };
    expect(problems(huge).join()).toMatch(/too many/);
  });
});
