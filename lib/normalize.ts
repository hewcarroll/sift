/**
 * Turn a messy export into a trustworthy table.
 *
 * Everything here is pure and deterministic — no network, no model, no clock.
 * The rule this module enforces: a bad cell degrades that cell, a bad row is
 * dropped WITH A STATED REASON, and nothing throws.
 */

import type { DroppedRow, ParsedTable, Row } from "@/lib/types";
import type { Profile } from "@/lib/profiles";

const DELIMITER_CANDIDATES = [",", ";", "\t", "|"];

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/**
 * Decode uploaded bytes WITHOUT letting the platform eat the BOM.
 *
 * `File.text()` decodes UTF-8 with BOM removal per spec, so a browser upload
 * would silently hide a byte-order mark that `readFileSync` in the CLI hands
 * straight through. Same file, two entry points, two different quality reports.
 * `ignoreBOM: true` means "treat the BOM as a character" — we want to see it so
 * we can report it, then strip it ourselves in `normalize`.
 */
export function decodeInput(bytes: ArrayBuffer): string {
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
}

/** Collapse a header to comparable form: "Date Rec'd " -> "daterecd". */
function normKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function expandYear(yy: number): number {
  if (yy >= 100) return yy;
  return yy < 70 ? 2000 + yy : 1900 + yy;
}

function isValidYmd(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Money, tolerant of the shapes a bookkeeper actually types.
 * "$1,234.00" -> 1234 | "(45.00)" -> -45 | "890" -> 890 | "" -> null | "n/a" -> null
 */
export function coerceMoney(v: string | undefined | null): number | null {
  if (v === undefined || v === null) return null;
  let s = String(v).trim();
  if (!s) return null;

  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[$£€\s,]/g, "");
  if (s.endsWith("-")) {
    negative = true;
    s = s.slice(0, -1);
  }
  if (s.startsWith("-")) {
    negative = true;
    s = s.slice(1);
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;

  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

/**
 * Date -> ISO (YYYY-MM-DD). Numeric forms are read as MONTH-FIRST (US), which is
 * an assumption, not a fact — `isAmbiguousDate` reports where it could bite.
 */
export function coerceDate(v: string | undefined | null): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  if (!s) return null;

  // 2025-01-07
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    const [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    return isValidYmd(y, m, d) ? `${y}-${pad2(m)}-${pad2(d)}` : null;
  }

  // 1/3/25 | 01/15/2025 | 3.2.25   (month first)
  const numeric = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$/);
  if (numeric) {
    const m = Number(numeric[1]);
    const d = Number(numeric[2]);
    const y = expandYear(Number(numeric[3]));
    return isValidYmd(y, m, d) ? `${y}-${pad2(m)}-${pad2(d)}` : null;
  }

  // Jan 12 2025 | Mar 20, 2025
  const monthFirst = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{2,4})$/);
  if (monthFirst) {
    const m = MONTHS[monthFirst[1].slice(0, 3).toLowerCase()];
    const d = Number(monthFirst[2]);
    const y = expandYear(Number(monthFirst[3]));
    if (m && isValidYmd(y, m, d)) return `${y}-${pad2(m)}-${pad2(d)}`;
    return null;
  }

  // 3-Feb-25
  const dayFirst = s.match(/^(\d{1,2})[-\s]([A-Za-z]{3,9})\.?[-\s](\d{2,4})$/);
  if (dayFirst) {
    const d = Number(dayFirst[1]);
    const m = MONTHS[dayFirst[2].slice(0, 3).toLowerCase()];
    const y = expandYear(Number(dayFirst[3]));
    if (m && isValidYmd(y, m, d)) return `${y}-${pad2(m)}-${pad2(d)}`;
    return null;
  }

  return null;
}

/**
 * True when a numeric date could be read either way — "1/3/25" is January 3rd
 * under US convention and March 1st under the rest of the world's. We pick one
 * and report how often the choice mattered.
 */
