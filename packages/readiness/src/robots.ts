/**
 * robots.txt parsing and evaluation, following RFC 9309.
 *
 * This is deliberately careful. A naive parser — "does the file contain the
 * word Disallow near my crawler" — produces confident wrong answers, and a
 * wrong answer here tells a client their site is reachable when it is not.
 * The rules that matter and are usually got wrong:
 *
 *   - Only ONE group applies to a crawler. A specific group is not merged with
 *     the `*` group; it replaces it entirely.
 *   - Consecutive User-agent lines share the rules that follow them.
 *   - For a path, the longest matching rule wins, not the first.
 *   - On an equal-length match, Allow beats Disallow.
 *   - An empty `Disallow:` allows everything. It does not block the root.
 *   - Paths are case-sensitive; field names and agent tokens are not.
 */
import type { Finding } from "./types.js";
import { AI_CRAWLERS, type Crawler } from "./crawlers.js";

export type RuleKind = "allow" | "disallow";

export interface Rule {
  readonly kind: RuleKind;
  readonly pattern: string;
}

export interface Group {
  /** Lowercased user-agent tokens sharing these rules. */
  readonly agents: readonly string[];
  readonly rules: readonly Rule[];
}

export interface RobotsFile {
  readonly groups: readonly Group[];
  readonly sitemaps: readonly string[];
  /** Lines that could not be understood, with their 1-based line numbers. */
  readonly unparseable: readonly { readonly line: number; readonly text: string }[];
}

const FIELD = /^([A-Za-z-]+)\s*:\s*(.*)$/;

