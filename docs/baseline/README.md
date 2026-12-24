# Readiness baselines

Output of `packages/readiness` against WEFIK's own live sites. Task T2.

Regenerate with:

```bash
npx tsx packages/readiness/src/cli.ts https://wefik.in
```

## Results, 2026-12-24

Twenty pages sampled per site, home page included.

| Site | Blockers | Warnings | Advice | Passing |
|---|---|---|---|---|
| `wefik.in` | 0 | 0 | 1 | 5 |
| `wekids.wefik.in` | 0 | 0 | 2 | 5 |

**No blockers on either site.** All 9 retrieval crawlers are allowed at `/`, both publish a
valid sitemap, every sampled page has a title, and on both the content is in the HTML before
JavaScript runs.

### What is worth doing

**WeKids: three pages carry no structured data at all** — `get.html`, `privacy.html` and
`credits.html`. The home page declares `SoftwareApplication`, so the gap is on the secondary
pages. `get.html` is the install page, which is the one an assistant would cite when asked
where to get the app, so that is the one to fix first.

Heading levels skip a step on `wefik.in/contact` and on `wekids.wefik.in/welcome.html`. Advice
rather than a warning: it costs a little structure, not retrieval.

Neither of these would have been found by checking home pages alone. That is the argument for
sampling.

Worth noting rather than fixing: `wefik.in` declares its sitemap at `www.wefik.in/sitemap.xml`
and the apex redirects there. That resolved correctly, but it means the apex and `www` are not
interchangeable for crawlers; it is worth confirming the canonical host is the one you want
cited.

On WeKids, 62% of the rendered word count is present before scripts run. That passes the 50%
threshold, but a third of the text arriving via JavaScript is worth knowing about for a site
whose job is to be found.

## Caveat on the rendering figures

These runs were made from a sandbox whose network allowed only WEFIK's own hosts. Chromium's
requests to third-party subresources — Google Tag Manager and the Sanity CDN — were refused.

Those are scripts and images rather than body text, so the comparison is still meaningful, but
**the rendered word counts are a floor rather than an exact figure.** Re-run from an
unrestricted network before quoting these numbers to anyone.


## Content gaps

`gap-wefik.in.md` is the output of `packages/gsc` against `wefik.in`, reading all 100 pages.

**The export behind it is synthetic.** `sample-export-SYNTHETIC.csv` is twenty invented
queries with invented impressions, written to exercise the tool. The numbers in that file are
not real Search Console data and no decision should rest on them. It exists so the CLI can be
run without waiting for a real export, and as a fixture for the column parser.

Replace it with a real export — Search Console, Performance, Queries tab, Export — and run:

```bash
npx tsx packages/gsc/src/cli.ts your-export.csv wefik.in
```


## Answer teardown

`sample-capture-SYNTHETIC.json` is an **invented** capture in the envelope from
`../CAPTURE-FORMAT.md`. Nobody has run a real session through this yet; the prompt, the URLs
and the fan-out queries were written to exercise the code, and no conclusion should be drawn
from them.

```bash
npx tsx packages/teardown/src/cli.ts docs/baseline/sample-capture-SYNTHETIC.json --domain wefik.in
```

It reports **read and dropped**: both WEFIK pages were retrieved, neither was cited, and a
competitor and a directory were cited instead. That is the shape of finding the product exists
to surface — but on invented data, so it demonstrates the tool rather than telling you anything
about `wefik.in`.
