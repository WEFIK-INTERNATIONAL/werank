import { describe, expect, it, vi } from "vitest";
import { PoliteFetcher, USER_AGENT } from "../src/fetcher.js";
import { isFetchFailure } from "../src/types.js";

const response = (body: string, init: { status?: number; contentType?: string; url?: string } = {}) =>
  ({
    status: init.status ?? 200,
    url: init.url ?? "",
    headers: new Headers(init.contentType === undefined ? {} : { "content-type": init.contentType }),
    text: () => Promise.resolve(body),
  }) as unknown as Response;

const allowAll = "User-agent: *\nAllow: /";

describe("PoliteFetcher politeness", () => {
  it("sends a generic User-Agent carrying no client identity", async () => {
    const transport = vi.fn((_url: string | URL | Request, _init?: RequestInit) =>
      Promise.resolve(response(allowAll, { contentType: "text/plain" })),
    );
    const fetcher = new PoliteFetcher({ transport, minHostDelayMs: 0 });
    await fetcher.get("https://example.com/robots.txt");

    const headers = transport.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers["user-agent"]).toBe(USER_AGENT);
    // The guarantee that matters: nothing identifying is sent.
    const serialised = JSON.stringify(transport.mock.calls);
    expect(serialised).not.toMatch(/@/);
    expect(serialised.toLowerCase()).not.toContain("client");
  });

  it("obeys the target's robots.txt for our own crawler", async () => {
    const transport = vi.fn((url: string | URL | Request) => {
      const href = String(url);
      if (href.endsWith("/robots.txt")) {
        return Promise.resolve(response("User-agent: WeRankBot\nDisallow: /private", { contentType: "text/plain" }));
      }
      return Promise.resolve(response("<html>secret</html>", { contentType: "text/html" }));
    });
    const fetcher = new PoliteFetcher({ transport, minHostDelayMs: 0 });

    const blocked = await fetcher.get("https://example.com/private/page");
    expect(isFetchFailure(blocked)).toBe(true);
    expect(isFetchFailure(blocked) && blocked.error).toContain("robots.txt disallows");

    const allowed = await fetcher.get("https://example.com/public");
    expect(isFetchFailure(allowed)).toBe(false);
  });

  it("always permits robots.txt itself", async () => {
    const transport = vi.fn(() =>
      Promise.resolve(response("User-agent: *\nDisallow: /", { contentType: "text/plain" })),
    );
    const fetcher = new PoliteFetcher({ transport, minHostDelayMs: 0 });
    const outcome = await fetcher.get("https://example.com/robots.txt");
    expect(isFetchFailure(outcome)).toBe(false);
  });

  it("fetches robots.txt once per origin and reuses it", async () => {
    const transport = vi.fn((url: string | URL | Request) =>
      Promise.resolve(
        String(url).endsWith("/robots.txt")
          ? response(allowAll, { contentType: "text/plain" })
          : response("<html></html>", { contentType: "text/html" }),
      ),
    );
    const fetcher = new PoliteFetcher({ transport, minHostDelayMs: 0 });
    await fetcher.get("https://example.com/a");
    await fetcher.get("https://example.com/b");

    const robotsCalls = transport.mock.calls.filter((c) => String(c[0]).endsWith("/robots.txt"));
    expect(robotsCalls).toHaveLength(1);
  });

  it("spaces requests to the same host", async () => {
    const sleep = vi.fn(() => Promise.resolve());
    let clock = 1000;
    const transport = vi.fn(() => Promise.resolve(response(allowAll, { contentType: "text/plain" })));
    const fetcher = new PoliteFetcher({
      transport,
      minHostDelayMs: 1000,
      now: () => clock,
      sleep,
    });

    await fetcher.get("https://example.com/robots.txt");
    await fetcher.get("https://example.com/robots.txt");

    expect(sleep).toHaveBeenCalledWith(1000);
  });

  it("treats a missing robots.txt as permission to fetch", async () => {
    const transport = vi.fn((url: string | URL | Request) =>
      Promise.resolve(
        String(url).endsWith("/robots.txt")
          ? response("", { status: 404 })
          : response("<html>ok</html>", { contentType: "text/html" }),
      ),
    );
    const fetcher = new PoliteFetcher({ transport, minHostDelayMs: 0 });
    expect(isFetchFailure(await fetcher.get("https://example.com/page"))).toBe(false);
  });
});

describe("PoliteFetcher robustness", () => {
  it("rejects a malformed URL without throwing", async () => {
    const fetcher = new PoliteFetcher({ transport: vi.fn(), minHostDelayMs: 0 });
    const outcome = await fetcher.get("not a url");
    expect(isFetchFailure(outcome) && outcome.error).toContain("not a valid URL".replace("not", "Not"));
  });

  it("refuses a non-http protocol", async () => {
    const fetcher = new PoliteFetcher({ transport: vi.fn(), minHostDelayMs: 0 });
    const outcome = await fetcher.get("file:///etc/passwd");
    expect(isFetchFailure(outcome) && outcome.error).toContain("Unsupported protocol");
  });

  it("reports a transport error as a failure rather than throwing", async () => {
    const transport = vi.fn(() => Promise.reject(new Error("ECONNREFUSED")));
    const fetcher = new PoliteFetcher({ transport, minHostDelayMs: 0 });
    const outcome = await fetcher.get("https://example.com/robots.txt");
    expect(isFetchFailure(outcome) && outcome.error).toContain("ECONNREFUSED");
  });

  it("caps an enormous body", async () => {
    const transport = vi.fn(() => Promise.resolve(response("x".repeat(5000), { contentType: "text/plain" })));
    const fetcher = new PoliteFetcher({ transport, minHostDelayMs: 0, maxBodyBytes: 100 });
    const outcome = await fetcher.get("https://example.com/robots.txt");
    expect(isFetchFailure(outcome) ? 0 : outcome.body.length).toBe(100);
  });

  it("records the final URL after a redirect", async () => {
    const transport = vi.fn(() =>
      Promise.resolve(response(allowAll, { contentType: "text/plain", url: "https://example.com/robots.txt?x=1" })),
    );
    const fetcher = new PoliteFetcher({ transport, minHostDelayMs: 0 });
    const outcome = await fetcher.get("https://example.com/robots.txt");
    expect(isFetchFailure(outcome) ? undefined : outcome.finalUrl).toBe("https://example.com/robots.txt?x=1");
  });
});
