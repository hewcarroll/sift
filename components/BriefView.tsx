import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { DeliveryStatus } from "@/components/DeliveryStatus";
import type { RunResult } from "@/lib/types";

function money(n: number): string {
  const sign = n < 0 ? "-" : "";
  return `${sign}$${Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

const SEVERITY_TONE = {
  high: "danger",
  medium: "warn",
  low: "neutral",
} as const;

export function BriefView({ result }: { result: RunResult }) {
  const { facts, brief, segments } = result;

  return (
    <div className="flex flex-col gap-5">
      {result.degraded.length > 0 ? (
        <div className="rounded-xl border border-accent/40 bg-accent-soft p-4 text-sm">
          <p className="mb-1 font-semibold text-accent">Ran in reduced form</p>
          <ul className="list-disc space-y-1 pl-5 text-fg/90">
            {result.degraded.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {brief ? (
        <Card>
          <p className="text-lg font-semibold leading-snug">{brief.headline}</p>
          {brief.narrative ? (
            <p className="mt-2 text-sm leading-relaxed text-fg/85">{brief.narrative}</p>
          ) : null}
        </Card>
      ) : null}

      {brief?.custom_answer ? (
        <Card title="You asked">
          <p className="text-sm font-medium text-brand">{brief.custom_answer.question}</p>
          <p className="mt-2 text-sm leading-relaxed text-fg/85">
            {brief.custom_answer.answer}
          </p>
        </Card>
      ) : null}

      <Card
        title="The numbers"
        subtitle="Computed in TypeScript from your file. The model never sees an arithmetic operation."
      >
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Period" value={`${facts.periodStart ?? "?"} → ${facts.periodEnd ?? "?"}`} />
          <Stat label="Rows parsed" value={String(facts.rowsParsed)} />
          <Stat label="Rows skipped" value={String(facts.rowsDropped)} />
          <Stat label="Duplicates" value={String(facts.duplicates)} />
          {Object.entries(facts.numeric).map(([field, summary]) => (
            <Stat key={field} label={`${field} total`} value={money(summary.sum)} />
          ))}
        </dl>
      </Card>

      {segments.length > 0 ? (
        <Card
          title="By category"
          subtitle={`Labels from ${
            result.provider === "offline" ? "keyword matching" : "the model"
          }; totals summed in code after the fact.`}
        >
          <div className="scroll-x">
            <table className="w-full min-w-100 text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-faint">
                  <th className="py-2 pr-3 font-medium">Category</th>
                  <th className="py-2 pr-3 text-right font-medium">Jobs</th>
                  <th className="py-2 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody>
                {segments.map((segment) => (
                  <tr key={segment.category} className="border-b border-line-soft last:border-0">
                    <td className="py-2 pr-3 font-mono text-xs">{segment.category}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{segment.count}</td>
                    <td className="py-2 text-right tabular-nums">{money(segment.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-faint">
            {result.coverage.labeled} labelled directly · {result.coverage.propagated} by
            identical description · {result.coverage.unlabeled} fell through to
            &ldquo;other&rdquo;
          </p>
        </Card>
      ) : null}

      {brief && brief.attention.length > 0 ? (
        <Card title="Needs a human">
          <ul className="flex flex-col gap-3">
            {brief.attention.map((item, index) => (
              <li key={`${item.item}-${index}`} className="text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={SEVERITY_TONE[item.severity]}>{item.severity}</Badge>
                  <span className="font-semibold">{item.item}</span>
                </div>
                <p className="mt-1 text-fg/80">{item.why}</p>
                <p className="mt-1 text-brand">→ {item.suggested_action}</p>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {result.unverifiedFigures.length > 0 ? (
        <Card
          title="Unverified figures"
          subtitle="Numbers in the written sections that were not in the computed facts. Flagged, not trusted."
        >
          <div className="flex flex-wrap gap-2">
            {result.unverifiedFigures.map((figure) => (
              <Badge key={figure} tone="danger">
                {figure}
              </Badge>
            ))}
          </div>
        </Card>
      ) : brief ? (
        <Card>
          <p className="text-sm text-success">
            ✓ Every figure in the written sections was checked against the computed facts.
          </p>
        </Card>
      ) : null}

      {facts.quality.length > 0 ? (
        <Card
          title="What was wrong with the file"
          subtitle="Found while parsing. This is the part a client has never seen before."
        >
          <ul className="flex flex-col gap-3">
            {facts.quality.map((issue, index) => (
              <li key={`${issue.issue}-${index}`} className="text-sm">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="font-semibold">{issue.issue}</span>
                  <Badge tone="warn">{issue.count}</Badge>
                </div>
                <p className="mt-1 text-faint">{issue.example}</p>
                <p className="mt-1 text-fg/80">{issue.fix}</p>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <DeliveryStatus reports={result.delivery} />

      <Card title="Run">
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge tone="brand">{result.provider}</Badge>
          <Badge>{result.model}</Badge>
          <Badge>{result.ms} ms</Badge>
          {result.cost ? (
            <Badge tone="ok">
              ${result.cost.usd.toFixed(4)} · {result.cost.inputTokens} in /{" "}
              {result.cost.outputTokens} out
            </Badge>
          ) : (
            <Badge>no model cost</Badge>
          )}
          <Badge>
            {result.table.kind === "blob" ? "unstructured text" : `delimiter "${result.table.delimiter}"`}
          </Badge>
          {result.table.hadBom ? <Badge tone="warn">BOM stripped</Badge> : null}
        </div>
      </Card>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line-soft bg-surface-2 p-3">
      <dt className="text-xs uppercase tracking-wide text-faint">{label}</dt>
      <dd className="mt-1 text-sm font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
