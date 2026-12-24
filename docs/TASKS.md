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

## T3 — Page-level readiness, not just the home page
**Depends on:** T1. **Size:** medium. **Skills:** `superpowers:test-driven-development`.

Readiness currently checks `/` only. A site is rarely uniformly broken.

- [ ] Take page URLs from the sitemap, capped and sampled, rather than checking only `/`.
- [ ] Per-page findings, plus a site-level summary that does not drown in repetition.
- [ ] Collapse an identical finding across many pages into one entry with a count.
- [ ] Respect the per-host delay across the whole crawl. A 500-page site must not be hammered.

**Acceptance:** running against a 50-page site produces a readable report, not 50 copies of the
same advice, and the crawl obeys the rate limit throughout.

---

## T4 — Search Console gap finder
**Depends on:** T1. **Size:** medium. **Skills:** `superpowers:test-driven-development`.
**Implements:** PRD story S2.

- [ ] `packages/gsc`: parse a Search Console performance CSV.
- [ ] Tolerate the column variations real exports have; name what is missing rather than guessing.
- [ ] Map queries to pages on the domain by fetching and matching, reusing `PoliteFetcher`.
- [ ] Surface queries with impressions and no targeting page, ranked by impressions.
- [ ] Cluster related queries.
- [ ] Emit a brief per cluster.

**Acceptance:** given a real export from a WEFIK site, produces a content plan we actually use.

**Watch for:** a CSV is user-supplied input. Treat it as untrusted — no formula evaluation, no
path traversal from a filename, and cap the row count.

---

## T5 — Project and run model
**Depends on:** T1. **Size:** medium. **Implements:** PRD stories S3–S5 foundation.
**Decisions:** ADR-0004, ADR-0005.

- [ ] Schema: project, prompt, run, retrieved page, citation, action.
- [ ] Runs immutable, carrying their source method.
- [ ] Postgres migrations with row-level security from the first migration, not retrofitted.

**Acceptance:** a run can be stored, read back identically, and cannot be mutated.

---

## T6 — Answer teardown, manual import
**Depends on:** T5. **Size:** medium. **Implements:** S3. **Decisions:** ADR-0003, ADR-0004.

- [ ] Import a raw JSON capture, labelled **observed**.
- [ ] Extract fan-out queries, retrieved URLs, cited URLs, answer text.
- [ ] Derive retrieved-but-not-cited.
- [ ] Reject an unparseable capture naming what was wrong. Never import partial data.

**Acceptance:** reproduces the manual browser method as a saved, re-readable artifact.

**Do not** automate the capture by driving a browser against an assistant. See ADR-0003.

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