export const parseRobots = (text: string): RobotsFile => {
  const groups: Group[] = [];
  const sitemaps: string[] = [];
  const unparseable: { line: number; text: string }[] = [];

  let agents: string[] = [];
  let rules: Rule[] = [];
  // True while reading consecutive User-agent lines that form one group header.
  let inHeader = false;

  const closeGroup = (): void => {
    if (agents.length > 0) groups.push({ agents: [...agents], rules: [...rules] });
    agents = [];
    rules = [];
  };

  const lines = text.split(/\r\n|\r|\n/);
  lines.forEach((raw, index) => {
    const withoutComment = raw.replace(/#.*$/, "");
    const line = withoutComment.trim();
    if (line === "") return;

    const match = FIELD.exec(line);
    if (match === null) {
      unparseable.push({ line: index + 1, text: raw.trim() });
      return;
    }

    const field = (match[1] ?? "").toLowerCase();
    const value = (match[2] ?? "").trim();

    switch (field) {
      case "user-agent": {
        // A User-agent line after rules starts a new group.
        if (!inHeader) closeGroup();
        inHeader = true;
        if (value !== "") agents.push(value.toLowerCase());
        return;
      }
      case "allow":
      case "disallow": {
        inHeader = false;
        // An empty Disallow allows everything, and is not a rule.
        if (field === "disallow" && value === "") return;
        if (value === "") return;
        rules.push({ kind: field, pattern: value });
        return;
      }
      case "sitemap": {
        if (value !== "") sitemaps.push(value);
        return;
      }
      default:
        // crawl-delay, host and other extensions are not rules. Not an error.
        return;
    }
  });
  closeGroup();

  return { groups, sitemaps, unparseable };
};

/** Convert a robots.txt path pattern into an anchored regular expression. */
const patternToRegExp = (pattern: string): RegExp => {
  const endAnchored = pattern.endsWith("$");
  const body = endAnchored ? pattern.slice(0, -1) : pattern;
  let source = "";
  for (const char of body) {
    if (char === "*") source += ".*";
    else source += char.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${source}${endAnchored ? "$" : ""}`);
};

/** How long a pattern's match is, for the longest-match rule. */
const specificity = (pattern: string): number =>
  pattern.endsWith("$") ? pattern.length - 1 : pattern.length;

/**
 * The group that applies to this agent.
 *
 * Exact token match wins. Otherwise the `*` group. Nothing is merged.
 */
export const groupFor = (robots: RobotsFile, agent: string): Group | undefined => {
  const token = agent.toLowerCase();
  const exact = robots.groups.filter((g) => g.agents.includes(token));
  if (exact.length > 0) return mergeGroups(exact, [token]);
  const wildcard = robots.groups.filter((g) => g.agents.includes("*"));
  if (wildcard.length > 0) return mergeGroups(wildcard, ["*"]);
  return undefined;
};

/** Groups naming the same agent are combined, per RFC 9309. */
const mergeGroups = (groups: readonly Group[], agents: readonly string[]): Group => ({
  agents,
  rules: groups.flatMap((g) => g.rules),
});

export type Verdict = "allowed" | "disallowed";

export interface Decision {
  readonly verdict: Verdict;
  /** The rule that decided it, absent when nothing matched. */
  readonly rule?: Rule;
  /** The agent token whose group was used, so a report can show which applied. */
  readonly matchedAgent?: string;
}

/** Whether `agent` may fetch `path`, by this robots.txt. */
export const isAllowed = (robots: RobotsFile, agent: string, path: string): Decision => {
  const group = groupFor(robots, agent);
  if (group === undefined) return { verdict: "allowed" };

  const matchedAgent = group.agents[0];
  let best: Rule | undefined;
  let bestLength = -1;

  for (const rule of group.rules) {
    if (!patternToRegExp(rule.pattern).test(path)) continue;
    const length = specificity(rule.pattern);
    // Longest match wins; on a tie, allow beats disallow.
    if (length > bestLength || (length === bestLength && rule.kind === "allow")) {
      best = rule;
      bestLength = length;
    }
  }

  if (best === undefined) {
    return matchedAgent === undefined ? { verdict: "allowed" } : { verdict: "allowed", matchedAgent };
  }
  const base = { verdict: best.kind === "allow" ? ("allowed" as const) : ("disallowed" as const), rule: best };
  return matchedAgent === undefined ? base : { ...base, matchedAgent };
};

export interface CrawlerAccess {
  readonly crawler: Crawler;
  readonly decision: Decision;
}

/** How every known AI crawler fares against a path, usually the home page. */
export const accessForAll = (robots: RobotsFile, path = "/"): readonly CrawlerAccess[] =>
  AI_CRAWLERS.map((crawler) => ({ crawler, decision: isAllowed(robots, crawler.token, path) }));

/**
 * Agent tokens that look like a near-miss for a real crawler, for example
 * `claude` where `claudebot` was meant. Whether these match at all depends on
 * the parser, so the site owner cannot rely on either outcome.
 */
export const ambiguousAgentTokens = (robots: RobotsFile): readonly string[] => {
  const known = new Set(AI_CRAWLERS.map((c) => c.token));
  const found = new Set<string>();
  for (const group of robots.groups) {
    for (const agent of group.agents) {
      if (agent === "*" || known.has(agent)) continue;
      const nearMiss = AI_CRAWLERS.some(
        (c) => c.token.startsWith(agent) || agent.startsWith(c.token),
      );
      if (nearMiss) found.add(agent);
    }
  }
  return [...found];
};

export const describeRule = (rule: Rule): string => `${rule.kind === "allow" ? "Allow" : "Disallow"}: ${rule.pattern}`;

/** Findings about the robots.txt file itself, independent of any crawler. */
export const robotsHygiene = (robots: RobotsFile): readonly Finding[] => {
  const findings: Finding[] = [];
  for (const bad of robots.unparseable) {
    findings.push({
      code: "robots.unparseable-line",
      severity: "warning",
      title: "A line in robots.txt could not be understood",
      detail: `Line ${bad.line} is not a recognised robots.txt directive.`,
      remedy: "Remove the line or correct it to a `Field: value` directive. Crawlers skip lines they cannot read, so a typo in a rule means the rule is simply absent.",
      evidence: bad.text,
    });
  }
  for (const token of ambiguousAgentTokens(robots)) {
    findings.push({
      code: "robots.ambiguous-agent",
      severity: "warning",
      title: `The user-agent "${token}" may not match what you intended`,
      detail: `"${token}" is close to a real crawler token but is not one. Whether a crawler treats this as a match depends on the crawler, so the result is not predictable.`,
      remedy: "Use the exact token the operator publishes.",
      evidence: `User-agent: ${token}`,
    });
  }
  return findings;
};
