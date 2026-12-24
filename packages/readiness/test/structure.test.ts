import { describe, expect, it } from "vitest";
import { analyse, hasJsonLdBlock, skippedHeadingLevels, visibleText } from "../src/structure.js";

describe("visibleText", () => {
  it("removes script and style content", () => {
    const html = `<p>Keep</p><script>var drop = 1;</script><style>.drop{}</style>`;
    expect(visibleText(html)).toBe("Keep");
  });

  it("removes noscript and template content", () => {
    expect(visibleText(`<p>Keep</p><noscript>Drop</noscript><template>Drop</template>`)).toBe("Keep");
  });

  it("removes comments", () => {
    expect(visibleText(`<p>Keep</p><!-- Drop -->`)).toBe("Keep");
  });

  it("decodes common entities", () => {
    expect(visibleText("<p>Tea &amp; coffee&nbsp;here</p>")).toBe("Tea & coffee here");
  });

  it("collapses whitespace", () => {
    expect(visibleText("<p>a\n\n   b</p>")).toBe("a b");
  });
});

describe("analyse", () => {
  const html = `<!doctype html><html><head>
    <title>  Tea Shop  </title>
    <meta name="description" content="We sell tea.">
    <meta name="robots" content="index, follow">
    <link rel="canonical" href="https://example.com/">
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"LocalBusiness","name":"Tea Shop"}</script>
  </head><body>
    <h1>Tea Shop</h1><h2>Our teas</h2><h3>Green</h3>
    <p>The best tea in town.</p>
  </body></html>`;

  it("reads the title, trimmed", () => {
    expect(analyse(html).title).toBe("Tea Shop");
  });

  it("reads the meta description", () => {
    expect(analyse(html).metaDescription).toBe("We sell tea.");
  });

  it("reads the canonical link", () => {
    expect(analyse(html).canonical).toBe("https://example.com/");
  });

  it("reads meta robots directives, lowercased", () => {
    expect(analyse(html).metaRobots).toEqual(["index", "follow"]);
  });

  it("collects h1 text", () => {
    expect(analyse(html).h1s).toEqual(["Tea Shop"]);
  });

  it("records heading levels in order", () => {
    expect(analyse(html).headingLevels).toEqual([1, 2, 3]);
  });

  it("extracts JSON-LD types", () => {
    expect(analyse(html).structuredDataTypes).toEqual(["LocalBusiness"]);
  });

  it("counts words from visible text only", () => {
    const structure = analyse(html);
    expect(structure.textContent).toContain("The best tea in town.");
    expect(structure.textContent).not.toContain("schema.org");
    expect(structure.wordCount).toBeGreaterThan(5);
  });

  it("treats an empty title as absent", () => {
    expect(analyse("<title>   </title>").title).toBeUndefined();
  });

  it("reports an absent title as undefined rather than empty string", () => {
    expect(analyse("<html><body>x</body></html>").title).toBeUndefined();
  });

  it("handles single-quoted and unquoted attributes", () => {
    expect(analyse(`<meta name='description' content='Quoted'>`).metaDescription).toBe("Quoted");
    expect(analyse(`<meta name=description content=Bare>`).metaDescription).toBe("Bare");
  });

  it("finds nested JSON-LD types", () => {
    const nested = `<script type="application/ld+json">
      {"@type":"WebPage","mainEntity":{"@type":"FAQPage"}}</script>`;
    expect(analyse(nested).structuredDataTypes).toEqual(expect.arrayContaining(["WebPage", "FAQPage"]));
  });

  it("survives malformed JSON-LD without throwing", () => {
    const bad = `<script type="application/ld+json">{not json}</script>`;
    expect(() => analyse(bad)).not.toThrow();
    expect(analyse(bad).structuredDataTypes).toEqual([]);
    expect(hasJsonLdBlock(bad)).toBe(true);
  });

  it("finds multiple h1 elements", () => {
    expect(analyse("<h1>One</h1><h1>Two</h1>").h1s).toEqual(["One", "Two"]);
  });
});

describe("skippedHeadingLevels", () => {
  it("finds a skipped level", () => {
    expect(skippedHeadingLevels([1, 2, 4])).toEqual([4]);
  });

  it("accepts a well-formed sequence", () => {
    expect(skippedHeadingLevels([1, 2, 3, 2, 3])).toEqual([]);
  });

  it("accepts going back up any number of levels", () => {
    expect(skippedHeadingLevels([1, 2, 3, 1])).toEqual([]);
  });

  it("handles an empty document", () => {
    expect(skippedHeadingLevels([])).toEqual([]);
  });
});
