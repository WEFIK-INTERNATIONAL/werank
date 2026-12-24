import { describe, expect, it } from "vitest";
import {
  accessForAll,
  ambiguousAgentTokens,
  groupFor,
  isAllowed,
  parseRobots,
  robotsHygiene,
} from "../src/robots.js";

describe("parseRobots", () => {
  it("groups consecutive user-agent lines under shared rules", () => {
    const robots = parseRobots(`
User-agent: gptbot
User-agent: ccbot
Disallow: /private
`);
    expect(robots.groups).toHaveLength(1);
    expect(robots.groups[0]?.agents).toEqual(["gptbot", "ccbot"]);
    expect(robots.groups[0]?.rules).toEqual([{ kind: "disallow", pattern: "/private" }]);
  });

  it("starts a new group when a user-agent line follows a rule", () => {
    const robots = parseRobots(`
User-agent: *
Disallow: /admin
User-agent: gptbot
Disallow: /
`);
    expect(robots.groups).toHaveLength(2);
    expect(robots.groups[1]?.agents).toEqual(["gptbot"]);
  });

  it("collects sitemap directives", () => {
    const robots = parseRobots("Sitemap: https://example.com/sitemap.xml");
    expect(robots.sitemaps).toEqual(["https://example.com/sitemap.xml"]);
  });

  it("ignores comments and blank lines", () => {
    const robots = parseRobots(`
# a comment
User-agent: *   # trailing comment
Disallow: /x
`);
    expect(robots.groups[0]?.rules).toEqual([{ kind: "disallow", pattern: "/x" }]);
  });

  it("records lines it cannot understand", () => {
    const robots = parseRobots("User-agent: *\nthis is not a directive\nDisallow: /x");
    expect(robots.unparseable).toEqual([{ line: 2, text: "this is not a directive" }]);
  });

  it("treats an empty Disallow as no rule at all", () => {
    const robots = parseRobots("User-agent: *\nDisallow:");
    expect(robots.groups[0]?.rules).toEqual([]);
    expect(isAllowed(robots, "gptbot", "/").verdict).toBe("allowed");
  });

  it("is case-insensitive for field names and agent tokens", () => {
    const robots = parseRobots("USER-AGENT: GPTBot\nDISALLOW: /x");
    expect(robots.groups[0]?.agents).toEqual(["gptbot"]);
    expect(isAllowed(robots, "gptbot", "/x").verdict).toBe("disallowed");
  });
});

describe("group selection", () => {
  const robots = parseRobots(`
User-agent: *
Disallow: /everyone-blocked

User-agent: gptbot
Disallow: /gptbot-only
`);

  it("uses the specific group and does not merge the wildcard into it", () => {
    // The key rule: gptbot's group REPLACES the wildcard group.
    expect(isAllowed(robots, "gptbot", "/everyone-blocked").verdict).toBe("allowed");
    expect(isAllowed(robots, "gptbot", "/gptbot-only").verdict).toBe("disallowed");
  });

  it("falls back to the wildcard group for an unnamed agent", () => {
    expect(isAllowed(robots, "claudebot", "/everyone-blocked").verdict).toBe("disallowed");
    expect(isAllowed(robots, "claudebot", "/gptbot-only").verdict).toBe("allowed");
  });

  it("allows everything when there is no applicable group", () => {
    const narrow = parseRobots("User-agent: gptbot\nDisallow: /");
    expect(groupFor(narrow, "claudebot")).toBeUndefined();
    expect(isAllowed(narrow, "claudebot", "/anything").verdict).toBe("allowed");
  });

  it("combines separate groups that name the same agent", () => {
    const split = parseRobots(`
User-agent: gptbot
Disallow: /a

User-agent: gptbot
Disallow: /b
`);
    expect(isAllowed(split, "gptbot", "/a").verdict).toBe("disallowed");
    expect(isAllowed(split, "gptbot", "/b").verdict).toBe("disallowed");
  });
});

