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
