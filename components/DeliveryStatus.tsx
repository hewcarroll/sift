import Link from "next/link";

import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import type { DeliveryReport } from "@/lib/types";

const TONE = {
  sent: "ok",
  skipped: "neutral",
  failed: "danger",
} as const;

export function DeliveryStatus({ reports }: { reports: DeliveryReport[] }) {
  if (reports.length === 0) return null;
  return (
    <Card
      title="Delivery"
      subtitle="An unconfigured channel is skipped, never fatal — and it names the variable that turns it on."
    >
      <ul className="divide-y divide-line-soft">
        {reports.map((report) => (
          <li
            key={report.channel}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm"
          >
            <span className="w-20 shrink-0 font-mono text-xs text-muted">
              {report.channel}
            </span>
            <Badge tone={TONE[report.status]}>{report.status}</Badge>
            <span className="text-faint">{report.detail}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-faint">
        The <span className="font-mono">inbox</span> channel is this app&rsquo;s own
        receiver. Open{" "}
        <Link href="/sink" className="text-brand underline">
          /sink
        </Link>{" "}
        to read what actually arrived.
      </p>
    </Card>
  );
}