describe("path matching", () => {
  it("lets the longest matching rule win, not the first", () => {
    const robots = parseRobots(`
User-agent: *
Disallow: /blog
Allow: /blog/public
`);
    expect(isAllowed(robots, "gptbot", "/blog/private").verdict).toBe("disallowed");
    expect(isAllowed(robots, "gptbot", "/blog/public/post").verdict).toBe("allowed");
  });

  it("prefers allow on an equal-length match", () => {
    const robots = parseRobots("User-agent: *\nDisallow: /x\nAllow: /x");
    expect(isAllowed(robots, "gptbot", "/x").verdict).toBe("allowed");
  });

  it("supports the * wildcard", () => {
    const robots = parseRobots("User-agent: *\nDisallow: /*.pdf");
    expect(isAllowed(robots, "gptbot", "/docs/manual.pdf").verdict).toBe("disallowed");
    expect(isAllowed(robots, "gptbot", "/docs/manual.html").verdict).toBe("allowed");
  });

  it("supports the $ end anchor", () => {
    const robots = parseRobots("User-agent: *\nDisallow: /page$");
    expect(isAllowed(robots, "gptbot", "/page").verdict).toBe("disallowed");
    expect(isAllowed(robots, "gptbot", "/page/sub").verdict).toBe("allowed");
  });

  it("treats paths as case-sensitive", () => {
    const robots = parseRobots("User-agent: *\nDisallow: /Private");
    expect(isAllowed(robots, "gptbot", "/Private").verdict).toBe("disallowed");
    expect(isAllowed(robots, "gptbot", "/private").verdict).toBe("allowed");
  });

  it("does not let a regex metacharacter in a pattern change the meaning", () => {
    const robots = parseRobots("User-agent: *\nDisallow: /a.b");
    expect(isAllowed(robots, "gptbot", "/a.b").verdict).toBe("disallowed");
    expect(isAllowed(robots, "gptbot", "/axb").verdict).toBe("allowed");
  });

  it("reports which rule decided the outcome", () => {
    const robots = parseRobots("User-agent: *\nDisallow: /blog");
    const decision = isAllowed(robots, "gptbot", "/blog/x");
    expect(decision.rule).toEqual({ kind: "disallow", pattern: "/blog" });
    expect(decision.matchedAgent).toBe("*");
  });
});

describe("accessForAll", () => {
  it("evaluates every known crawler against a path", () => {
    const robots = parseRobots("User-agent: *\nDisallow: /");
    const access = accessForAll(robots, "/");
    expect(access.length).toBeGreaterThan(5);
    expect(access.every((a) => a.decision.verdict === "disallowed")).toBe(true);
  });

  it("separates a blanket block from a targeted one", () => {
    const robots = parseRobots("User-agent: gptbot\nDisallow: /");
    const access = accessForAll(robots, "/");
    const gptbot = access.find((a) => a.crawler.token === "gptbot");
    const claudebot = access.find((a) => a.crawler.token === "claudebot");
    expect(gptbot?.decision.verdict).toBe("disallowed");
    expect(claudebot?.decision.verdict).toBe("allowed");
  });
});

describe("hygiene", () => {
  it("flags an agent token that is a near-miss for a real crawler", () => {
    const robots = parseRobots("User-agent: claude\nDisallow: /");
    expect(ambiguousAgentTokens(robots)).toEqual(["claude"]);
    expect(robotsHygiene(robots).some((f) => f.code === "robots.ambiguous-agent")).toBe(true);
  });

  it("does not flag an exact token or the wildcard", () => {
    const robots = parseRobots("User-agent: claudebot\nUser-agent: *\nDisallow: /x");
    expect(ambiguousAgentTokens(robots)).toEqual([]);
  });

  it("does not flag an unrelated agent", () => {
    const robots = parseRobots("User-agent: semrushbot\nDisallow: /");
    expect(ambiguousAgentTokens(robots)).toEqual([]);
  });

  it("reports unparseable lines as a warning", () => {
    const robots = parseRobots("User-agent: *\ngarbage line here");
    const findings = robotsHygiene(robots);
    expect(findings[0]?.code).toBe("robots.unparseable-line");
    expect(findings[0]?.severity).toBe("warning");
  });
});