export function isAmbiguousDate(v: string | undefined | null): boolean {
  if (!v) return false;
  const m = String(v).trim().match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$/);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return a >= 1 && a <= 12 && b >= 1 && b <= 12 && a !== b;
}

/** Digits-only normalization; returns null unless it looks like a NANP number. */
export function coercePhone(v: string | undefined | null): string | null {
  if (v === undefined || v === null) return null;
  let digits = String(v).replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (digits.length !== 10) return null;
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

/** Count delimiter occurrences outside quoted spans. */
function countOutsideQuotes(line: string, delim: string): number {
  let count = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (!inQuotes && c === delim) count++;
  }
  return count;
}

/** Pick the delimiter that appears most consistently across the first few lines. */
export function sniffDelimiter(sample: string): string {
  const lines = sample
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0)
    .slice(0, 5);
  if (lines.length === 0) return ",";

  let best = ",";
  let bestScore = -1;
  for (const delim of DELIMITER_CANDIDATES) {
    const counts = lines.map((l) => countOutsideQuotes(l, delim));
    const first = counts[0];
    if (first === 0) continue;
    // Reward a high, consistent count.
    const consistent = counts.filter((c) => c === first).length;
    const score = first * 10 + consistent;
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return best;
}

/** True when the input has no table structure worth parsing. */
export function isBlobNotTable(input: string): boolean {
  const lines = input.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return true;
  const header = lines[0];
  const delim = sniffDelimiter(input);
  // A header row with at least two columns is the minimum bar for "table".
  return countOutsideQuotes(header, delim) < 1;
}

/** RFC4180-ish parser: handles quoted fields, embedded delimiters, "" escapes. */
export function parseDelimited(text: string, delim: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;

  while (i < text.length) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += c;
      i++;
      continue;
    }
    if (c === '"') {
      inQuotes = true;
      i++;
      continue;
    }
    if (c === delim) {
      row.push(field);
      field = "";
      i++;
      continue;
    }
    if (c === "\r") {
      i++;
      continue;
    }
    if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i++;
      continue;
    }
    field += c;
    i++;
  }
  row.push(field);
  rows.push(row);
  return rows;
}

/**
 * Map logical field names onto whatever the client actually called their columns.
 * Exact matches are claimed first so a loose alias can't steal a column that an
 * exact alias wanted ("total" must not lose to "labor total").
 */
export function matchHeaders(
  headers: string[],
  profile: Profile,
): Record<string, string> {
  const fields: Record<string, string> = {};
  const claimed = new Set<number>();
  const normalized = headers.map(normKey);

  const tryClaim = (logical: string, predicate: (h: string, alias: string) => boolean, aliases: string[]) => {
    if (fields[logical]) return;
    for (const alias of aliases) {
      const a = normKey(alias);
      if (!a) continue;
      for (let i = 0; i < normalized.length; i++) {
        if (claimed.has(i)) continue;
        if (predicate(normalized[i], a)) {
          fields[logical] = headers[i];
          claimed.add(i);
          return;
        }
      }
    }
  };

  const entries = Object.entries(profile.fields);
  // Pass 1: exact.
  for (const [logical, aliases] of entries) {
    tryClaim(logical, (h, a) => h === a, aliases);
  }
  // Pass 2: substring, longest aliases first to reduce accidental grabs.
  for (const [logical, aliases] of entries) {
    const sorted = [...aliases].sort((x, y) => normKey(y).length - normKey(x).length);
    tryClaim(
      logical,
      (h, a) => a.length >= 3 && (h.includes(a) || a.includes(h)),
      sorted,
    );
  }
  return fields;
}

function blobToTable(input: string, profile: Profile, hadBom: boolean): ParsedTable {
  const chunks = input
    .split(/\n\s*\n/)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);

  const rows: Row[] = chunks.map((chunk, idx) => ({
    id: idx + 1,
    raw: { text: chunk },
    num: {},
    date: {},
    text: { [profile.textField]: chunk },
  }));

  return {
    headers: ["text"],
    fields: { [profile.textField]: "text" },
    rows,
    dropped: [],
    duplicates: [],
    delimiter: "",
    kind: "blob",
    rowsIn: chunks.length,
    ambiguousDates: 0,
    hadBom,
  };
}

