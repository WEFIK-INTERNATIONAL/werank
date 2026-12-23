# WeRank — Roadmap

WeRank has no external approval blockers. It can start immediately. That is the main argument
for building it first.

## Milestone 1 — Crawler readiness, standalone

Useful on its own, sellable on its own, needs no assistant data at all.

- [ ] Fetch and parse `robots.txt`; report per AI crawler user-agent, flag blocks.
- [ ] Sitemap discovery, validation, reachability.
- [ ] Render check: main content present without JavaScript?
- [ ] Structure check: title, headings, meta, structured data.
- [ ] A report a non-technical business owner can act on.
- [ ] Polite-crawler behaviour: robots respected, per-host rate limits, generic client string
      carrying no client identity.

**Exit:** run it on all of WEFIK's own domains and fix what it finds.

## Milestone 2 — The gap finder

Reel 13's method, automated.

- [ ] Google Search Console CSV upload and parse.
- [ ] Map queries to existing pages on the domain.
- [ ] Surface queries with impressions and no targeting page.
- [ ] Cluster related queries into page-sized briefs.

**Exit:** produces a content plan for a WEFIK product site that we actually use.

## Milestone 3 — Answer teardown, manual import

- [ ] Project and prompt model. Immutable runs.
- [ ] Manual JSON import (option A), clearly labelled as an observed run.
- [ ] Extract fan-out queries, retrieved, cited, dropped.
- [ ] Teardown view, with the project's own and competitors' pages highlighted.

**Exit:** reproduces Reel 14's manual method as a saved, shareable, re-readable artifact.

## Milestone 4 — Automated runs

- [ ] Option C adapter: assistant APIs with search, returning citations.
- [ ] Method labelling throughout the UI.
- [ ] Cost-per-run tracking.
- [ ] Scheduled re-runs for tracked projects.
- [ ] Movement view: newly cited, lost, new competitors.

## Milestone 5 — Analysis and actions

- [ ] Pattern analysis across a project's runs: winning domains, winning formats.
- [ ] Ranked action list, split into get-listed / build-a-page / fix-a-page.
- [ ] Page briefs good enough for a writer to start from unassisted.
- [ ] Client-ready export.

**Exit:** WEFIK uses the export in a real pitch without editing it.

## Milestone 6 — Option D, owned retrieval

- [ ] Fan-out generation and candidate scoring against a search API.
- [ ] Labelled unambiguously as modelled, never as observed.
- [ ] Cost comparison against option C.

## Never

Browser automation against assistant services (option B). Generated forum or review comments.
Fake freshness dates. Guaranteed-placement claims. These are written into the spec as product
boundaries and this roadmap does not contain a milestone that walks them back.
