# Readiness baselines

Output of `packages/readiness` against WEFIK's own live sites. Task T2.

Regenerate with:

```bash
npx tsx packages/readiness/src/cli.ts https://wefik.in
```

## Results, 2026-12-24

| Site | Blockers | Warnings | Advice | Passing |
|---|---|---|---|---|
| `wefik.in` | 0 | 0 | 0 | 5 |
| `wekids.wefik.in` | 0 | 0 | 0 | 5 |

Both sites are clean. All 9 retrieval crawlers are allowed at `/`, both publish a valid
sitemap, both have a title and structured data, and on both the content is present in the HTML
before JavaScript runs.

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
