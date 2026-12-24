# WeRank — working notes for Claude

**Read this before touching anything.** Then read `docs/PRD.md`, `docs/DECISIONS.md` and
`docs/TASKS.md`. Pick the first unblocked task in `docs/TASKS.md` unless told otherwise.

## What this is

WeRank audits whether a site can be retrieved and cited by AI search, and says what to change.
It is not a rank tracker. The thing it knows that a rank tracker cannot is which pages an
assistant retrieved and then *dropped*.

## State of the code

**Four packages are built and passing: 284 tests.**

- `packages/readiness` — crawler-readiness checker, 111 tests. Run against both WEFIK sites;
  zero blockers. Baselines in `docs/baseline/`.
- `packages/gsc` — Search Console content-gap finder, 100 tests. Run against `wefik.in` with a
  **synthetic** export; no real export has ever been through it.
- `packages/store` — Postgres schema and the typed client, 32 tests against a real database.
  The tests **skip** without `WERANK_TEST_DATABASE_URL`; they do not pass.
- `packages/teardown` — manual capture import and answer teardown, 41 tests. Run end to end
  against Postgres; only ever with **invented** captures, never a real session.

```bash
npm install
npm test                                    # 284 tests (store and teardown skip without a database)
npm run typecheck
npx tsx packages/readiness/src/cli.ts wefik.in            # readiness
npx tsx packages/gsc/src/cli.ts export.csv wefik.in       # content gaps
npx tsx packages/teardown/src/cli.ts capture.json --domain wefik.in
```

The readiness CLI exits 1 when it finds a blocker, so it can gate CI.

### What is in packages/readiness

| File | What it does |
|---|---|
| `types.ts` | `Finding`, `Severity`, `CheckResult`, and the `Fetcher` interface everything network-facing goes through |
| `crawlers.ts` | The AI crawler registry, split into retrieval and training agents |
| `robots.ts` | robots.txt parsing and evaluation, to RFC 9309 |
| `sitemap.ts` | Sitemap parsing and entry validation |
| `structure.ts` | Title, meta, headings, JSON-LD, visible text from HTML |
| `render.ts` | Raw HTML versus post-JavaScript comparison |
| `fetcher.ts` | `PoliteFetcher` (real) and `StubFetcher` (tests) |
| `checks.ts` | Turns observations into findings |
| `run.ts` | Runs all checks for one site |
| `report.ts` | Text and JSON output |

### Things in this code that are deliberate — do not "fix" them

- **`Fetcher` is an interface and every check takes one.** This is why the whole suite runs
  with no network. Do not call `fetch` directly anywhere.
- **Retrieval crawlers and training crawlers are separate.** Blocking a retrieval crawler is a
  `blocker`. Blocking a training crawler is `advice`, because it is a legitimate business
  choice. Do not merge these.
- **A check that cannot run sets `inconclusive` and returns no findings.** It does not pass.
- **`parseSitemap` validates well-formedness before parsing.** `fast-xml-parser` silently
  recovers from truncated XML and returns a junk entry that looks real. The validation step
  is what stops a cut-off sitemap being reported as valid. Keep it.
- **The user agent is generic.** `USER_AGENT` must never carry a client's name, domain or
  email. WeRank audits other people's sites; who asked is not their business.
- **No score.** A single number invites arguing with the number instead of fixing the thing.
  Do not add one.
- **The report refuses to give an all-clear when a check did not run.** It names the checks
  that were inconclusive instead. This exists because the first live run printed "No blockers:
  AI crawlers can reach and read this site" while both decisive checks had failed.
- **A finding collapsed across pages says "the value varies by page" where it does.** Quoting
  one page's title beside "12 of 12 pages checked" asserts all twelve share it.
- **`packages/gsc` reads every page by default, and does not sample.** An unread page cannot be
  matched, so whatever it covers is reported as a content gap. Readiness checking can sample;
  gap analysis cannot.
- **Query grouping is near-duplicates only.** Do not lower `OVERLAP_THRESHOLD` in
  `cluster.ts` to get more grouping — at 0.6 it merged "shopify developer kolkata" with "react
  developer kolkata". See T4a in `docs/TASKS.md`.
- **Row-level security is `FORCE`d, not merely enabled.** Without `FORCE` the role that owns
  the tables — the one migrations run as — reads every account's rows.
- **`UPDATE` and `DELETE` are revoked on `run`, `retrieved_page` and `citation`.** Policies
  alone make a forbidden update return `UPDATE 0`, which reads as success. See ADR-0010.
- **`retrieved_not_cited` sets `security_invoker = true`.** A view otherwise runs as its owner
  and reads past row-level security.
- **`citation`'s foreign key is composite on `(run_id, id)`.** Foreign keys are not subject to
  row-level security, so a plain reference let one account point at another's page row.
