import type { ReactNode } from "react";

export type BadgeTone = "neutral" | "brand" | "warn" | "danger" | "ok";

const TONES: Record<BadgeTone, string> = {
  neutral: "bg-surface-2 text-muted border-line",
  brand: "bg-brand-soft text-brand border-brand/40",
  warn: "bg-accent-soft text-accent border-accent/40",
  danger: "bg-danger-soft text-danger border-danger/40",
  ok: "bg-success-soft text-success border-success/40",
};

export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: BadgeTone;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}
