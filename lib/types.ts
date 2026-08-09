/**
 * Shared shapes for the whole pipeline.
 *
 * The through-line: `ParsedTable` and `Facts` are produced by deterministic
 * TypeScript and are always trustworthy. Anything the model returns is treated
 * as untrusted input and normalized before it reaches these types.
 */

/** One data row, after coercion. `id` is stable and is what the model labels. */
export interface Row {
  id: number;
  /** Original cell values, keyed by the ORIGINAL header text. */
  raw: Record<string, string>;
  /** Coerced numbers, keyed by LOGICAL field name. null = present but unparseable. */
  num: Record<string, number | null>;
  /** Coerced ISO dates (YYYY-MM-DD), keyed by LOGICAL field name. */
  date: Record<string, string | null>;
  /** Free text, keyed by LOGICAL field name. */
  text: Record<string, string>;
}

export interface DroppedRow {
  /** 1-based line number in the source file, for a human to go look at. */
  line: number;
  reason: string;
}

export interface ParsedTable {
  /** Header strings exactly as they appeared in the file (post-BOM-strip). */
  headers: string[];
  /** logical field name -> the original header it was matched to. */
  fields: Record<string, string>;
  rows: Row[];
  dropped: DroppedRow[];
  /** Row ids that exactly duplicate an earlier row. */
  duplicates: number[];
  delimiter: string;
  kind: "table" | "blob";
  /** Data lines seen in the source, excluding the header. */
  rowsIn: number;
  /** Dates that could be read as either M/D or D/M (both parts <= 12). */
  ambiguousDates: number;
  /** True when the source began with a UTF-8 BOM. */
  hadBom: boolean;
}

export interface NumericSummary {
  sum: number;
  mean: number;
  median: number;
  min: number;
  max: number;
  /** How many rows contributed a parseable number. */
  n: number;
  /** Rows where the cell was present but could not be parsed. */
  unparseable: number;
}

export interface FrequencyEntry {
  value: string;
  count: number;
  /** Percent of parsed rows, 1dp. Precomputed so the model never divides. */
  share: number;
}

export interface QualityIssue {
  issue: string;
  count: number;
  example: string;
  fix: string;
}

export interface Facts {
  rowsIn: number;
  rowsParsed: number;
  rowsDropped: number;
  duplicates: number;
  periodStart: string | null;
  periodEnd: string | null;
  /** Keyed by logical field name. */
  numeric: Record<string, NumericSummary>;
  /** Keyed by logical field name, most frequent first. */
  frequency: Record<string, FrequencyEntry[]>;
  quality: QualityIssue[];
}

/** What the model is asked to produce, AFTER normalization into a trusted shape. */
export interface BriefLLM {
  headline: string;
  narrative: string;
  categories: { row_id: number; category: string }[];
  attention: {
    severity: "high" | "medium" | "low";
    item: string;
    why: string;
    suggested_action: string;
  }[];
  custom_answer: { question: string; answer: string } | null;
}

export interface Segment {
  category: string;
  count: number;
  total: number;
}

export type DeliveryChannel = "inbox" | "webhook" | "email";
export type DeliveryStatus = "sent" | "skipped" | "failed";

export interface DeliveryReport {
  channel: DeliveryChannel;
  status: DeliveryStatus;
  detail: string;
}

export interface Cost {
  inputTokens: number;
  outputTokens: number;
  usd: number;
}

export type ProviderId = "anthropic" | "offline" | "local";

export interface RunResult {
  profileId: string;
  profileLabel: string;
  facts: Facts;
  table: Pick<
    ParsedTable,
    "headers" | "fields" | "delimiter" | "kind" | "dropped" | "hadBom"
  >;
  brief: BriefLLM | null;
  segments: Segment[];
  /** Rows that received a label directly vs. by exact-text propagation. */
  coverage: { labeled: number; propagated: number; unlabeled: number };
  unverifiedFigures: string[];
  delivery: DeliveryReport[];
  cost: Cost | null;
  provider: ProviderId;
  model: string;
  /** Human-readable reasons any step ran in reduced form. Rendered as a banner. */
  degraded: string[];
  ms: number;
}
