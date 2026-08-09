# sift

**Messy export in, structured brief out, delivered.** Drop in the CSV a small business
actually has — inconsistent dates, money typed six different ways, duplicate rows, a
stray byte-order mark — and get back an operations brief posted to a webhook or emailed.
Every figure is computed in TypeScript. The model only assigns categories, decides what
needs a human, and writes the prose.

> **It is not an "AI analyst".** The language model in this pipeline never adds, counts,
> averages, or divides. It is handed precomputed facts and asked for judgment. Its prose
> is then checked back against those facts, and any figure it invented is flagged on the
> page rather than quietly shipped. That check is the point of the project.

## Why it is built this way

LLMs are unreliable at arithmetic and good at judgment, so the work is split along that
line and the seam is visible in the code:

```
A. TypeScript   parse → coerce → aggregate            facts you can trust
                     ↓  FACTS block + sampled rows with stable ids
B. the model    one call, JSON-schema constrained     labels + prose, never a number
                     ↓  row_id → category
C. TypeScript   left-join the labels → sum per category
```

Categorising and then totalling *looks* like it needs two round trips. It does not — it
needs three phases and one call. The model assigns labels; the totals are ours.

## Stack

| Concern | Choice |
| --- | --- |
| App | Next.js 16 (App Router), React 19, TypeScript strict |
| Styling | Tailwind v4, tokens in `app/globals.css` under `@theme` (no config file) |
| Model | `claude-sonnet-5` via `@anthropic-ai/sdk`, structured outputs |
| Schema | Zod → `zodOutputFormat()` → JSON Schema, plus client-side coercion |
| Delivery | Slack-compatible webhook + Resend email, plain `fetch` |
| Tests | Plain assertions in `scripts/test-logic.ts`, zero API calls |

## Quick start

Runs with **no environment variables at all**. Nothing to configure to see it work.

```bash
npm install
npm run test:logic                              # 92 assertions, no network
npm run brief -- fixtures/messy-jobs.csv        # prints a full brief to stdout
npm run dev                                     # http://localhost:3000
```

Upload `fixtures/messy-jobs.csv` on the page, then open `/sink` to read the payload the
delivery step actually posted.

To use the real model:

```bash
echo 'ANTHROPIC_API_KEY=sk-ant-...' > .env.local
npm run dev
```

## What the fixture is hiding

`fixtures/messy-jobs.csv` is a deliberately hostile export. `sift` reports each defect
rather than silently coping:

| Defect | Handling |
| --- | --- |
| UTF-8 BOM | Stripped, and reported — Excel adds it on every CSV save |
| `1/3/25`, `2025-01-07`, `Jan 12 2025`, `3-Feb-25` | All parsed; ambiguous ones counted and disclosed |
| `$1,234.00`, `(45.00)`, `1,100.50`, blank | Accounting negatives handled; unparseable cells excluded and counted |
| Same job, different ticket number | Flagged as a duplicate — identity columns are excluded from the match |
| `Closed` / `closed` / `CLOSED` | Folded for counting, and the inconsistency is reported |
| Blank and short rows | Dropped with a stated reason and a source line number |

## How it actually works, honestly

- **Sampling.** Rows are deduplicated by normalised description before the call, so one
  representative per distinct text is sent. Labels then propagate to identical rows by
  construction. The brief reports how many rows were labelled directly, how many by
  propagation, and how many fell through to `other`.
- **Untrusted output.** The wire schema is deliberately permissive — every field a plain
  string. `zodOutputFormat` demotes `z.enum` to a description hint rather than a real
  JSON-Schema `enum`, so the decoder does not enforce it and a strict schema would throw
  on a near-miss instead of correcting it. Unknown categories, unknown row ids, and bad
  severities are coerced in `lib/schema.ts`, never thrown.
- **Figure verification.** `lib/verify.ts` extracts every number from the generated prose
  and asserts it appears in the facts the model was given. It is deliberately
  conservative: a false positive costs a badge, a false negative costs the client's trust
  in every number on the page.
- **Nothing throws.** `runPipeline`, `infer`, and `deliver` all degrade instead of
  failing. Losing the model costs you the prose, not the brief.
- **The offline path is not a model.** With no key configured, categories come from
  keyword matching and the summary is templated. It is labelled as such on the page, in
  the CLI, and in the delivered payload.

## Configuration

Every variable is optional. Absent means the feature reports `skipped`, never fails.

| Variable | Effect |
| --- | --- |
| `ANTHROPIC_API_KEY` | Enables the real model. Without it, the keyword fallback runs. |
| `BRIEF_MODEL` | Override the model (default `claude-sonnet-5`). |
| `BRIEF_PROVIDER` | Force `anthropic`, `local`, or `offline`. |
| `BRIEF_LOCAL_BASE_URL` | An OpenAI-compatible endpoint (llama-server, Ollama). |
| `BRIEF_WEBHOOK_URL` | Where to POST the brief. Slack-compatible payload. |
| `RESEND_API_KEY` + `BRIEF_EMAIL_TO` | Email the brief. |

The default Resend sender (`onboarding@resend.dev`) needs no domain verification but
**only delivers to the Resend account owner's own address**.

## Status

**Done and verified on this machine:**

- The deterministic core — parsing, coercion, aggregation, duplicate detection, quality
  reporting, the label join, and the category rollup. 92 assertions, including negative
  controls: the figure verifier is tested to *flag* a fabricated number and to *stay
  silent* on honest ones, and the label join is tested against deliberately hostile model
  output (unknown ids, invented categories, duplicate entries).
- The web UI, the CLI, the built-in receiver, and delivery — including the failure path
  (a webhook pointed at a dead port reports `failed` while the brief still generates).
- `npm run build`, `npm run lint`, and `npm run typecheck` all clean with zero env vars.

**Built but NOT runtime-verified:**

- **The Anthropic call path has never been executed.** It was written against the current
  SDK and typechecks, but no API key was available, so it has not made a single live
  request. Treat `lib/infer.ts`'s `inferAnthropic` as unproven until it has run once.
- The local (OpenAI-compatible) provider, for the same reason.
- Email delivery — the code path is exercised, but no Resend account was configured.

**Deliberately not built**, with what each would cost:

- Delivery retries and backoff (~15 lines; one attempt is enough to demo, not enough for
  production).
- Rate limiting and an access code on the deployed route (~1 hour). Until then, deploy
  **without** `ANTHROPIC_API_KEY` so a public URL cannot spend your money.
- Persistent run history. `runs.jsonl` is written by the CLI only — a serverless
  filesystem is read-only outside `/tmp`, and `/tmp` does not survive.
- Scheduled runs, multi-tenant isolation, and auth.

## Layout

```
app/
  page.tsx              # the one screen
  api/run/route.ts      # POST → runPipeline
  api/sink/route.ts     # the built-in webhook receiver
  sink/page.tsx         # what the receiver got
lib/
  normalize.ts          # BOM, delimiter sniffing, fuzzy headers, coercion, dedupe
  compute.ts            # every number in the brief is produced here
  infer.ts              # the ONLY module that talks to a model
  schema.ts             # the wire contract + coercion of untrusted output
  verify.ts             # does the prose only cite figures we gave it?
  deliver.ts            # webhook + email + built-in receiver; never throws
  pipeline.ts           # the seam the CLI and the route both call
scripts/
  run.ts                # CLI
  test-logic.ts         # 92 assertions, no network
```
