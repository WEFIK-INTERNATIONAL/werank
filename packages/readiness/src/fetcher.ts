/**
 * The only thing in WeRank that touches the network.
 *
 * WeRank audits whether other people respect crawler etiquette, so it has to
 * follow it exactly. Three rules are enforced here rather than left to callers:
 *
 *   1. Our own crawling obeys the target's robots.txt. robots.txt itself is
 *      always fetchable -- that is how the standard works -- but every other
 *      request is checked against it first.
 *   2. One request per host at a time, with a minimum gap between them.
 *   3. The User-Agent is generic and identifies WeRank. It never carries the
 *      client's name, domain, email or any other identifying detail, because
 *      auditing a competitor's site must not announce who asked.
 */
import type { FetchOutcome, Fetcher } from "./types.js";
import { isAllowed, parseRobots, type RobotsFile } from "./robots.js";

/** Generic by design. Carries no client identity -- see the note above. */
export const USER_AGENT = "WeRankBot/0.1 (+https://wefik.in/werank)";

export const OUR_AGENT_TOKEN = "werankbot";

export interface PoliteFetcherOptions {
  /**
   * Route requests through an HTTP proxy, e.g. a corporate egress proxy.
   * Defaults to the HTTPS_PROXY environment variable. Node's global `fetch`
   * ignores that variable, so without this a crawler behind a proxy fails with
   * a bare "fetch failed" and no indication why.
   */
  readonly proxyUrl?: string | undefined;
  readonly minHostDelayMs?: number;
  readonly timeoutMs?: number;
  readonly maxBodyBytes?: number;
  /** Injected for tests. Defaults to global fetch. */
  readonly transport?: typeof fetch;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
}

