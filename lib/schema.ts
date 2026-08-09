/**
 * The contract with the model.
 *
 * Two schemas on purpose:
 *
 *   BriefWire  — permissive. Every field a plain string, no enums, no bounds.
 *                This is what constrained decoding is asked to produce.
 *   BriefLLM   — strict (in types.ts). What the rest of the app is allowed to see.
 *
 * The split exists because the SDK's zodOutputFormat demotes `z.enum` to a
 * description hint rather than a real JSON-Schema enum, so the decoder does NOT
 * enforce it. A strict schema here would therefore throw on a near-miss value
 * instead of correcting it. Model output is untrusted input: validate and
 * coerce it, the same as anything else arriving from outside the process.
 */

import { z } from "zod";

import type { BriefLLM } from "@/lib/types";

export const BriefWire = z.object({
  headline: z
    .string()
    .describe(
      "One sentence a busy owner reads first. Under 140 characters. Cite ONLY figures that appear verbatim in FACTS.",
    ),
  narrative: z
    .string()
    .describe(
      "Two to four sentences of plain-English context. Every number must appear verbatim in FACTS. Do not calculate anything.",
    ),
  categories: z
    .array(
      z.object({
        row_id: z
          .number()
          .describe("Must be one of the ids listed in ROWS. Do not invent ids."),
        category: z
          .string()
          .describe("Exactly one name from ALLOWED CATEGORIES, lowercase."),
      }),
    )
    .describe(
      "One entry for every id in ROWS. Do not total, count, or sum anything — that is computed downstream.",
    ),
  attention: z
    .array(
      z.object({
        severity: z.string().describe('Exactly "high", "medium", or "low".'),
        item: z.string().describe("What the issue is, in a few words."),
        why: z.string().describe("Why it matters to this business."),
        suggested_action: z.string().describe("The concrete next step."),
      }),
    )
    .describe("Two to five items, most urgent first."),
  custom_answer: z
    .object({
      question: z
        .string()
        .describe("Echo of the user's ASK, or an empty string if none was given."),
      answer: z
        .string()
        .describe(
          "Answer to the ASK using only the supplied data, or an empty string if no ASK was given.",
        ),
    })
    .describe(
      "Answer to the user's extra ASK. If no ASK was supplied, return empty strings for both fields.",
    ),
});

export type BriefWire = z.infer<typeof BriefWire>;

const SEVERITIES = new Set(["high", "medium", "low"]);

/** Coerce a wire response into the strict shape. Never throws. */
export function normalizeBrief(wire: BriefWire): BriefLLM {
  return {
    headline: String(wire.headline ?? "").trim(),
    narrative: String(wire.narrative ?? "").trim(),
    categories: Array.isArray(wire.categories)
      ? wire.categories
          .filter((c) => c && Number.isFinite(Number(c.row_id)))
          .map((c) => ({
            row_id: Number(c.row_id),
            category: String(c.category ?? "").trim().toLowerCase(),
          }))
      : [],
    attention: Array.isArray(wire.attention)
      ? wire.attention.map((a) => {
          const raw = String(a.severity ?? "").trim().toLowerCase();
          const severity = SEVERITIES.has(raw)
            ? (raw as "high" | "medium" | "low")
            : "medium";
          return {
            severity,
            item: String(a.item ?? "").trim(),
            why: String(a.why ?? "").trim(),
            suggested_action: String(a.suggested_action ?? "").trim(),
          };
        })
      : [],
    custom_answer:
      wire.custom_answer && String(wire.custom_answer.answer ?? "").trim()
        ? {
            question: String(wire.custom_answer.question ?? "").trim(),
            answer: String(wire.custom_answer.answer ?? "").trim(),
          }
        : null,
  };
}
