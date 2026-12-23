# WeRank — Architecture

Draft.

## Data acquisition

**This is the central problem. Read this section before scoping anything else.**

There is no official, supported, stable API that reports which pages an assistant retrieved
and cited for a given answer. Every available approach is a trade-off, and the product's
viability rests on which we choose.

| Option | How | Gives us | Problems |
|---|---|---|---|
| **A. Manual paste** | User copies the raw JSON from their own browser's network tab, as in Reel 14, and uploads it | Full fidelity: fan-out queries, retrieved, cited, dropped | Not automatable. One prompt at a time. Fine as a v1 input, not as a product. |
| **B. Browser automation** | Drive a logged-in session, capture the network responses | Same fidelity, automated | Against the terms of service of the assistants. Account bans. Breaks whenever the internal response shape changes — which is whenever they like. **Not a foundation we can sell.** |
| **C. Official APIs with search tools** | Call assistant APIs that expose web search and return citations | Supported, stable, billable | Returns citations, generally not the full retrieved-and-dropped set or the raw fan-out. Less insight, far more reliable. |
| **D. Our own retrieval model** | Run the fan-out ourselves against a search API, score candidate pages | Fully owned, stable, explainable | It is a model of what an assistant would do, not an observation of what it did. Must be presented as such. |

### Recommendation

**Start with A as an input and C as the engine; build D as the tracking layer; do not build
B.**

- **A** lets a consultant get full-fidelity insight today for a high-value audit. It is a
  feature, labelled as a manual import, not a hidden mechanism.
- **C** gives automated, repeatable, legal runs. Less rich, but it is what a subscription can
  honestly be built on.
- **D** gives trend tracking at a cost we control, and is honest if we label it a model.
- **B** would make the richest demo and is a business built on something that can be
  terminated without notice, and on breaking the terms of a service we depend on. The demo
  is not worth it. **If someone proposes shipping B later, this paragraph is the
  counter-argument.**

Whatever we ship, the UI must be explicit about which method produced a given run. A
modelled result and an observed result must never look alike.

## Shape

```
         ┌──────────────────────────────────┐
         │          WeRank app              │
         │  projects, prompts, reports       │
         └───────────────┬──────────────────┘
                         │
         ┌───────────────┼───────────────────┐
         ▼               ▼                   ▼
 ┌───────────────┐ ┌──────────────┐ ┌──────────────────┐
 │   crawler     │ │  run engine  │ │   GSC importer   │
 │   readiness   │ │ (A/C/D srcs) │ │  (CSV upload)    │
 │   checker     │ └──────┬───────┘ └────────┬─────────┘
 └───────┬───────┘        │                  │
         └────────────────┼──────────────────┘
                          ▼
                ┌───────────────────┐
                │     Postgres      │
                │ projects, runs,   │
                │ pages, actions    │
                └───────────────────┘
```

## Stack

| Layer | Choice | Why |
|---|---|---|
| App | Vite + TypeScript | Matches `wekids`. |
| API and jobs | Node 20+, TypeScript | |
| Database | Postgres (Supabase) | Runs are append-only and time-series-ish; Postgres is fine. |
| Fetching and rendering | Headless Chromium (already in the WEFIK toolchain) | Needed for the render check — does content exist without JS. |
| Analysis | Claude | Pattern synthesis across runs, action-list generation, page briefs. |
| Scheduling | Durable queue | Tracked projects re-run on a schedule. |
| Hosting | Cloudflare Workers + Pages | Matches `wekids`. |
| Tests | Playwright + unit | Matches `wekids`. |

## Things that need care

1. **Runs are immutable.** Never update a run in place. Trend analysis depends on history
   being trustworthy.

2. **Be a polite crawler.** WeRank fetches other people's sites. Respect `robots.txt`,
   identify with a generic client string that carries no client's name or details, rate-limit
   per host, cache aggressively. A tool that audits crawler etiquette must not violate it.

3. **Never leak client identity outbound.** When checking a competitor's site or calling a
   third-party API, the request must not carry the client's name, domain or any contact
   detail. Project data stays in our database.

4. **Cost per run must be visible from day one.** Search API calls plus model tokens plus page
   fetches. Track it per run; it is the input to pricing and the thing that makes or breaks
   the subscription.

5. **Label the method.** Every number in the UI carries whether it came from an observed run
   (A), an API run (C), or a model (D). This is a correctness requirement, not a nicety.

## Repository layout (planned)

```
app/            Dashboard, reports, project management
api/            API, run engine, schedulers
packages/
  readiness/    robots.txt, sitemap, render and structure checks
  runs/         Run engine and the A/C/D source adapters
  gsc/          Search Console CSV import and gap analysis
  analysis/     Pattern synthesis, action list, page briefs
  db/
tests/
docs/
brand/
```

## Open questions

1. Which search API for option D, and at what cost per query?
2. Does the manual-import path (A) ship in v1 as a consultant tool, or is it internal-only
   until the automated path proves itself?
3. How many prompts make a meaningful project? Guess: 20–50. Needs testing — it drives cost
   per customer directly.
