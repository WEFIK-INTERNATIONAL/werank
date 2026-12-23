# WeRank — Product specification

Status: draft for review. Nothing here is built.

## 1. The unit of work

A **prompt** is a question a real customer would ask. A **run** is one execution of that
prompt against one assistant at one point in time. A run yields:

- the fan-out queries the assistant issued
- every URL retrieved
- every URL cited in the final answer
- the answer text
- derived: retrieved-but-not-cited, and the position and framing of each citation

A **project** is a brand, its domain, its competitors, and a set of prompts.

Runs are immutable. The same prompt tomorrow is a new run. Comparing runs over time is the
whole value of tracking.

## 2. Features

### Crawler readiness (ships first)
Fully self-contained, needs no assistant data, and is the precondition for everything else.

- `robots.txt`: present, parseable, and which crawlers it allows or blocks. Explicitly report
  on the known AI crawler user-agents, and flag any that are blocked.
- Sitemap: present, referenced from `robots.txt`, valid, and actually reachable.
- Rendering: does the page's main content exist in the HTML, or only after JavaScript runs?
- Structure: headings, title, meta description, structured data where relevant.
- Answer-shaped content: does a page that should answer a question actually answer it near
  the top, in a form that can be extracted?

### Answer teardown
Per prompt: fan-out queries, retrieved pages, cited pages, dropped pages. Your pages
highlighted. Competitors highlighted.

### Pattern analysis
Across a project's prompts: which domains win most often, which formats win (comparison
table, listicle, forum thread, documentation, review page), average citation count, how often
any brand's own site is cited versus a third party.

### Gap finder
Two inputs, one output:
- Fan-out queries from runs, where the project has no page addressing them.
- Google Search Console export: queries with impressions and a poor click-through or a
  middling position, where no page targets the query. This is Reel 13's method, automated —
  upload the CSV rather than paste it into a chat.

### Action list
Ranked by estimated impact over effort. Three action kinds, kept distinct because they need
different work from different people:
- **Get listed**: a third-party page that already wins; the action is to be included on it.
- **Build a page**: a query cluster with no page; the action is a page, with a brief.
- **Fix a page**: a page that was retrieved and dropped; the action is why, and what to change.

### Tracking
Re-run a project's prompts on a schedule. Show movement: newly cited, lost citations, new
competitors appearing.

## 3. What WeRank will not do

- **No astroturfing.** No generated comments for Reddit, Quora or forums, no fake reviews, no
  sockpuppets, no "casually mention your website" scripts. The source material suggests this;
  the product declines it. It violates those platforms' rules, it is detectable, and the
  reputational downside lands on the client's domain permanently.
- **No scraped content generation.** WeRank produces a brief for a page. It does not spin
  a competitor's page into a new one.
- **No guaranteed placement.** Nobody can guarantee an assistant will cite a page. Any claim
  of "guaranteed #1" — the exact phrasing in Reel 1's caption — is a lie, and WEFIK does not
  sell it.
- **No faked dates.** Reel 1 suggests stuffing next year's number into content to look fresh.
  Writing "2027" into a page that was not updated in 2027 is a dated lie that readers and
  ranking systems both catch. WeRank flags genuinely stale content instead.

These are product boundaries, stated here so that a sales conversation cannot quietly cross
them.

## 4. Reporting

- A project dashboard for ongoing use.
- An exportable report for clients and for WEFIK's own pitches: where the brand stands,
  what wins today, and the ranked action list. This export is a sales asset in its own right
  and should be good enough to send unedited.

## 5. Pricing

Two shapes, and they should be tested against each other:
- **Audit**: a one-off report for a domain and a prompt set. A WEFIK service deliverable.
- **Subscription**: a tracked project with scheduled re-runs.

Cost per run is dominated by data acquisition. Price cannot be set until that is settled —
see the architecture. Do not publish a price before then.

## 6. Success criteria for v1

- Crawler readiness runs on any public domain and produces a report a non-technical owner can
  act on.
- Answer teardown reproduces, automatically, what Reel 14's manual network-tab method
  produces by hand — and on more than one prompt at a time.
- The action list is specific enough that a writer can start from it without asking
  questions.
- Used on WEFIK's own domains first, and it changes something we do.
