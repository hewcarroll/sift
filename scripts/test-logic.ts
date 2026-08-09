/**
 * Deterministic checks for everything that does not need the network.
 *
 * Run: npm run test:logic
 *
 * These are invariants and negative controls, not snapshots. A test that
 * cannot fail proves nothing, so the verifier suite includes a case that MUST
 * flag and a case that MUST stay silent.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  allowedFigures,
  buildLabelMap,
  computeFacts,
  rollupByCategory,
  sampleRows,
} from "../lib/compute";
import {
  coerceDate,
  coerceMoney,
  coercePhone,
  decodeInput,
  isAmbiguousDate,
  normalize,
  parseDelimited,
  sniffDelimiter,
} from "../lib/normalize";
import { runPipeline } from "../lib/pipeline";
import { getProfile } from "../lib/profiles";
import { normalizeBrief } from "../lib/schema";
import { unverifiedFigures } from "../lib/verify";

let passed = 0;
let failed = 0;

function check(name: string, condition: boolean, detail = ""): void {
  if (condition) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function eq<T>(name: string, actual: T, expected: T): void {
  check(name, Object.is(actual, expected), `expected ${String(expected)}, got ${String(actual)}`);
}

function section(title: string): void {
  console.log(`\n${title}`);
}

// ---------------------------------------------------------------- coercion

section("money coercion");
eq('"$1,234.00" -> 1234', coerceMoney("$1,234.00"), 1234);
eq('"(45.00)" -> -45 (accounting negative)', coerceMoney("(45.00)"), -45);
eq('"1,100.50" -> 1100.5', coerceMoney("1,100.50"), 1100.5);
eq('"890" -> 890', coerceMoney("890"), 890);
eq('"0" -> 0 (not null)', coerceMoney("0"), 0);
eq('"" -> null', coerceMoney(""), null);
eq('"n/a" -> null', coerceMoney("n/a"), null);
eq('"45.00-" -> -45 (trailing minus)', coerceMoney("45.00-"), -45);

section("date coercion");
eq('"1/3/25" -> 2025-01-03 (month first)', coerceDate("1/3/25"), "2025-01-03");
eq('"2025-01-07" -> unchanged', coerceDate("2025-01-07"), "2025-01-07");
eq('"Jan 12 2025" -> 2025-01-12', coerceDate("Jan 12 2025"), "2025-01-12");
eq('"01/15/2025" -> 2025-01-15', coerceDate("01/15/2025"), "2025-01-15");
eq('"3-Feb-25" -> 2025-02-03', coerceDate("3-Feb-25"), "2025-02-03");
eq('"Mar 20 2025" -> 2025-03-20', coerceDate("Mar 20 2025"), "2025-03-20");
eq('"13/45/25" -> null (impossible)', coerceDate("13/45/25"), null);
eq('"" -> null', coerceDate(""), null);
eq('"soon" -> null', coerceDate("soon"), null);

section("date ambiguity detection");
eq('"1/3/25" is ambiguous', isAmbiguousDate("1/3/25"), true);
eq('"3/25/25" is not (25 cannot be a month)', isAmbiguousDate("3/25/25"), false);
eq('"1/1/25" is not (both readings agree)', isAmbiguousDate("1/1/25"), false);
eq('"2025-01-03" is not (unambiguous format)', isAmbiguousDate("2025-01-03"), false);

section("phone coercion");
eq('"(407) 555-0142" normalizes', coercePhone("(407) 555-0142"), "(407) 555-0142");
eq('"4075550193" normalizes', coercePhone("4075550193"), "(407) 555-0193");
eq('"+1 407 555 0201" drops country code', coercePhone("+1 407 555 0201"), "(407) 555-0201");
eq('"407.555.0288" normalizes', coercePhone("407.555.0288"), "(407) 555-0288");
eq('"12" -> null (too short)', coercePhone("12"), null);

// ------------------------------------------------------------- structure

section("delimiter sniffing");
eq("comma file", sniffDelimiter("a,b,c\n1,2,3"), ",");
eq("semicolon file", sniffDelimiter("a;b;c\n1;2;3"), ";");
eq("tab file", sniffDelimiter("a\tb\tc\n1\t2\t3"), "\t");
eq("pipe file", sniffDelimiter("a|b|c\n1|2|3"), "|");
eq(
  "commas inside quotes do not win",
  sniffDelimiter('a;b;c\n1;"x, y, z, w";3'),
  ";",
);

section("quoted-field parsing");
{
  const grid = parseDelimited('a,b\n1,"x, y"\n', ",");
  eq("embedded delimiter stays in one field", grid[1][1], "x, y");
  const escaped = parseDelimited('a\n"he said ""hi"""\n', ",");
  eq('escaped quotes unescape', escaped[1][0], 'he said "hi"');
}

// ------------------------------------------------------- the real fixture

section("fixture: messy-jobs.csv");
const profile = getProfile("marine");
const raw = readFileSync(join(process.cwd(), "fixtures", "messy-jobs.csv"), "utf8");
const table = normalize(raw, profile);

check("BOM was present in the fixture", table.hadBom);
eq("BOM stripped from first header", table.headers[0], "Job #");
check(
  "all logical fields mapped",
  ["job", "date", "customer", "phone", "description", "labor", "parts", "total", "status", "tech"]
    .every((f) => Boolean(table.fields[f])),
  `mapped: ${JSON.stringify(table.fields)}`,
);
eq('fuzzy header match: date <- "Date Rec\'d"', table.fields.date, "Date Rec'd");
eq('fuzzy header match: labor <- "Labor $"', table.fields.labor, "Labor $");
check("exactly one duplicate row found", table.duplicates.length === 1, `got ${table.duplicates.length}`);
check("at least one row dropped with a reason", table.dropped.length >= 1);
check(
  "every dropped row states a reason",
  table.dropped.every((d) => d.reason.length > 0 && d.line > 0),
);
check("ambiguous dates detected", table.ambiguousDates > 0, `got ${table.ambiguousDates}`);
eq("delimiter detected as comma", table.delimiter, ",");

section("facts: invariants");
const facts = computeFacts(table, profile);
eq("rowsIn === rowsParsed + rowsDropped", facts.rowsIn, facts.rowsParsed + facts.rowsDropped);
check("period start <= period end", (facts.periodStart ?? "") <= (facts.periodEnd ?? ""));
check("period start is real", facts.periodStart === "2025-01-03", `got ${facts.periodStart}`);
check("period end is real", facts.periodEnd === "2025-06-02", `got ${facts.periodEnd}`);
{
  const manual = table.rows.reduce((acc, r) => acc + (r.num.total ?? 0), 0);
  const rounded = Math.round(manual * 100) / 100;
  eq("total.sum matches an independent sum", facts.numeric.total.sum, rounded);
}
check(
  "the accounting-negative row is in the total",
  table.rows.some((r) => r.num.total === -45),
  "expected a row with total -45 from (45.00)",
);
check("quality issues were found", facts.quality.length > 0);
check(
  "BOM reported as a quality issue",
  facts.quality.some((q) => q.issue.toLowerCase().includes("byte-order")),
);
check(
  "duplicates reported as a quality issue",
  facts.quality.some((q) => q.issue.toLowerCase().includes("duplicate")),
);
check(
  "ambiguous dates reported as a quality issue",
  facts.quality.some((q) => q.issue.toLowerCase().includes("two ways")),
);
check(
  "inconsistent status casing reported",
  facts.quality.some((q) => q.issue.toLowerCase().includes("inconsistent")),
);

section("sampling: dedupe before the call");
const sample = sampleRows(table, profile);
check("sample is non-empty", sample.length > 0);
check(
  "sample is smaller than the row count (duplicates collapsed)",
  sample.length < table.rows.length,
  `${sample.length} sampled from ${table.rows.length} rows`,
);
{
  const ids = new Set(table.rows.map((r) => r.id));
  check("every sampled id exists in the table", sample.every((s) => ids.has(s.id)));
}

// --------------------------------------------- label join (no model involved)

section("label join: hostile model output");
{
  const synthetic = [
    ...sample.map((s, i) => ({
      row_id: s.id,
      category: profile.categories[i % profile.categories.length],
    })),
    { row_id: 99999, category: "engine" },        // id that does not exist
    { row_id: sample[0].id, category: "WIZARDRY" }, // category outside the vocabulary
  ];
  const result = buildLabelMap(table, synthetic, profile);

  check("unknown row_id recorded, not thrown", result.unknownIds.includes(99999));
  check("invalid category recorded", result.rejected.includes("WIZARDRY"));
  check(
    "every row ends up with a label",
    table.rows.every((r) => result.labels.has(r.id)),
  );
  {
    const allowed = new Set([...profile.categories, "other"]);
    check(
      "every assigned label is in the vocabulary",
      [...result.labels.values()].every((c) => allowed.has(c)),
    );
  }
  check(
    "duplicate-text rows received a propagated label",
    result.coverage.propagated > 0,
    `coverage: ${JSON.stringify(result.coverage)}`,
  );
  eq(
    "coverage accounts for every row",
    result.coverage.labeled + result.coverage.propagated + result.coverage.unlabeled,
    table.rows.length,
  );

  section("rollup: arithmetic is ours, not the model's");
  const segments = rollupByCategory(table, result.labels, profile);
  const segmentTotal = Math.round(segments.reduce((a, s) => a + s.total, 0) * 100) / 100;
  eq("category totals sum to the grand total", segmentTotal, facts.numeric.total.sum);
  eq(
    "category counts sum to the row count",
    segments.reduce((a, s) => a + s.count, 0),
    table.rows.length,
  );
}

// ------------------------------------------------- verifier negative control

section("figure verifier");
{
  const allowed = allowedFigures(facts, sample);

  const fabricated = "Revenue was $9,999,999 across the period.";
  const flaggedBad = unverifiedFigures(fabricated, allowed);
  check(
    "MUST flag a fabricated figure",
    flaggedBad.length > 0,
    `nothing flagged in: ${fabricated}`,
  );

  const honest = `You took ${facts.rowsParsed} jobs totalling ${facts.numeric.total.sum}.`;
  const flaggedGood = unverifiedFigures(honest, allowed);
  check(
    "MUST NOT flag figures that came from FACTS",
    flaggedGood.length === 0,
    `wrongly flagged: ${flaggedGood.join(", ")}`,
  );

  check("no figures in figure-free prose", unverifiedFigures("All quiet.", allowed).length === 0);
}

// ------------------------------------------------------------- blob input

section("unstructured text input");
{
  const blob = [
    "Customer called about a bilge pump running constantly. Wants it looked at Friday.",
    "",
    "Voicemail: lower unit is leaking oil again, second time this season.",
  ].join("\n");
  const blobTable = normalize(blob, profile);
  eq("routed as a blob, not a table", blobTable.kind, "blob");
  eq("one row per paragraph", blobTable.rows.length, 2);
  check(
    "text landed in the profile's text field",
    blobTable.rows[0].text[profile.textField].startsWith("Customer called"),
  );
}

section("degenerate inputs never throw");
{
  const empty = normalize("", profile);
  eq("empty input yields zero rows", empty.rows.length, 0);
  check("empty input states why", empty.dropped.length > 0);
  const headerOnly = normalize("a,b,c\n", profile);
  eq("header-only yields zero rows", headerOnly.rows.length, 0);
}

section("upload decoding parity (web vs CLI)");
{
  // File.text() strips the BOM per spec; readFileSync does not. If the route
  // used file.text(), the same file would produce different quality reports
  // depending on which door it came through.
  const withBom = Buffer.from([0xef, 0xbb, 0xbf, ...Buffer.from("a,b\n1,2\n", "utf8")]);
  const decoded = decodeInput(
    withBom.buffer.slice(withBom.byteOffset, withBom.byteOffset + withBom.byteLength) as ArrayBuffer,
  );
  eq("decodeInput preserves the BOM for us to report", decoded.charCodeAt(0), 0xfeff);
  const viaUpload = normalize(decoded, profile);
  const viaDisk = normalize(readFileSync(join(process.cwd(), "fixtures", "messy-jobs.csv"), "utf8"), profile);
  check("upload path sees the BOM", viaUpload.hadBom);
  check("disk path sees the BOM", viaDisk.hadBom);
}

section("model output coercion");
{
  const coerced = normalizeBrief({
    headline: "  spaced  ",
    narrative: "n",
    categories: [
      { row_id: 3, category: " Engine " },
      { row_id: Number.NaN, category: "engine" },
    ],
    attention: [
      { severity: "CRITICAL", item: "i", why: "w", suggested_action: "s" },
      { severity: "High", item: "i2", why: "w2", suggested_action: "s2" },
    ],
    custom_answer: { question: "", answer: "   " },
  });
  eq("headline trimmed", coerced.headline, "spaced");
  eq("category lowercased and trimmed", coerced.categories[0].category, "engine");
  eq("non-numeric row_id dropped", coerced.categories.length, 1);
  eq("unknown severity falls back to medium", coerced.attention[0].severity, "medium");
  eq("known severity survives case folding", coerced.attention[1].severity, "high");
  eq("blank custom answer becomes null", coerced.custom_answer, null);
}

async function asyncTests(): Promise<void> {
  section("pipeline end to end (offline provider)");

  process.env.BRIEF_PROVIDER = "offline";
  const source = readFileSync(join(process.cwd(), "fixtures", "messy-jobs.csv"), "utf8");
  const { result, markdown } = await runPipeline(source, {
    profileId: "marine",
    deliver: false,
  });

  eq("provider is offline", result.provider, "offline");
  check("a brief was produced without any model", result.brief !== null);
  eq(
    "segments still reconcile to the grand total",
    Math.round(result.segments.reduce((a, s) => a + s.total, 0) * 100) / 100,
    result.facts.numeric.total.sum,
  );
  eq("no unverified figures in templated prose", result.unverifiedFigures.length, 0);
  check("markdown was rendered", markdown.includes("operations brief"));
  check(
    "degraded explains the missing model",
    result.degraded.some((d) => d.includes("ANTHROPIC_API_KEY")),
  );
  check("no delivery attempted when deliver=false", result.delivery.length === 0);

  const empty = await runPipeline("", { profileId: "marine", deliver: false });
  check(
    "empty input returns a result rather than throwing",
    empty.result.facts.rowsParsed === 0,
  );

  const unknownProfile = await runPipeline(source, {
    profileId: "does-not-exist",
    deliver: false,
  });
  eq(
    "unknown profile falls back to the default",
    unknownProfile.result.profileId,
    "marine",
  );
}

asyncTests()
  .catch((error) => {
    failed++;
    console.log(`  FAIL  async tests threw — ${error}`);
  })
  .finally(() => {
    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed > 0) process.exit(1);
  });
