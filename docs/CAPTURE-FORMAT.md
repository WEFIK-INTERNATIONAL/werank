# Capture format

WeRank does not drive a browser against an assistant ([ADR-0003](DECISIONS.md)). Retrieval data
arrives as a file you produce from your own session, in the envelope below.

There are deliberately **no parsers for the internal JSON of particular assistants.** Those
shapes are undocumented, differ between accounts, and change without notice. A parser written
for a shape nobody here has seen would be guessing, and a parser that guesses produces evidence
that looks real. Convert your export to this envelope instead.

## The envelope

```json
{
  "werankCapture": 1,
  "assistant": "chatgpt",
  "capturedAt": "2026-12-24T10:00:00.000Z",
  "prompt": "best web agency in kolkata",
  "answerText": "The full text of the answer, as shown.",
  "fanoutQueries": ["web agency kolkata", "top web designers kolkata"],
  "retrieved": [
    { "url": "https://wefik.in/", "position": 1 },
    { "url": "https://rival.example/pricing", "position": 2 }
  ],
  "cited": ["https://rival.example/pricing"]
}
```

| Field | Required | Notes |
|---|---|---|
| `werankCapture` | yes | Must be `1`. An unknown version is refused rather than guessed at. |
| `prompt` | yes | What you asked. Must not be blank. |
| `assistant` | no | Free text. Defaults to `unknown`. |
| `capturedAt` | no | ISO 8601. |
| `answerText` | no | Absent means you did not capture it, which is a fact, not an empty answer. |
| `fanoutQueries` | no | The queries the assistant ran. Often the most useful field in the file. |
| `retrieved` | — | Absolute `http`/`https` URLs. `position` is a whole number from 1. |
| `cited` | — | Absolute URLs. |

At least one of `retrieved` or `cited` must have an entry. A capture with neither has nothing
to analyse, and storing it would assert that an assistant retrieved nothing — a claim, rather
than the absence of one.

## What is accepted that you might not expect

**A cited URL that is not in `retrieved`.** Captures often miss part of an exchange. WeRank
keeps it and flags it, because inventing the missing retrieval to make the two agree would be
fabricating evidence.

**A retrieved page with no `position`.** Not every capture exposes ordering.

**The same URL twice in `retrieved`.** Counted once. One URL is one page.

## What is refused

Every problem is reported at once, with the path to it, so one round trip tells you everything
to fix:

```
  prompt — required, and must be a non-empty string
  retrieved[1].url — must be an absolute http or https URL
  cited[0] — must be an absolute http or https URL
```

A capture is imported **whole or not at all**. If it is refused, nothing was written and there
is nothing half-finished to clean up.

## Using it

```bash
# validate and read the teardown, touching no database
npx tsx packages/teardown/src/cli.ts capture.json --domain wefik.in

# store it as an observed run
DATABASE_URL=postgresql://... npx tsx packages/teardown/src/cli.ts capture.json \
  --domain wefik.in --import --account <uuid> --prompt <uuid>
```
