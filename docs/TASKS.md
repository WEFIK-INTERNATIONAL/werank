# WeRank — task backlog

Ordered. Take the first task whose dependencies are met. One branch and one commit series per
task. Mark a task done only when its acceptance criteria are met and
`superpowers:verification-before-completion` has been run.

Legend: `[ ]` not started · `[~]` in progress · `[x]` done · `[!]` blocked

---

## Done

- [x] **T1 — Crawler readiness checker.** `packages/readiness`, 83 tests, CLI, typecheck clean.
  Covers robots.txt to RFC 9309, sitemap discovery and validation, page structure, rendering
  comparison, and a polite fetcher. Verified end to end against a local server.

---

## T2 — Run readiness against WEFIK's own sites *(done)*

- [x] Ran the CLI against `wefik.in` and `wekids.wefik.in`.
- [x] Output recorded in `docs/baseline/`, with a caveat on the rendering figures.
- [x] No blockers found on either site, so no issues to open.

**Milestone 1's exit criterion is met.** Both sites report zero blockers.

Running it for real found two bugs that the test suite had not: the report gave the all-clear
while its two decisive checks were inconclusive, and the fetcher could not use a proxy. Both
are fixed with tests. See `docs/DECISIONS.md` ADR-0008 for why the first one mattered most.

**Still to do here:** other live WEFIK domains are not covered. The sandbox's network allows
only `wefik.in`, `www.wefik.in` and `wekids.wefik.in`; add hosts to the environment to cover
more.

---

## T3 — Page-level readiness, not just the home page *(done)*

- [x] Sample pages from the sitemap, spread across it rather than taken from the front.
- [x] Aggregate findings: one entry per code, with a count and a few example URLs.
- [x] Cap the crawl, default 25 pages, `--pages N` to change it.
- [x] Fetch sequentially so the per-host delay is respected.
- [x] Run against both WEFIK sites; see `docs/baseline/`.

Twenty pages per site found two things the home page alone did not: three WeKids pages with no
structured data, and two pages with skipped heading levels.

One bug found and fixed while building this: the aggregated detail showed the first page's
value — a title, say — beside "12 of 12 pages checked", which claims all twelve share it. The
detail now reports that the value varies when it does. Same family as the all-clear bug in T2:
an audit tool stating more than it knows.

**Not done here:** a `sitemapindex` is detected but its child sitemaps are not followed, so a
site that splits its sitemap yields no page URLs and only the home page is checked.


## T4 — Search Console gap finder *(done)*

`packages/gsc`, 100 tests. `npx tsx packages/gsc/src/cli.ts <export.csv> <site>`.

- [x] Parse a Search Console performance CSV, tolerating real column variations.
- [x] Name the missing column rather than guessing which one holds impressions.
- [x] Map queries to pages by fetching the site through `PoliteFetcher`.
- [x] Surface queries with impressions and no targeting page, ranked by impressions.
- [x] Group near-duplicate queries.
- [x] Emit a brief per group.
- [x] Treat the CSV as untrusted: row cap, no formula evaluation, no path traversal from a
      query used as a filename.

Run against `wefik.in` with a synthetic export — see `docs/baseline/gap-wefik.in.md`. **The
acceptance criterion is not fully met:** it says "given a real export", and nobody has supplied
one. Everything below the parser has only been exercised against invented queries. Get a real
export before trusting the output.

Three things found by running it rather than testing it:

- A page's **URL slug** is a targeting signal and was being ignored, so
  `/seo/paid-seo-management` was reported as a content gap. A slug is as deliberate a statement
  of topic as a heading.
- **Sampling pages is wrong for gap analysis.** A page that is not read cannot be matched, so
  whatever it covers is reported as a gap — and the brief then asks a writer to duplicate a
  page that already exists. Readiness checking can sample; this cannot. It now reads every page
  by default, and says how many it skipped when capped.
- Loosening the clustering threshold to get more grouping merged "shopify developer kolkata"
  with "react developer kolkata" on the shared words "developer" and "kolkata". The threshold
  went back up.

### T4a — Topical clustering *(deferred, not attempted)*
**Size:** medium. **Blocked on:** a decision about embeddings.

Grouping is near-duplicates only — plural and word-order variants. Queries about one topic in
different vocabulary stay separate, so the output is a ranked list more than a plan. Real
topical grouping needs to know that Shopify and React are different things, which word overlap
cannot say.

Do not solve this by lowering `OVERLAP_THRESHOLD`. That trades a visible limitation for an
invisible wrong answer. It needs embeddings, and that is a dependency and a cost decision
rather than a coding one.


---

## T5 — Project and run model *(done)*

`packages/store`, 18 tests against a real Postgres 16. `npm --prefix packages/store run migrate`.

- [x] Schema: project, prompt, run, retrieved_page, citation, action.
- [x] Runs immutable, carrying their source, which has no default.
- [x] Row-level security from the first migration, enabled and `FORCE`d.
- [x] A migration runner with a ledger, so migrations apply once.

**Acceptance met and verified against a live database:** a run stores and reads back
identically including its jsonb capture, and cannot be mutated.

Four things found by running it rather than reasoning about it:

- The append-only trigger **blocked a tenant from deleting their own project**, because the
  delete cascades to runs. Resolved in ADR-0009.
- Row-level security makes a forbidden `UPDATE` return `UPDATE 0` — success, nothing changed.
  Privileges are now revoked so the refusal is a loud permission error. ADR-0010.
