/**
 * The seam. One function; the CLI and the route handler both call it and
 * nothing else imports it.
 *
 * The three phases in order:
 *   A. TypeScript parses and aggregates      (facts you can trust)
 *   B. the model labels rows and writes prose (judgment, never arithmetic)
 *   C. TypeScript joins the labels and sums   (the category totals)
 *
 * `runPipeline` never throws. Every failure downgrades a section and continues.
 */

import {
  allowedFigures,
  buildLabelMap,
  computeFacts,
  rollupByCategory,
  sampleRows,
} from "@/lib/compute";
import { priceFor } from "@/lib/config";
import { deliver } from "@/lib/deliver";
import { infer } from "@/lib/infer";
import { normalize } from "@/lib/normalize";
import { getProfile } from "@/lib/profiles";
import { toMarkdown } from "@/lib/render";
import { unverifiedFigures } from "@/lib/verify";
import type { Cost, RunResult } from "@/lib/types";

export interface RunOptions {
  profileId: string;
  ask?: string;
  deliver: boolean;
}

export interface PipelineOutput {
  result: RunResult;
  markdown: string;
}

export async function runPipeline(
  input: string,
  options: RunOptions,
): Promise<PipelineOutput> {
  const started = Date.now();
  const profile = getProfile(options.profileId);

  // Phase A — deterministic.
  const table = normalize(input, profile);
  const facts = computeFacts(table, profile);
  const sample = sampleRows(table, profile);

  // Phase B — judgment only.
  const inference = await infer({ facts, sample, profile, ask: options.ask });

  // Phase C — deterministic again.
  const labelResult = buildLabelMap(table, inference.brief?.categories ?? [], profile);
  const segments = rollupByCategory(table, labelResult.labels, profile);

  const degraded = [...inference.degraded];
  if (labelResult.unknownIds.length > 0) {
    degraded.push(
      `The model referenced ${labelResult.unknownIds.length} row id(s) that are not in your file; those were ignored.`,
    );
  }
  if (labelResult.rejected.length > 0) {
    const unique = [...new Set(labelResult.rejected)];
    degraded.push(
      `The model invented ${unique.length} category name(s) outside the profile (${unique
        .slice(0, 3)
        .join(", ")}); those rows were filed under "other".`,
    );
  }

  // Check the prose against the figures the model was actually given.
  const allowed = allowedFigures(facts, sample);
  const prose = inference.brief
    ? [
        inference.brief.headline,
        inference.brief.narrative,
        ...inference.brief.attention.flatMap((a) => [a.item, a.why, a.suggested_action]),
        inference.brief.custom_answer?.answer ?? "",
      ].join(" \n ")
    : "";
  const unverified = unverifiedFigures(prose, allowed);
  if (unverified.length > 0) {
    degraded.push(
      `${unverified.length} figure(s) in the written sections are not in the computed facts and are flagged below.`,
    );
  }

  const result: RunResult = {
    profileId: profile.id,
    profileLabel: profile.label,
    facts,
    table: {
      headers: table.headers,
      fields: table.fields,
      delimiter: table.delimiter,
      kind: table.kind,
      dropped: table.dropped,
      hadBom: table.hadBom,
    },
    brief: inference.brief,
    segments,
    coverage: labelResult.coverage,
    unverifiedFigures: unverified,
    delivery: [],
    cost: costOf(inference.usage, inference.model),
    provider: inference.provider,
    model: inference.model,
    degraded,
    ms: Date.now() - started,
  };

  const markdown = toMarkdown(result);
  if (options.deliver) {
    result.delivery = await deliver(result, markdown);
  }
  result.ms = Date.now() - started;

  return { result, markdown };
}

function costOf(
  usage: { input: number; output: number } | null,
  model: string,
): Cost | null {
  if (!usage) return null;
  const price = priceFor(model);
  if (!price) return null;
  const usd =
    (usage.input / 1_000_000) * price.input + (usage.output / 1_000_000) * price.output;
  return {
    inputTokens: usage.input,
    outputTokens: usage.output,
    usd: Math.round(usd * 10_000) / 10_000,
  };
}
