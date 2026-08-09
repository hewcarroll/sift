/**
 * Every number in the brief is computed here, in TypeScript, from the parsed
 * table. The model is never asked to add, count, average, or divide — it only
 * assigns labels and writes prose. This module is the reason the figures on
 * screen are correct rather than plausible.
 *
 * Pure and deterministic: same table in, same facts out.
 */

import type {
  Facts,
  FrequencyEntry,
  NumericSummary,
  ParsedTable,
  QualityIssue,
  Segment,
} from "@/lib/types";
import type { Profile } from "@/lib/profiles";

const OTHER = "other";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function summarize(values: number[], unparseable: number): NumericSummary {
  if (values.length === 0) {
    return { sum: 0, mean: 0, median: 0, min: 0, max: 0, n: 0, unparseable };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return {
    sum: round2(sum),
    mean: round2(sum / sorted.length),
    median: round2(median),
    min: round2(sorted[0]),
    max: round2(sorted[sorted.length - 1]),
    n: sorted.length,
    unparseable,
  };
}

/** Grouping key for free text: case-, space-, and punctuation-insensitive. */
export function normText(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function computeFacts(table: ParsedTable, profile: Profile): Facts {
  const rowsParsed = table.rows.length;

  const numeric: Record<string, NumericSummary> = {};
  for (const field of profile.moneyFields) {
    if (!table.fields[field]) continue;
    const values: number[] = [];
    let unparseable = 0;
    for (const row of table.rows) {
      const v = row.num[field];
      if (v === null || v === undefined) {
        const rawHeader = table.fields[field];
        const rawValue = (row.raw[rawHeader] ?? "").trim();
        if (rawValue !== "") unparseable++;
        continue;
      }
      values.push(v);
    }
    numeric[field] = summarize(values, unparseable);
  }

  const frequency: Record<string, FrequencyEntry[]> = {};
  for (const field of profile.frequencyFields) {
    if (!table.fields[field]) continue;
    const counts = new Map<string, number>();
    for (const row of table.rows) {
      const value = (row.text[field] ?? "").trim();
      if (!value) continue;
      // Fold casing/whitespace so "closed" and "CLOSED " are one bucket.
      const key = value.toLowerCase().replace(/\s+/g, " ");
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    frequency[field] = [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 10)
      .map(([value, count]) => ({
        value,
        count,
        share: rowsParsed > 0 ? Math.round((count / rowsParsed) * 1000) / 10 : 0,
      }));
  }

  let periodStart: string | null = null;
  let periodEnd: string | null = null;
  for (const field of profile.dateFields) {
    for (const row of table.rows) {
      const d = row.date[field];
      if (!d) continue;
      if (periodStart === null || d < periodStart) periodStart = d;
      if (periodEnd === null || d > periodEnd) periodEnd = d;
    }
  }

  return {
    rowsIn: table.rowsIn,
    rowsParsed,
    rowsDropped: table.dropped.length,
    duplicates: table.duplicates.length,
    periodStart,
    periodEnd,
    numeric,
    frequency,
    quality: computeQuality(table, profile, numeric),
  };
}

function computeQuality(
  table: ParsedTable,
  profile: Profile,
  numeric: Record<string, NumericSummary>,
): QualityIssue[] {
  const issues: QualityIssue[] = [];

  if (table.hadBom) {
    issues.push({
      issue: "File began with a UTF-8 byte-order mark",
      count: 1,
      example: "the first header would otherwise read ﻿" + (table.headers[0] ?? ""),
      fix: "Stripped on read. Excel adds this when saving as CSV; harmless once handled.",
    });
  }

  if (table.duplicates.length > 0) {
    const first = table.rows.find((r) => r.id === table.duplicates[0]);
    const desc = first?.text[profile.textField] ?? "";
    issues.push({
      issue: "Exact duplicate rows",
      count: table.duplicates.length,
      example: desc ? `row ${table.duplicates[0]}: "${desc}"` : `row ${table.duplicates[0]}`,
      fix: "Every copy is included in the totals above, so a duplicate inflates them. Worth checking whether the job was billed twice.",
    });
  }

  if (table.dropped.length > 0) {
    const byReason = new Map<string, number>();
    for (const d of table.dropped) {
      const key = d.reason.replace(/\d+/g, "N");
      byReason.set(key, (byReason.get(key) ?? 0) + 1);
    }
    for (const [reason, count] of byReason) {
      const sample = table.dropped.find((d) => d.reason.replace(/\d+/g, "N") === reason);
      issues.push({
        issue: `Rows skipped — ${reason}`,
        count,
        example: sample ? `source line ${sample.line}` : "",
        fix: "Excluded from every figure. Open those lines in the source file to confirm nothing real was lost.",
      });
    }
  }

  for (const [field, summary] of Object.entries(numeric)) {
    if (summary.unparseable > 0) {
      issues.push({
        issue: `Unreadable values in "${table.fields[field] ?? field}"`,
        count: summary.unparseable,
        example: "cell had text but no recoverable number",
        fix: "Excluded from that column's total, so the sum understates by however much those rows were worth.",
      });
    }
  }

  if (table.ambiguousDates > 0) {
    issues.push({
      issue: "Dates that could be read two ways",
      count: table.ambiguousDates,
      example: 'e.g. "1/3/25" is Jan 3 under US convention, Mar 1 elsewhere',
      fix: "Read as month-first. If this export came from non-US software, the date range is wrong and should be re-exported as YYYY-MM-DD.",
    });
  }

  // Inconsistent casing inside a field that is supposed to be an enum.
  for (const field of profile.frequencyFields) {
    if (!table.fields[field]) continue;
    const variants = new Map<string, Set<string>>();
    for (const row of table.rows) {
      const value = (row.text[field] ?? "").trim();
      if (!value) continue;
      const key = value.toLowerCase().replace(/\s+/g, " ");
      if (!variants.has(key)) variants.set(key, new Set());
      variants.get(key)!.add(value);
    }
    const messy = [...variants.entries()].filter(([, set]) => set.size > 1);
    if (messy.length > 0) {
      const [, set] = messy[0];
      issues.push({
        issue: `Inconsistent spelling in "${table.fields[field] ?? field}"`,
        count: messy.length,
        example: [...set].map((v) => `"${v}"`).join(" vs "),
        fix: "Treated as the same value here. In the source system these are distinct strings and will not group correctly.",
      });
    }
  }

  // Empty cells in fields that are mapped but frequently blank.
  for (const [logical, header] of Object.entries(table.fields)) {
    if (profile.moneyFields.includes(logical)) continue;
    const blank = table.rows.filter((r) => {
      const v = (r.raw[header] ?? "").trim();
      return v === "";
    }).length;
    if (blank > 0 && blank / Math.max(table.rows.length, 1) >= 0.05) {
      issues.push({
        issue: `Missing "${header}"`,
        count: blank,
        example: `${blank} of ${table.rows.length} rows have no value`,
        fix: "Those rows are still counted, but cannot be grouped or followed up by this field.",
      });
    }
  }

  return issues;
}

/** The block handed to the model. Everything it is allowed to cite lives here. */
export function factsToPromptBlock(facts: Facts, profile: Profile): string {
  const lines: string[] = [];
  lines.push("FACTS (computed in code — these figures are correct):");
  lines.push(`- rows in file: ${facts.rowsIn}`);
  lines.push(`- rows parsed: ${facts.rowsParsed}`);
  lines.push(`- rows skipped: ${facts.rowsDropped}`);
  lines.push(`- exact duplicate rows: ${facts.duplicates}`);
  lines.push(
    `- period covered: ${facts.periodStart ?? "unknown"} to ${facts.periodEnd ?? "unknown"}`,
  );

  for (const [field, s] of Object.entries(facts.numeric)) {
    lines.push(
      `- ${field}: total ${s.sum}, average ${s.mean}, median ${s.median}, smallest ${s.min}, largest ${s.max}, from ${s.n} rows`,
    );
  }

  for (const [field, entries] of Object.entries(facts.frequency)) {
    if (entries.length === 0) continue;
    const rendered = entries
      .map((e) => `${e.value} = ${e.count} (${e.share}%)`)
      .join("; ");
    lines.push(`- ${field} breakdown: ${rendered}`);
  }

  if (facts.quality.length > 0) {
    lines.push("- data quality problems found:");
    for (const q of facts.quality) {
      lines.push(`  * ${q.issue} (${q.count})`);
    }
  }

  lines.push("");
  lines.push(`ALLOWED CATEGORIES: ${profile.categories.join(", ")}, ${OTHER}`);
  return lines.join("\n");
}

/**
 * Every figure the model is entitled to repeat. `verify.ts` checks the prose
 * against this set, so anything outside it is a number the model invented.
 */
export function allowedFigures(
  facts: Facts,
  sample: { id: number; text: string }[],
): Set<string> {
  const allowed = new Set<string>();
  const add = (n: number | null | undefined) => {
    if (n === null || n === undefined || !Number.isFinite(n)) return;
    allowed.add(canonicalFigure(String(n)));
    allowed.add(canonicalFigure(String(Math.round(n))));
  };

  add(facts.rowsIn);
  add(facts.rowsParsed);
  add(facts.rowsDropped);
  add(facts.duplicates);

  for (const s of Object.values(facts.numeric)) {
    add(s.sum);
    add(s.mean);
    add(s.median);
    add(s.min);
    add(s.max);
    add(s.n);
  }
  for (const entries of Object.values(facts.frequency)) {
    for (const e of entries) {
      add(e.count);
      add(e.share);
    }
  }
  for (const q of facts.quality) add(q.count);

  // Years and numbers appearing in the period bounds.
  for (const d of [facts.periodStart, facts.periodEnd]) {
    if (!d) continue;
    for (const part of d.split("-")) add(Number(part));
  }

  // Numbers inside text the model was actually shown ("2 stroke", "12v").
  for (const row of sample) {
    add(row.id);
    for (const m of row.text.matchAll(/\d+(?:\.\d+)?/g)) add(Number(m[0]));
  }

  return allowed;
}

/** "$1,690.00" / "1690" / "1,690" all collapse to "1690". */
export function canonicalFigure(raw: string): string {
  const cleaned = raw.replace(/[$£€,%\s]/g, "");
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return cleaned;
  return String(n);
}

/**
 * One representative per distinct description, biggest group first. Deduping
 * before the call cuts tokens AND gives propagation a principled basis: rows
 * with identical text get the same label by construction, not by guesswork.
 */
export function sampleRows(
  table: ParsedTable,
  profile: Profile,
  max = 60,
): { id: number; text: string }[] {
  const groups = groupByText(table, profile);
  return [...groups.values()]
    .sort((a, b) => b.ids.length - a.ids.length || a.ids[0] - b.ids[0])
    .slice(0, max)
    .map((g) => ({ id: g.ids[0], text: g.text }))
    .sort((a, b) => a.id - b.id);
}

function groupByText(
  table: ParsedTable,
  profile: Profile,
): Map<string, { text: string; ids: number[] }> {
  const groups = new Map<string, { text: string; ids: number[] }>();
  for (const row of table.rows) {
    const text = (row.text[profile.textField] ?? "").trim();
    const key = normText(text);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, { text, ids: [] });
    groups.get(key)!.ids.push(row.id);
  }
  return groups;
}

export interface LabelResult {
  labels: Map<number, string>;
  coverage: { labeled: number; propagated: number; unlabeled: number };
  /** Labels the model returned that were not in the allowed vocabulary. */
  rejected: string[];
  /** row_ids the model returned that do not exist in the input. */
  unknownIds: number[];
}

/**
 * Left-join the model's labels onto the full dataset. Unknown ids, unknown
 * categories, and missing rows all degrade to "other" — this never throws,
 * because the model's output is untrusted input.
 */
export function buildLabelMap(
  table: ParsedTable,
  raw: { row_id: number; category: string }[],
  profile: Profile,
): LabelResult {
  const allowed = new Set([...profile.categories, OTHER]);
  const groups = groupByText(table, profile);
  const idToGroupKey = new Map<number, string>();
  for (const [key, group] of groups) {
    for (const id of group.ids) idToGroupKey.set(id, key);
  }
  const validIds = new Set(table.rows.map((r) => r.id));

  const labels = new Map<number, string>();
  const rejected: string[] = [];
  const unknownIds: number[] = [];
  const labelledGroupKeys = new Set<string>();
  // A set, not a counter: the model may emit two entries for the same row.
  const directIds = new Set<number>();

  for (const entry of raw) {
    if (!validIds.has(entry.row_id)) {
      unknownIds.push(entry.row_id);
      continue;
    }
    let category = String(entry.category ?? "").trim().toLowerCase();
    if (!allowed.has(category)) {
      if (category) rejected.push(entry.category);
      category = OTHER;
    }
    labels.set(entry.row_id, category);
    directIds.add(entry.row_id);
    const key = idToGroupKey.get(entry.row_id);
    if (key) labelledGroupKeys.add(key);
  }
  const labeled = directIds.size;

  // Propagate to rows whose description is identical to a labeled row's.
  let propagated = 0;
  for (const key of labelledGroupKeys) {
    const group = groups.get(key);
    if (!group) continue;
    const seed = group.ids.find((id) => labels.has(id));
    if (seed === undefined) continue;
    const category = labels.get(seed)!;
    for (const id of group.ids) {
      if (labels.has(id)) continue;
      labels.set(id, category);
      propagated++;
    }
  }

  let unlabeled = 0;
  for (const row of table.rows) {
    if (!labels.has(row.id)) {
      labels.set(row.id, OTHER);
      unlabeled++;
    }
  }

  return {
    labels,
    coverage: { labeled, propagated, unlabeled },
    rejected,
    unknownIds,
  };
}

/** Phase C: the arithmetic. Labels came from the model; these sums did not. */
export function rollupByCategory(
  table: ParsedTable,
  labels: Map<number, string>,
  profile: Profile,
): Segment[] {
  const acc = new Map<string, { count: number; total: number }>();
  for (const row of table.rows) {
    const category = labels.get(row.id) ?? OTHER;
    const value = row.num[profile.rollupField] ?? 0;
    const bucket = acc.get(category) ?? { count: 0, total: 0 };
    bucket.count++;
    bucket.total += value;
    acc.set(category, bucket);
  }
  return [...acc.entries()]
    .map(([category, v]) => ({
      category,
      count: v.count,
      total: round2(v.total),
    }))
    .sort((a, b) => b.total - a.total || b.count - a.count);
}