- A view runs as its **owner** unless `security_invoker` is set, which would have read straight
  past row-level security and shown every account's rows through `retrieved_not_cited`. Caught
  before it went anywhere; there is now a test for it.
- Review found that **foreign keys are not subject to row-level security**, so a citation could
  reference another account's `retrieved_page` row. The key is now composite on `(run_id, id)`.
  Reproduced, fixed, and covered by a test.

A test asserts every table in the schema has row-level security enabled and forced, so a later
migration that adds a table and forgets cannot pass quietly. Verified that it fails when a
table lacks it.

### T5a — A typed client for the schema *(done)*

`packages/store/src/client.ts`. `Store` is the only supported path to the schema: one place a
transaction is opened, one place the acting account is declared, one place to audit. It has no
update method, so the append-only rule is a property of the API as well as the database.

**A real hole found while testing it.** Every tenancy assertion passed at first — because the
client connected as a superuser, and a superuser bypasses row-level security entirely. The
queries succeed, the data comes back, and nothing says the boundary is gone. The client now
drops to the app role inside each transaction, so tenancy does not depend on whoever wrote the
connection string, and a test asserts it is not running as a superuser.


---

## T6 — Answer teardown, manual import *(done)*

`packages/teardown`, 41 tests. `npx tsx packages/teardown/src/cli.ts <capture.json> --domain <d>`.

- [x] Import a raw JSON capture, labelled **observed**.
- [x] Extract fan-out queries, retrieved URLs, cited URLs, answer text.
- [x] Derive retrieved-but-not-cited, in memory and through the database view.
- [x] Reject an unparseable capture naming every problem at once, with the path to each.
- [x] Classify our own pages against competitors', and give a verdict.
- [x] Run end to end: a capture validated, stored in Postgres, and read back.

**No parsers for particular assistants' internal JSON, deliberately.** Those shapes are
undocumented, differ between accounts and change without notice. A parser written for a shape
nobody here has seen would be guessing, and a parser that guesses produces evidence that looks
real. An unknown shape is refused with instructions. See `docs/CAPTURE-FORMAT.md`.

The teardown gives one of three verdicts, because they call for different work. **Cited**: it
worked. **Read and dropped**: the page was reachable and readable and still lost, so the content
is the problem, not the crawling. **Absent**: never retrieved, which is a discovery problem and
belongs to the readiness checker.

Two things worth keeping in mind about the import:

- A cited URL that does not appear in `retrieved` is kept and flagged, not reconciled. Captures
  often miss part of an exchange; inventing the missing retrieval would be fabricating evidence.
- A capture with no retrieved pages and no citations is refused. Storing it would assert that an
  assistant retrieved nothing, which is a claim rather than the absence of one.

**Also fixed here:** the two store test files both truncated the schema in `beforeAll`, so they
raced when vitest ran them in parallel and the suite failed about one run in three. Each now
clears only its own accounts. A flaky tenancy test is worse than no tenancy test.

### T6a — Verify against a real capture *(not done)*
**Size:** small. **Blocked on:** somebody doing a real session.

Everything has been exercised against invented captures. `docs/baseline/sample-capture-SYNTHETIC.json`
is labelled synthetic for that reason. Do one real session against a WEFIK prompt, convert it to
the envelope, import it, and see whether the envelope actually fits what a real capture contains.


---

## T7 — Automated runs via assistant APIs
**Depends on:** T5, T6. **Size:** large. **Implements:** S4.

- [ ] Adapter calling assistant APIs that return citations. Label runs **API-sourced**.
- [ ] Cost recorded per run.
- [ ] Scheduled re-runs.
- [ ] Movement view: newly cited, lost citations, new competitors.

**Acceptance:** a project re-runs unattended for two weeks and the movement view is correct.

---

## T8 — Pattern analysis and action list
**Depends on:** T6, T7. **Size:** large. **Implements:** S5.

- [ ] Across a project's runs: winning domains, winning content formats, citation counts.
- [ ] Ranked action list split into get-listed / build-a-page / fix-a-page.
- [ ] Each action cites the evidence it came from.
- [ ] Client-ready export.

**Acceptance:** WEFIK uses the export in a real pitch without editing it.

**Boundary:** the action list may recommend being *legitimately listed* on a third-party page.
It must never generate a comment, post or review to place there.

---

## T9 — Web interface
**Depends on:** T5. **Size:** large.
**Skills:** `ui-consistency:finding-patterns` → `planning` → `implementing` → `verifying`.

- [ ] Project dashboard, readiness report view, teardown view, action list.
- [ ] Method labelling visible on every figure (ADR-0004).
- [ ] No overall score (ADR-0006).

**Acceptance:** a non-technical owner reads their readiness report and knows what to do.

---

## T10 — Owned retrieval model
**Depends on:** T7. **Size:** large. **Decisions:** ADR-0003 option D, ADR-0004.

- [ ] Fan-out generation and candidate scoring against a search API.
- [ ] Labelled unambiguously as **modelled**.
- [ ] Cost compared against T7.

**Acceptance:** a modelled run is never mistakable for an observed one, verified by test.

---

## Never — do not implement

Each would improve a demo and is refused. See `CLAUDE.md` and ADR-0003.

- Browser automation against assistant services.
- Generated forum, Reddit, Quora or review content.
- Faked freshness dates.
- Guaranteed-placement claims.
- A single overall score.