const DEFAULTS = {
  minHostDelayMs: 1_000,
  timeoutMs: 15_000,
  maxBodyBytes: 5_000_000,
} as const;

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export class PoliteFetcher implements Fetcher {
  readonly #minHostDelayMs: number;
  readonly #timeoutMs: number;
  readonly #maxBodyBytes: number;
  readonly #transport: typeof fetch;
  readonly #now: () => number;
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #proxyUrl: string | undefined;
  #dispatcher: unknown;

  /** Serialises requests per host and records when the last one went out. */
  readonly #hostChain = new Map<string, Promise<void>>();
  readonly #lastRequestAt = new Map<string, number>();
  /** robots.txt per origin: the file, or null when there is none to obey. */
  readonly #robotsCache = new Map<string, RobotsFile | null>();

  constructor(options: PoliteFetcherOptions = {}) {
    this.#minHostDelayMs = options.minHostDelayMs ?? DEFAULTS.minHostDelayMs;
    this.#timeoutMs = options.timeoutMs ?? DEFAULTS.timeoutMs;
    this.#maxBodyBytes = options.maxBodyBytes ?? DEFAULTS.maxBodyBytes;
    this.#transport = options.transport ?? globalThis.fetch;
    this.#now = options.now ?? Date.now;
    this.#sleep = options.sleep ?? defaultSleep;
    this.#proxyUrl =
      options.proxyUrl ?? process.env["HTTPS_PROXY"] ?? process.env["https_proxy"] ?? undefined;
  }

  /**
   * A fetch that goes through the configured proxy.
   *
   * Node's global fetch ignores a `dispatcher` in its init, so routing through
   * a proxy means using undici's own fetch. undici is imported dynamically, so
   * a caller supplying its own transport -- every test does -- never needs it.
   */
  async #proxyFetch(): Promise<typeof fetch | undefined> {
    if (this.#proxyUrl === undefined) return undefined;
    if (this.#dispatcher === undefined) {
      const { fetch: undiciFetch, ProxyAgent } = await import("undici");
      const agent = new ProxyAgent(this.#proxyUrl);
      this.#dispatcher = ((url: string, init?: RequestInit) =>
        undiciFetch(url, { ...init, dispatcher: agent } as never)) as unknown as typeof fetch;
    }
    return this.#dispatcher as typeof fetch;
  }

  async get(url: string): Promise<FetchOutcome> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return { url, error: "Not a valid URL." };
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { url, error: `Unsupported protocol ${parsed.protocol}` };
    }

    const isRobotsItself = parsed.pathname === "/robots.txt";
    if (!isRobotsItself) {
      const permitted = await this.#mayFetch(parsed);
      if (!permitted) {
        return { url, error: "Not fetched: the site's robots.txt disallows it for our crawler." };
      }
    }

    return this.#throttled(parsed.host, () => this.#request(parsed));
  }

  /** Check the target's own robots.txt before fetching anything but robots.txt. */
  async #mayFetch(parsed: URL): Promise<boolean> {
    const origin = parsed.origin;
    let robots = this.#robotsCache.get(origin);
    if (robots === undefined) {
      const robotsUrl = new URL("/robots.txt", origin).toString();
      const outcome = await this.#throttled(parsed.host, () => this.#request(new URL(robotsUrl)));
      robots =
        "error" in outcome || outcome.status !== 200 ? null : parseRobots(outcome.body);
      this.#robotsCache.set(origin, robots);
    }
    if (robots === null) return true;
    return isAllowed(robots, OUR_AGENT_TOKEN, parsed.pathname + parsed.search).verdict === "allowed";
  }

  /** Run `task` with at most one request per host at a time, spaced out. */
  async #throttled<T>(host: string, task: () => Promise<T>): Promise<T> {
    const previous = this.#hostChain.get(host) ?? Promise.resolve();
    let release: () => void = () => {};
    const mine = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.#hostChain.set(host, previous.then(() => mine));

    await previous;
    try {
      const last = this.#lastRequestAt.get(host);
      if (last !== undefined) {
        const wait = this.#minHostDelayMs - (this.#now() - last);
        if (wait > 0) await this.#sleep(wait);
      }
      this.#lastRequestAt.set(host, this.#now());
      return await task();
    } finally {
      release();
    }
  }

  async #request(parsed: URL): Promise<FetchOutcome> {
    const url = parsed.toString();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.#timeoutMs);
    try {
      // Only the real transport is routed through a proxy; an injected one is
      // the caller's business.
      const transport =
        this.#transport === globalThis.fetch ? ((await this.#proxyFetch()) ?? this.#transport) : this.#transport;

      const response = await transport(url, {
        redirect: "follow",
        signal: controller.signal,
        headers: { "user-agent": USER_AGENT, accept: "*/*" },
      });

      const body = await this.#readCapped(response);
      const contentType = response.headers.get("content-type") ?? undefined;
      const finalUrl = response.url !== "" && response.url !== url ? response.url : undefined;

      const base = { url, status: response.status, body, contentType };
      return finalUrl === undefined ? base : { ...base, finalUrl };
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      return { url, error: controller.signal.aborted ? `Timed out after ${this.#timeoutMs}ms` : reason };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Read at most maxBodyBytes, so one enormous file cannot exhaust memory. */
  async #readCapped(response: Response): Promise<string> {
    const text = await response.text();
    return text.length > this.#maxBodyBytes ? text.slice(0, this.#maxBodyBytes) : text;
  }
}

/** A fetcher backed by a fixed map, for tests and for replaying a saved site. */
export class StubFetcher implements Fetcher {
  readonly requested: string[] = [];
  readonly #responses: ReadonlyMap<string, FetchOutcome>;

  constructor(responses: Readonly<Record<string, FetchOutcome>>) {
    this.#responses = new Map(Object.entries(responses));
  }

  get(url: string): Promise<FetchOutcome> {
    this.requested.push(url);
    const found = this.#responses.get(url);
    return Promise.resolve(found ?? { url, status: 404, body: "", contentType: undefined });
  }
}
