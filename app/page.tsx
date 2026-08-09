import { RunForm } from "@/components/RunForm";
import { Badge } from "@/components/ui/Badge";
import { getModel, getProvider } from "@/lib/config";
import { DEFAULT_PROFILE_ID, PROFILES } from "@/lib/profiles";

export default function Home() {
  // Read server-side, handed to the client as plain props — no key ever crosses.
  const provider = getProvider();
  const model = getModel();

  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-10 sm:py-14">
      <header className="mb-8">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">sift</h1>
          <Badge tone="brand">{provider}</Badge>
          {provider === "anthropic" ? <Badge>{model}</Badge> : null}
        </div>
        <p className="text-sm leading-relaxed text-fg/80">
          Drop in the export a small business actually has — inconsistent dates, money
          typed six ways, duplicate rows, a stray byte-order mark — and get back a
          structured brief, delivered to a webhook or an inbox.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Every figure is computed in TypeScript. The model only assigns categories,
          picks what needs a human, and writes the prose — then its prose is checked
          back against the computed facts, and anything it invented gets flagged.
        </p>
        {provider === "offline" ? (
          <p className="mt-3 rounded-lg border border-accent/40 bg-accent-soft px-3 py-2 text-xs text-fg/90">
            No <span className="font-mono">ANTHROPIC_API_KEY</span> is set, so the
            categories below come from keyword matching and the summary is templated —
            not from a model. The deterministic half is identical either way.
          </p>
        ) : null}
      </header>

      <RunForm
        profiles={PROFILES.map((p) => ({
          id: p.id,
          label: p.label,
          description: p.description,
        }))}
        defaultProfileId={DEFAULT_PROFILE_ID}
      />

      <footer className="mt-10 border-t border-line-soft pt-5 text-xs text-faint">
        <p>
          Try <span className="font-mono">fixtures/messy-jobs.csv</span> from the repo.
          The CLI runs the same pipeline:{" "}
          <span className="font-mono">npm run brief -- fixtures/messy-jobs.csv</span>
        </p>
      </footer>
    </main>
  );
}
