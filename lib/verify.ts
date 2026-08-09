/**
 * Check the model's prose against the figures it was actually given.
 *
 * The pipeline already guarantees the model never computes a number. This is
 * the guard that proves it: pull every figure out of the generated text and
 * assert each one appears in the facts the model was handed. Anything else is
 * a number it invented, and gets badged in the UI rather than quietly shipped.
 *
 * Deliberately conservative — it would rather flag a harmless figure than miss
 * a fabricated one. A false positive costs a badge; a false negative costs the
 * client's trust in every number on the page.
 */

import { canonicalFigure } from "@/lib/compute";

/** Matches $1,234.00 · 1,234 · 12% · 47 · 3.5 */
const FIGURE_RE = /\$?\d[\d,]*(?:\.\d+)?%?/g;

export function extractFigures(prose: string): string[] {
  if (!prose) return [];
  return [...prose.matchAll(FIGURE_RE)].map((m) => m[0]);
}

/** Figures present in the prose but absent from the allowed set, deduplicated. */
export function unverifiedFigures(prose: string, allowed: Set<string>): string[] {
  const out = new Set<string>();
  for (const figure of extractFigures(prose)) {
    if (!allowed.has(canonicalFigure(figure))) out.add(figure);
  }
  return [...out];
}
