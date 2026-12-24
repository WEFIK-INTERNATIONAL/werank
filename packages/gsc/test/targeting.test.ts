import { describe, expect, it } from "vitest";
import { pageFromHtml, significantTerms, targetingFor, matchQueries } from "../src/targeting.js";
import type { PageText } from "../src/types.js";

describe("significantTerms", () => {
  it("lowercases and splits a query into terms", () => {
    expect(significantTerms("Wedding Photographer")).toEqual(["wedding", "photographer"]);
  });

  it("drops stopwords that carry no targeting signal", () => {
    expect(significantTerms("the best photographer in the city")).toEqual([
      "best",
      "photographer",
      "city",
    ]);
  });

  it("folds a simple plural onto its singular, so one page can match both", () => {
    expect(significantTerms("photographers")).toEqual(significantTerms("photographer"));
  });

  it("does not mangle a short word that merely ends in s", () => {
    expect(significantTerms("sms")).toEqual(["sms"]);
  });

  it("keeps a number, which is often the whole point of a query", () => {
    expect(significantTerms("class 10 admission")).toContain("10");
  });

  it("returns nothing for a query made only of stopwords", () => {
    expect(significantTerms("the and of")).toEqual([]);
  });
});

describe("targetingFor", () => {
  const page = (over: Partial<PageText>): PageText => ({
    url: "https://example.com/p",
    pathWords: new Set(),
    title: "",
    headings: [],
    bodyWords: new Set(),
    ...over,
  });

  it("calls it strong when every term is in the title", () => {
    expect(
      targetingFor("wedding photographer", page({ title: "Wedding Photographer in Kolkata" })),
    ).toBe("strong");
  });

  it("calls it strong when every term is in a heading", () => {
    expect(
      targetingFor("wedding photographer", page({ headings: ["Our wedding photographer team"] })),
    ).toBe("strong");
  });

  it("calls it weak when the terms appear only in the body", () => {
    expect(
      targetingFor(
        "wedding photographer",
        page({ title: "Home", bodyWords: new Set(["wedding", "photographer"]) }),
      ),
    ).toBe("weak");
  });

  it("calls it none when a term is missing entirely", () => {
    expect(
      targetingFor("wedding photographer", page({ title: "Wedding venues", bodyWords: new Set(["wedding"]) })),
    ).toBe("none");
  });

  it("requires every term, not just one, before claiming a page targets a query", () => {
    // A page about photographers is not a page about wedding photographers.
    expect(targetingFor("wedding photographer", page({ title: "Photographer" }))).toBe("none");
  });

  it("calls it none for a query with no significant terms, rather than matching everything", () => {
    expect(targetingFor("the and of", page({ title: "Anything" }))).toBe("none");
  });
});

describe("pageFromHtml", () => {
  it("pulls the title, headings and body words out of a page", () => {
    const page = pageFromHtml(
      "https://example.com/x",
      "<html><head><title>Wedding Photography</title></head><body><h1>Our work</h1><h2>Albums</h2><p>Candid coverage.</p></body></html>",
    );
    expect(page.title).toBe("Wedding Photography");
    expect(page.headings).toContain("Our work");
    expect(page.bodyWords.has("candid")).toBe(true);
  });

  it("does not treat script contents as body text", () => {
    const page = pageFromHtml(
      "https://example.com/x",
      "<html><body><script>var photographer = 1;</script><p>hello</p></body></html>",
    );
    expect(page.bodyWords.has("photographer")).toBe(false);
  });
});

describe("matchQueries", () => {
  const pages: readonly PageText[] = [
    {
      url: "https://example.com/weddings",
      pathWords: new Set(),
      title: "Wedding Photography",
      headings: [],
      bodyWords: new Set(["wedding", "photography"]),
    },
    {
      url: "https://example.com/blog",
      pathWords: new Set(),
      title: "Blog",
      headings: [],
      bodyWords: new Set(["corporate", "headshot"]),
    },
  ];

  it("attaches the page that targets a query", () => {
    const [match] = matchQueries([{ query: "wedding photography", impressions: 100 }], pages);
    expect(match?.targeting).toBe("strong");
    expect(match?.page).toBe("https://example.com/weddings");
  });

  it("prefers a strong match over a weak one", () => {
    const withWeak: readonly PageText[] = [
      { url: "https://example.com/weak", pathWords: new Set(), title: "Home", headings: [], bodyWords: new Set(["corporate", "headshot"]) },
      { url: "https://example.com/strong", pathWords: new Set(), title: "Corporate Headshots", headings: [], bodyWords: new Set() },
    ];
    const [match] = matchQueries([{ query: "corporate headshot", impressions: 10 }], withWeak);
    expect(match?.page).toBe("https://example.com/strong");
  });

  it("reports no page when nothing targets the query", () => {
    const [match] = matchQueries([{ query: "drone videography", impressions: 80 }], pages);
    expect(match?.targeting).toBe("none");
    expect(match?.page).toBeUndefined();
  });

  it("keeps the impressions alongside the verdict", () => {
    const [match] = matchQueries([{ query: "drone videography", impressions: 80 }], pages);
    expect(match?.impressions).toBe(80);
  });
});

describe("matchQueries carries the export's own measures through", () => {
  it("keeps position and clicks so a brief can use them", () => {
    const [match] = matchQueries(
      [{ query: "drone videography", impressions: 80, position: 14.2, clicks: 3 }],
      [],
    );
    expect(match?.position).toBe(14.2);
    expect(match?.clicks).toBe(3);
  });

  it("leaves them undefined when the export did not carry them", () => {
    const [match] = matchQueries([{ query: "x", impressions: 1 }], []);
    expect(match?.position).toBeUndefined();
  });
});

describe("the URL path is a targeting signal", () => {
  it("treats a slug that spells out the query as strong targeting", () => {
    // /seo/paid-seo-management plainly targets "paid seo management". Judging
    // only by title and headings reported that page as a content gap.
    const page = pageFromHtml(
      "https://example.com/seo/paid-seo-management",
      "<html><head><title>Managed Search Advertising</title></head><body><h1>Grow faster</h1></body></html>",
    );
    expect(targetingFor("paid seo management", page)).toBe("strong");
  });

  it("does not let a long slug match a query it only partly contains", () => {
    const page = pageFromHtml(
      "https://example.com/seo",
      "<html><head><title>SEO</title></head><body></body></html>",
    );
    expect(targetingFor("paid seo management", page)).toBe("none");
  });

  it("ignores the host, so a domain name does not match every query", () => {
    const page = pageFromHtml(
      "https://wedding-photographer.example.com/contact",
      "<html><head><title>Contact</title></head><body></body></html>",
    );
    expect(targetingFor("wedding photographer", page)).toBe("none");
  });

  it("reads hyphens and slashes in a path as word breaks", () => {
    const page = pageFromHtml(
      "https://example.com/services/web-design/kolkata",
      "<html><head><title>Services</title></head><body></body></html>",
    );
    expect(targetingFor("web design kolkata", page)).toBe("strong");
  });
});
