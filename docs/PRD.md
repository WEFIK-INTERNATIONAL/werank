# WeRank — product requirements

Version 0.1. Owner: WEFIK. Status: Milestone 1 built, rest not started.

## 1. Problem

People have stopped typing keywords and started asking questions. The answer arrives as a
paragraph citing three or four sources. If a business is not among them it is invisible, and
no keyword ranking report shows this, because ranking for a keyword and being cited in an
answer are different things.

Three facts make AI answers different, and all three are invisible to existing tools:

1. The assistant **fans out** into several searches of its own wording. A business competes
   for queries nobody told it about.
2. The assistant **retrieves many pages and drops most**. A page that was found and rejected
   is the most actionable signal available, and nothing reports it.
3. The answer often cites a **third party** — a listicle, a forum thread, a directory —
   rather than any brand's own site. Sometimes the correct action is to appear on someone
   else's page, not to fix your own.

## 2. Who it is for

| User | What they need | What they do with it |
|---|---|---|
| **Small business owner** | To know whether they are findable at all, in plain language | Hands the fix list to whoever built their site |
| **Marketing lead** | Which queries they lose and to whom | Commissions content against the gap list |
| **WEFIK itself** | A pitch asset and a tool for our own products | Audits a prospect's site before a sales call |

WEFIK is a first-class user here. This is the cheapest possible validation and the results are
directly useful on our own sites.

## 3. User stories with acceptance criteria

Each story is done when its criteria hold, verified by a test.

### S1 — Crawler readiness *(built)*
> As a business owner, I want to know whether AI crawlers can read my site at all.

- [x] Reports per AI crawler whether it is allowed at `/`, with the exact rule that decided it.
- [x] Distinguishes a blocked retrieval crawler (blocker) from a blocked training crawler (advice).
- [x] Finds the sitemap, or reports that robots.txt declares one that cannot be fetched.
- [x] Reports a declared-but-missing sitemap as a blocker, an absent one as a warning.
- [x] Rejects malformed or truncated sitemap XML rather than accepting it.
- [x] Reports `noindex` on the page as a blocker.
- [x] Distinguishes a thin page from a JavaScript-dependent one.
- [x] Reports a check it could not run as inconclusive, never as a pass.
- [x] Exits non-zero when a blocker is found.

### S2 — Content gap from Search Console
> As a marketing lead, I want to know which queries I half-rank for and have no page for.

- [ ] Accepts a Google Search Console performance CSV export.
- [ ] Parses it regardless of which columns the export includes, or says clearly what is missing.
- [ ] Maps each query to a page on the domain, if any targets it.
- [ ] Surfaces queries with impressions and no targeting page, ranked by impressions.
- [ ] Clusters related queries into page-sized groups.
- [ ] Produces a brief per cluster that a writer can start from without asking questions.

### S3 — Answer teardown from a manual import
> As a consultant, I want to see what an assistant actually retrieved for a prompt.

- [ ] Accepts a pasted or uploaded raw JSON capture from a browser session.
- [ ] Extracts fan-out queries, retrieved URLs, cited URLs, and the answer text.
- [ ] Derives retrieved-but-not-cited.
- [ ] Highlights the project's own pages and its competitors'.
- [ ] Labels the run as **observed**, and stores it immutably.
- [ ] Rejects a capture it cannot parse, naming what was wrong, rather than importing partial data.

### S4 — Automated runs
> As a subscriber, I want this to re-run without me doing anything.

- [ ] Runs a project's prompts against assistant APIs that return citations.
- [ ] Labels those runs as **API-sourced**, visibly distinct from observed ones.
- [ ] Records cost per run.
- [ ] Re-runs on a schedule and shows movement: newly cited, lost, new competitors.

### S5 — Action list
> As a user, I want to know what to do, in order.

- [ ] Ranks actions by estimated impact over effort.
- [ ] Splits actions into **get listed** (a third-party page), **build a page**, and **fix a page**.
- [ ] Each action names the evidence it came from.
- [ ] Exports a client-ready report good enough to send unedited.

## 4. Out of scope

- Writing the content. WeRank produces a brief; a person writes the page.
- Publishing changes to a client's site.
- Backlink analysis, keyword volume estimates, competitor traffic estimates.
- Anything in the boundaries list below.

## 5. Boundaries — product refusals

Stated here so a sales conversation cannot quietly cross them.

| Refused | Why |
|---|---|
| Generated forum, Reddit or review comments | Violates those platforms' rules, is detectable, and the penalty lands on the client's domain permanently |
| Browser automation against assistant services | Breaks their terms; can be terminated without notice; a business built on it is not a business |
| Writing a future year into content to look fresh | It is a dated lie that readers and ranking systems both catch |
| "Guaranteed #1" or guaranteed citation | Nobody can guarantee it |
| Showing modelled results as observed | A correctness failure, not a presentation choice |

## 6. Success measures

| Measure | Target |
|---|---|
| Readiness report is actionable by a non-technical owner | Tested with one, unprompted |
| Teardown reproduces the manual browser method | On more than one prompt at a time |
| Action list usable by a writer with no follow-up questions | Tested with a writer |
| Used on WEFIK's own domains | And it changed something we did |
| Cost per run | Known and reported before any price is published |

## 7. Open questions

1. Which search API for modelled runs, at what cost per query?
2. Does the manual-import path ship to customers, or stay an internal consultant tool?
3. How many prompts make a meaningful project? Guess 20–50; untested, and it drives cost per
   customer directly.
