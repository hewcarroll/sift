/**
 * The only module that talks to a model.
 *
 * Three providers behind one signature, so the pipeline is identical whether a
 * key is present, a local server is running, or nothing is configured at all:
 *
 *   anthropic — Claude via the official SDK, JSON-schema constrained
 *   local     — any OpenAI-compatible endpoint (llama-server, Ollama)
 *   offline   — a keyword fallback. NOT a model, and labelled as such everywhere.
 *
 * `infer` never throws. Every failure becomes a line in `degraded` and the
 * pipeline continues, because a brief with the deterministic half intact is
 * worth far more than an error page.
 */

import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";

import {
  getAnthropicKey,
  getLocalBaseUrl,
  getLocalModel,
  getModel,
  getProvider,
} from "@/lib/config";
import { factsToPromptBlock, normText } from "@/lib/compute";
import { formatMoney } from "@/lib/render";
import { BriefWire, normalizeBrief } from "@/lib/schema";
import type { Profile } from "@/lib/profiles";
import type { BriefLLM, Facts, ProviderId } from "@/lib/types";

export interface InferInput {
  facts: Facts;
  sample: { id: number; text: string }[];
  profile: Profile;
  ask?: string;
}

export interface InferOutput {
  brief: BriefLLM | null;
  degraded: string[];
  usage: { input: number; output: number } | null;
  provider: ProviderId;
  model: string;
  ms: number;
}

const MAX_TOKENS = 8000;
const MAX_TOKENS_RETRY = 16000;

function buildSystem(profile: Profile): string {
  return [
    "You turn a small business's messy operational data into a short brief its owner will actually read.",
    "",
    "Rules that matter more than style:",
    "- Every figure you write MUST appear verbatim in the FACTS block. Totals, averages and percentages are precomputed precisely so you never have to calculate. Never add, subtract, count, average, or divide.",
    "- Assign a category to every id in ROWS, using only ALLOWED CATEGORIES. If nothing fits, use \"other\".",
    "- Never total anything per category. That arithmetic happens after you, in code.",
    "- Write for someone standing on a shop floor, not sitting at a desk.",
    "",
    `Tone: ${profile.tone}`,
    "",
    "What deserves attention in this kind of business:",
    ...profile.attentionRules.map((r) => `- ${r}`),
  ].join("\n");
}

function buildUserBlock(input: InferInput): string {
  const rows = input.sample.map((r) => `${r.id} | ${r.text}`).join("\n");
  return [
    factsToPromptBlock(input.facts, input.profile),
    "",
    "ROWS (id | description) — assign each one a category:",
    rows,
    "",
    input.ask?.trim()
      ? `ASK: ${input.ask.trim()}`
      : "ASK: none (return empty strings for custom_answer)",
  ].join("\n");
}

// ------------------------------------------------------------- anthropic

async function inferAnthropic(input: InferInput): Promise<InferOutput> {
  const started = Date.now();
  const model = getModel();
  const degraded: string[] = [];
  const client = new Anthropic({
    apiKey: getAnthropicKey(),
    timeout: 45_000, // milliseconds in the TS SDK
    maxRetries: 1, // a retry is dead air; degrade instead
  });

  const request = {
    model,
    system: buildSystem(input.profile),
    messages: [{ role: "user" as const, content: buildUserBlock(input) }],
    // Classification plus four sentences: thinking buys nothing but latency.
    thinking: { type: "disabled" as const },
    output_config: {
      format: zodOutputFormat(BriefWire),
      effort: "low" as const,
    },
  };

  const finish = (brief: BriefLLM | null, usage: { input: number; output: number } | null) => ({
    brief,
    degraded,
    usage,
    provider: "anthropic" as ProviderId,
    model,
    ms: Date.now() - started,
  });

  try {
    let res = await client.messages.parse({ ...request, max_tokens: MAX_TOKENS });

    // Check stop_reason BEFORE touching content — a refusal is an HTTP 200.
    if (res.stop_reason === "refusal") {
      degraded.push(
        "The model declined this request, so the written sections were skipped. Every figure below is still computed from your file.",
      );
      return finish(null, usageOf(res));
    }

    if (res.stop_reason === "max_tokens") {
      degraded.push("First attempt ran out of output room; retried with a larger budget.");
      res = await client.messages.parse({ ...request, max_tokens: MAX_TOKENS_RETRY });
    }

    if (!res.parsed_output) {
      degraded.push("Model returned no parseable output on the first attempt; retried once.");
      res = await client.messages.parse({ ...request, max_tokens: MAX_TOKENS });
    }

    if (!res.parsed_output) {
      degraded.push("Model still returned no parseable output. Written sections skipped.");
      return finish(null, usageOf(res));
    }

    return finish(normalizeBrief(res.parsed_output), usageOf(res));
  } catch (error) {
    degraded.push(describeAnthropicError(error));
    return finish(null, null);
  }
}