/**
 * The entry point. Never throws; a catastrophic input yields an empty table with
 * the reason recorded in `dropped`.
 */
export function normalize(input: string, profile: Profile): ParsedTable {
  const hadBom = input.charCodeAt(0) === 0xfeff;
  const text = hadBom ? input.slice(1) : input;

  if (!text.trim()) {
    return {
      headers: [],
      fields: {},
      rows: [],
      dropped: [{ line: 0, reason: "input was empty" }],
      duplicates: [],
      delimiter: "",
      kind: "table",
      rowsIn: 0,
      ambiguousDates: 0,
      hadBom,
    };
  }

  if (isBlobNotTable(text)) return blobToTable(text, profile, hadBom);

  const delimiter = sniffDelimiter(text);
  const grid = parseDelimited(text, delimiter);

  const headerRow = grid[0] ?? [];
  const headers = headerRow.map((h) => h.trim());
  const fields = matchHeaders(headers, profile);

  const dropped: DroppedRow[] = [];
  const duplicates: number[] = [];
  const rows: Row[] = [];
  const seen = new Map<string, number>();

  let ambiguousDates = 0;
  let rowsIn = 0;
  let nextId = 1;

  for (let g = 1; g < grid.length; g++) {
    const cells = grid[g];
    const line = g + 1; // 1-based, header is line 1

    const isBlank = cells.every((c) => c.trim() === "");
    if (isBlank) {
      // A trailing newline produces one phantom blank row; don't count it as data.
      const isTrailing = g === grid.length - 1;
      if (!isTrailing) {
        rowsIn++;
        dropped.push({ line, reason: "blank row" });
      }
      continue;
    }

    rowsIn++;

    if (cells.length < 2) {
      dropped.push({ line, reason: `only ${cells.length} column(s); expected ${headers.length}` });
      continue;
    }

    const raw: Record<string, string> = {};
    headers.forEach((h, i) => {
      raw[h] = (cells[i] ?? "").trim();
    });

    // A row whose every mapped field is empty carries no information.
    const mappedValues = Object.values(fields).map((h) => raw[h] ?? "");
    if (mappedValues.every((v) => v === "")) {
      dropped.push({ line, reason: "no recognized field had a value" });
      continue;
    }

    // Duplicate identity ignores serial columns: two rows differing only by
    // ticket number are the same job entered twice, which is what matters here.
    const dupeFields = Object.entries(fields).filter(
      ([logical]) => !profile.identityFields.includes(logical),
    );
    const key =
      dupeFields.length > 0
        ? dupeFields
            .map(([, header]) => (raw[header] ?? "").toLowerCase().replace(/\s+/g, " "))
            .join(" | ")
        : headers.map((h) => raw[h] ?? "").join(" | ");
    const prior = seen.get(key);

    const row: Row = { id: nextId, raw, num: {}, date: {}, text: {} };

    for (const [logical, header] of Object.entries(fields)) {
      const value = raw[header] ?? "";
      if (profile.moneyFields.includes(logical)) {
        row.num[logical] = coerceMoney(value);
      } else if (profile.dateFields.includes(logical)) {
        row.date[logical] = coerceDate(value);
        if (isAmbiguousDate(value)) ambiguousDates++;
      } else if (profile.phoneFields.includes(logical)) {
        row.text[logical] = coercePhone(value) ?? value;
      } else {
        row.text[logical] = value;
      }
    }

    if (prior !== undefined) duplicates.push(row.id);
    else seen.set(key, row.id);

    rows.push(row);
    nextId++;
  }

  return {
    headers,
    fields,
    rows,
    dropped,
    duplicates,
    delimiter,
    kind: "table",
    rowsIn,
    ambiguousDates,
    hadBom,
  };
}