- **Child tables find their owner through their parent, not a copied `account_id`.** One place
  records the owner, so two copies cannot disagree.
- **The store tests skip without a database.** Do not make them pass instead: a tenancy suite
  that passes having run nothing reports safety it never checked.
- **`Store` drops to the app role inside every transaction.** Without it, a superuser
  connection string turns row-level security off and every tenancy test passes for the wrong
  reason. There is a test asserting the client is not a superuser; keep it.
- **`Store` has no update method, and must not get one.** The append-only rule is part of the
  API, not only the schema.
- **`Store` uses `SET LOCAL`, inside a transaction.** Outside one it is silently ignored and
  the work runs with no identity; as a session `SET` it would leak the account to the next
  caller borrowing that pooled connection.
- **There are no parsers for assistants' internal JSON, and adding one is not an improvement.**
  Those shapes are undocumented and change without notice. A parser that guesses produces
  evidence that looks real. See `docs/CAPTURE-FORMAT.md`.
- **A cited URL absent from the retrieval set is flagged, not reconciled.** Inventing the
  retrieval to make them agree would be fabricating evidence.
- **The store test files clear only their own accounts.** They share one database; truncating
  the schema made them race.

## Product boundaries — refuse these even if asked

These are in `docs/PRD.md` as well because they matter more than any feature.

- **No astroturfing.** No generated Reddit, Quora or forum comments, no fake reviews, no
  "casually mention your website" scripts.
- **No browser automation against assistant services.** It would give the richest data and it
  breaks their terms and can be cut off without notice. See ADR-0003.
- **No faked freshness.** Never write a future year into content to look recently updated.
- **No guaranteed placement.** Nobody can guarantee an assistant will cite a page.
- **Observed and modelled results are never shown alike.** Every number carries which method
  produced it.

If a task seems to require one of these, stop and say so rather than finding a way.

## How WEFIK builds

This section is the same in every WEFIK product repository. It is the house standard, set by
`wekids`, which is the most mature product in the organisation.

### Stack
- **Front end**: Vite + TypeScript, shipped as an installable PWA.
- **Services**: Node 20+, TypeScript, ES modules.
- **Database**: Postgres (Supabase) where one is needed; row-level security for tenancy.
- **Hosting**: Cloudflare Workers, Pages and R2.
- **Tests**: Vitest for units, Playwright for end-to-end.
- **TypeScript**: `strict`, plus `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.
  Do not weaken these to make code compile. Fix the code.

### Conventions
- Named exports. No default exports.
- `type` over `interface` for unions and aliases; `interface` for object shapes that get
  implemented.
- No `any`, and no `as` cast that discards a real type error. If a cast is unavoidable,
  comment why on the line above.
- Comments explain *why*, never *what*. Code that needs a comment to say what it does should
  be renamed instead.
- A function that cannot do its job returns a typed failure or throws. It does not return a
  plausible-looking default. **Silent fallbacks are the house's least favourite bug.**

### Definition of done
A task is done when all of these hold. Not before.
1. `npm run typecheck` passes with no errors.
2. `npm test` passes, and the new behaviour has tests that would fail without the change.
3. Edge cases and failure paths are tested, not just the happy path.
4. No `TODO` left in code you wrote. Either do it or put it in `docs/TASKS.md`.
5. The README or docs are updated where the change makes them wrong.
6. You have actually run it, not only tested it.

### Honesty rules — these are not negotiable
- **Never report work as complete when it is not.** If tests fail, say so and show the output.
- **Never fabricate a result.** If something could not be verified, say it was not verified.
- **Never mock a result to make a test pass.** A test that asserts a stub is a test that
  asserts nothing.
- If a check cannot run, report it as inconclusive. "Could not tell" and "it is fine" are
  different answers and conflating them makes the product lie.
- If you disagree with a decision in `docs/DECISIONS.md`, say so and argue it. Do not
  silently build it the other way.

### Which skills to use
Invoke these rather than improvising. If one applies, it is not optional.

| When | Skill |
|---|---|
| Before planning any feature | `superpowers:brainstorming`, then `superpowers:writing-plans` |
| Working through an approved plan | `superpowers:executing-plans` |
| Writing any new logic | `superpowers:test-driven-development` |
| A bug whose cause is not obvious | `superpowers:systematic-debugging` |
| Before claiming anything is finished | `superpowers:verification-before-completion` |
| Anything a user will see | `ui-consistency:finding-patterns` → `planning` → `implementing` → `verifying` |
| Reviewing your own diff | `code-review` |
| Touching auth, payments or personal data | `security-review` |

Do not spawn subagents unless a task below says to. Work inline.

### Git
- Branch per task: `claude/<short-topic>`.
- Commit messages say what changed and why, in prose. No bullet-point dumps of file names.
- Do not push to `main` directly once the repository has real code.
- Do not commit `.env`, keys, certificates or credentials. Check before every commit.