function usageOf(res: { usage?: { input_tokens?: number; output_tokens?: number } }) {
  if (!res.usage) return null;
  return {
    input: res.usage.input_tokens ?? 0,
    output: res.usage.output_tokens ?? 0,
  };
}

/** Most-specific first: APIConnectionError extends APIError in the TS SDK. */
function describeAnthropicError(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) {
    return "Claude rejected the API key. Check ANTHROPIC_API_KEY. Figures below are unaffected.";
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return "This API key cannot use the selected model. Figures below are unaffected.";
  }
  if (error instanceof Anthropic.NotFoundError) {
    return `Model "${getModel()}" was not found. Check BRIEF_MODEL. Figures below are unaffected.`;
  }
  if (error instanceof Anthropic.RateLimitError) {
    return "Claude is rate-limiting this key right now. Figures below are unaffected.";
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return "Could not reach Claude (network or timeout). Figures below are unaffected.";
  }
  if (error instanceof Anthropic.APIError) {
    return `Claude returned an error: ${error.message}. Figures below are unaffected.`;
  }
  return `Unexpected error during inference: ${
    error instanceof Error ? error.message : String(error)
  }. Figures below are unaffected.`;
}

// ----------------------------------------------------------------- local

async function inferLocal(input: InferInput): Promise<InferOutput> {
  const started = Date.now();
  const model = getLocalModel();
  const degraded: string[] = [];
  const base = getLocalBaseUrl().replace(/\/+$/, "");

  try {
    const format = zodOutputFormat(BriefWire);
    const response = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model,
        max_tokens: MAX_TOKENS,
        messages: [
          { role: "system", content: buildSystem(input.profile) },
          { role: "user", content: buildUserBlock(input) },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { name: "brief", schema: format.schema, strict: true },
        },
      }),
      signal: AbortSignal.timeout(120_000),
    });

    if (!response.ok) {
      degraded.push(
        `Local model endpoint returned ${response.status}. Written sections skipped.`,
      );
      return { brief: null, degraded, usage: null, provider: "local", model, ms: Date.now() - started };
    }

    const body = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const content = body.choices?.[0]?.message?.content ?? "";
    const parsed = BriefWire.safeParse(JSON.parse(content));
    if (!parsed.success) {
      degraded.push("Local model output did not match the schema. Written sections skipped.");
      return { brief: null, degraded, usage: null, provider: "local", model, ms: Date.now() - started };
    }

    return {
      brief: normalizeBrief(parsed.data),
      degraded,
      usage: body.usage
        ? { input: body.usage.prompt_tokens ?? 0, output: body.usage.completion_tokens ?? 0 }
        : null,
      provider: "local",
      model,
      ms: Date.now() - started,
    };
  } catch (error) {
    degraded.push(
      `Could not reach the local model at ${base}: ${
        error instanceof Error ? error.message : String(error)
      }. Figures below are unaffected.`,
    );
    return { brief: null, degraded, usage: null, provider: "local", model, ms: Date.now() - started };
  }
}

// --------------------------------------------------------------- offline

