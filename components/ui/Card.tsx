import type { ReactNode } from "react";

export function Card({
  title,
  subtitle,
  children,
}: {
  title?: string;
  subtitle?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-line bg-surface p-5">
      {title ? (
        <header className="mb-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
            {title}
          </h2>
          {subtitle ? <p className="mt-1 text-sm text-faint">{subtitle}</p> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}
