# WeRank — decision record

Decisions already made. **Do not silently build against these.** If you disagree, say so and
argue it; changing one is a deliberate act that updates this file.

---

## ADR-0001 — Crawler readiness ships before anything else
**Status:** accepted, built.

Readiness is the floor. A site AI crawlers cannot read cannot be fixed by any amount of
content strategy, so reporting on content before confirming readiness gives advice that cannot
work. It also has no external dependencies, which is why it was buildable first.

**Consequence:** `packages/readiness` is standalone and sellable on its own.

---

## ADR-0002 — Retrieval crawlers and training crawlers are reported differently
**Status:** accepted, built.

Blocking a crawler that fetches pages to answer a live question removes the site from AI
answers — almost always a mistake, reported as a `blocker`. Blocking a crawler that collects
training data is a legitimate business decision, reported as `advice`.

Most advice on this subject conflates the two and tells owners they have made a mistake when
they have made a choice.

**Consequence:** `crawlers.ts` carries a `purpose` field. Do not merge these categories.

---

## ADR-0003 — No browser automation against assistant services
**Status:** accepted.

Four ways to get retrieval data were considered:

| Option | Fidelity | Verdict |
|---|---|---|
| A — manual capture from the user's own browser | Full | **Accepted** as a labelled manual import |
| B — automated browser against assistant services | Full | **Rejected** |
| C — assistant APIs returning citations | Partial | **Accepted** as the automated engine |
| D — our own fan-out and scoring model | Modelled | **Accepted** for trend tracking, labelled as modelled |

B would make the best demo. It also breaks the terms of services we depend on, risks account
termination, and breaks whenever an internal response shape changes. A subscription business
resting on it is not a business.

**Consequence:** if someone proposes B later, this ADR is the counter-argument. Build A, C and D.

---

## ADR-0004 — Every result carries the method that produced it
**Status:** accepted.

An observed run and a modelled estimate must never look alike in the UI. Presenting a model's
guess as an observation is a correctness failure.

**Consequence:** runs carry their source. Reports label it. This is a test requirement, not a
styling preference.

---

## ADR-0005 — Runs are immutable
**Status:** accepted.

Trend analysis is only worth anything if history is trustworthy. A run is never updated in
place; re-running a prompt creates a new run.

---

## ADR-0006 — No overall score
**Status:** accepted, built.

A single readiness score invites arguing with the number instead of fixing the thing it
summarises, and it compresses a blocker and a nitpick into the same unit.

**Consequence:** reports show counts by severity and a list. Do not add a score.

---

## ADR-0007 — The fetcher obeys robots.txt and leaks no client identity
**Status:** accepted, built.

WeRank audits whether others respect crawler etiquette, so it follows it exactly: the target's
robots.txt governs our own fetching, requests are serialised and spaced per host, and the user
agent is generic.

The identity rule is separate and equally firm: auditing a competitor's site must not announce
who commissioned it. No client name, domain or email in any outbound request.

---

## ADR-0008 — A check that cannot run is inconclusive, not passing
**Status:** accepted, built.

"We could not tell" and "this is fine" are different answers. An audit tool that conflates
them is lying to its user.

**Consequence:** `CheckResult.inconclusive`. A check setting it returns no findings.

---

## ADR-0009 — Immutability means history cannot be rewritten, not that data cannot be withdrawn
**Status:** accepted. **Supersedes nothing; clarifies ADR-0005.**

Enforcing ADR-0005 as "no delete, ever" had a consequence that only appeared when it was tried
against a real database: deleting a project cascades to its runs, so the append-only trigger
refused the cascade and **an account could not delete its own project.** That is unacceptable
both as a product and as a position on somebody's own data.

The distinction that matters is between editing the record and withdrawing it. Changing a run,
or deleting one run out of a series, alters what the record says happened while leaving the
rest standing — that is rewriting history, and it is refused. Deleting a whole project removes
the dataset; nothing is left to be misread.

**Consequence:** `UPDATE` on `run`, `retrieved_page` and `citation` is always refused, as is a
direct `DELETE`. A `DELETE` cascading from the parent project is allowed, distinguished by
`pg_trigger_depth()`, which is 1 for a statement the caller issued and 2 or more for a
foreign-key cascade.

---

## ADR-0010 — Refusals are loud
**Status:** accepted.

Row-level security enforces immutability by making rows invisible to an `UPDATE`, which reports
`UPDATE 0` — success, nothing changed. Application code reading that as success is how a
tampering attempt becomes a silent no-op nobody investigates.

**Consequence:** `UPDATE` and `DELETE` privileges are revoked on the append-only tables so the
database raises a permission error. The policies and the trigger stay as defence in depth. This
is the database-level form of the house rule against silent fallbacks.

---

## ADR-0011 — Identity comes from the request, not from a session setting
**Status:** accepted.

`werank.current_account()` reads the `sub` claim of `request.jwt.claims`, which Supabase sets
per request from a verified token. A session setting is accepted only for roles that are not
client-facing, so a client cannot choose whose rows it reads by setting a variable.

A malformed or absent subject yields null, and every policy requires a match, so the failure
direction is denial. An unparseable token must not become a 500, and must certainly not become
access.
