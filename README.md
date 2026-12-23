# WeRank

**Find out what AI search actually says about you — and what to change so it says
something better.**

People have stopped typing keywords and started asking questions. The answer arrives as a
paragraph with three or four sources, and if your business is not one of them, you are
invisible in a way that no keyword ranking report will show you.

WeRank reverse-engineers that answer. For a prompt a customer would really type, it shows
which searches the assistant actually ran, which pages it retrieved, which it cited, which it
retrieved and then dropped, what those pages had in common — and what to do about it.

WeRank is a WEFIK product.

## Why this is different from an SEO tool

An SEO tool tells you where you rank for a keyword. That is not how an AI answer is built.
Asked one question, an assistant fans out into several searches of its own wording,
retrieves a dozen or more pages, discards most, and composes from a handful. Three things
matter that a rank tracker cannot see:

1. **The fan-out queries** — the assistant's wording, not yours. You are competing for
   searches nobody told you about.
2. **Retrieved but dropped** — pages that were found and rejected. The most actionable
   signal there is, and the one nobody looks at.
3. **Third-party pages** — the answer often cites a listicle, a forum thread or a directory
   rather than any brand's own site. Sometimes the correct action is to appear on someone
   else's page, not to fix your own.

## What's in it

| | |
|---|---|
| **Answer teardown** | For a prompt, the fan-out queries, every page retrieved, every page cited, and what was dropped. |
| **Pattern analysis** | Across many prompts: which sites keep winning, which content formats keep winning, where you actually stand. |
| **Gap finder** | Queries you should own and have no page for. Fed by the fan-out queries and by your own Search Console data — the questions you already half-rank for with nothing to answer them. |
| **Action list** | Ranked. Existing third-party pages to get listed on, queries that deserve a new page, and what each page needs to contain. |
| **Crawler readiness** | Whether AI crawlers can actually reach and read your site at all: `robots.txt`, sitemap, rendering, structure. The floor. If this fails, nothing else matters. |
| **Tracking** | Re-run prompts over time and see whether the work moved anything. |

## The crawler-readiness floor

Reel 1 in the source material is right about the basics even where it is vague: a sitemap
that exists and is referenced from `robots.txt`, AI crawlers not accidentally blocked,
content that is readable without running JavaScript. WeRank checks these first, because a
site that AI crawlers cannot read cannot be fixed by any amount of content strategy.

It does **not** endorse the rest of that reel's advice. Posting promotional comments on
Reddit threads while "casually mentioning your website" is exactly what the platform bans and
what gets a domain a lasting reputation problem. WeRank will tell you which third-party pages
matter; what it suggests is getting legitimately listed, not astroturfing. That distinction is
written into the product, not left to the user.

## Where the data comes from

This is the product's central engineering problem and the thing most likely to change under
us: there is no official, stable, supported API that reports which pages an assistant
retrieved for a given answer. The source material (Reel 14) gets at it by opening the browser
network tab by hand and copying the raw JSON.

That works, and it is a fragile foundation for a product. See
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md#data-acquisition) for the options, what each
costs, and which ones are acceptable. **Read that before promising this to a customer.**

## Who it is for

Businesses that get customers through search and have noticed the traffic changing shape.
Also WEFIK itself — this is a tool we would use on our own products, which is the best
possible reason to build it first.

## Status

**Planning.** No code yet. See [`docs/ROADMAP.md`](docs/ROADMAP.md) and
[`docs/PRODUCT-SPEC.md`](docs/PRODUCT-SPEC.md).

Of the seven products planned from this round, WeRank has the fewest external blockers — no
WhatsApp approval, no wallet certificates, no telephony, no payment gateway. It is the one
that can start today.
