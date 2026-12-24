/**
 * The crawlers that matter for AI search.
 *
 * Two distinct jobs are conflated in most advice on this subject and are kept
 * apart here, because the right answer differs:
 *
 *   - `retrieval` agents fetch a page to answer a question a user is asking
 *     right now. Blocking these removes the site from AI answers. That is
 *     almost always a mistake.
 *   - `training` agents collect pages to train models. Whether to allow these
 *     is a genuine business decision, not a mistake, so WeRank reports them
 *     without telling the owner they are wrong.
 *
 * Source of truth is each operator's published documentation. Re-check every
 * six months; operators add and rename agents regularly.
 * Last checked: 2026-12-23.
 */
export type CrawlerPurpose = "retrieval" | "training" | "both";

export interface Crawler {
  /** Token as it appears in a robots.txt User-agent line, lowercased. */
  readonly token: string;
  readonly operator: string;
  readonly purpose: CrawlerPurpose;
  readonly note?: string;
}

export const AI_CRAWLERS: readonly Crawler[] = [
  { token: "oai-searchbot", operator: "OpenAI", purpose: "retrieval",
    note: "Fetches pages to answer questions in ChatGPT search." },
  { token: "chatgpt-user", operator: "OpenAI", purpose: "retrieval",
    note: "Fetches a page because a user asked about it." },
  { token: "gptbot", operator: "OpenAI", purpose: "training" },
  { token: "claudebot", operator: "Anthropic", purpose: "training" },
  { token: "claude-user", operator: "Anthropic", purpose: "retrieval",
    note: "Fetches a page on behalf of a user's request." },
  { token: "claude-searchbot", operator: "Anthropic", purpose: "retrieval" },
  { token: "perplexitybot", operator: "Perplexity", purpose: "retrieval" },
  { token: "perplexity-user", operator: "Perplexity", purpose: "retrieval" },
  { token: "google-extended", operator: "Google", purpose: "training",
    note: "Controls Gemini training use. Does not affect Google Search crawling." },
  { token: "applebot-extended", operator: "Apple", purpose: "training" },
  { token: "bingbot", operator: "Microsoft", purpose: "both",
    note: "Powers Bing and feeds Copilot. Blocking it removes the site from both." },
  { token: "ccbot", operator: "Common Crawl", purpose: "training",
    note: "An open dataset that many models are trained from." },
  { token: "meta-externalagent", operator: "Meta", purpose: "training" },
  { token: "amazonbot", operator: "Amazon", purpose: "both" },
  { token: "youbot", operator: "You.com", purpose: "retrieval" },
] as const;

export const retrievalCrawlers = (): readonly Crawler[] =>
  AI_CRAWLERS.filter((c) => c.purpose === "retrieval" || c.purpose === "both");

export const findCrawler = (token: string): Crawler | undefined =>
  AI_CRAWLERS.find((c) => c.token === token.toLowerCase());