/**
 * Keyword categorizer + templated prose. This is NOT the model and never
 * pretends to be — it exists so the app degrades to something useful instead of
 * an error when nothing is configured. Its prose is assembled from FACTS values
 * directly, so it passes the same figure verification the model's output does.
 */
function inferOffline(input: InferInput): InferOutput {
  const started = Date.now();
  const { facts, profile, sample } = input;

  const categories = sample.map((row) => ({
    row_id: row.id,
    category: classify(row.text, profile),
  }));

  const total = facts.numeric[profile.rollupField];
  const money = total ? formatMoney(total.sum) : null;
  const statuses = facts.frequency.status ?? [];
  const openish = statuses.filter((s) => /open|wait|hold|pending/i.test(s.value));
  const openCount = openish.reduce((a, s) => a + s.count, 0);

  const headline = money
    ? `${facts.rowsParsed} jobs totalling ${money} between ${facts.periodStart ?? "the first record"} and ${facts.periodEnd ?? "the last"}.`
    : `${facts.rowsParsed} records between ${facts.periodStart ?? "the first"} and ${facts.periodEnd ?? "the last"}.`;

  const narrativeParts = [
    `Parsed ${facts.rowsParsed} of ${facts.rowsIn} rows in the file; ${facts.rowsDropped} ${
      facts.rowsDropped === 1 ? "was" : "were"
    } skipped and listed below.`,
  ];
  if (openCount > 0) {
    narrativeParts.push(
      `${openCount} ${openCount === 1 ? "is" : "are"} still open or waiting on parts.`,
    );
  }
  if (facts.quality.length > 0) {
    narrativeParts.push(
      `${facts.quality.length} data-quality ${
        facts.quality.length === 1 ? "problem was" : "problems were"
      } found in the export and ${
        facts.quality.length === 1 ? "is" : "are"
      } itemised below.`,
    );
  }

  const attention: BriefLLM["attention"] = [];
  if (openCount > 0) {
    attention.push({
      severity: "high",
      item: `${openCount} ${openCount === 1 ? "job" : "jobs"} not closed`,
      why: "Open and waiting-on-parts work is cash sitting on the shop floor.",
      suggested_action: "Work the open list oldest-first and call anyone waiting on a part.",
    });
  }
  if (facts.duplicates > 0) {
    attention.push({
      severity: "medium",
      item: `${facts.duplicates} duplicate ${facts.duplicates === 1 ? "row" : "rows"}`,
      why: "The same job appears more than once, which can mean it was billed twice.",
      suggested_action: "Compare the duplicated tickets against the invoices you sent.",
    });
  }
  if (facts.rowsDropped > 0) {
    attention.push({
      severity: "medium",
      item: `${facts.rowsDropped} ${facts.rowsDropped === 1 ? "row" : "rows"} could not be read`,
      why: "Anything unreadable is missing from every total on this page.",
      suggested_action: "Open the listed source lines and confirm nothing real was lost.",
    });
  }

  return {
    brief: {
      headline,
      narrative: narrativeParts.join(" "),
      categories,
      attention,
      custom_answer: null,
    },
    degraded: [
      "No model is configured, so categories came from keyword matching and the summary is templated. Set ANTHROPIC_API_KEY for the real thing. Every figure on this page is computed from your file either way.",
    ],
    usage: null,
    provider: "offline",
    model: "keyword-fallback",
    ms: Date.now() - started,
  };
}

function classify(text: string, profile: Profile): string {
  const haystack = normText(text);
  let best = "other";
  let bestScore = 0;
  for (const category of profile.categories) {
    const hints = profile.categoryHints[category] ?? [];
    let score = 0;
    for (const hint of hints) {
      if (haystack.includes(normText(hint))) score++;
    }
    if (score > bestScore) {
      bestScore = score;
      best = category;
    }
  }
  return best;
}

// ------------------------------------------------------------------ seam

export async function infer(input: InferInput): Promise<InferOutput> {
  const provider = getProvider();
  if (provider === "anthropic") return inferAnthropic(input);
  if (provider === "local") return inferLocal(input);
  return inferOffline(input);
}
