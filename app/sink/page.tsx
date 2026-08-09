import Link from "next/link";
import { connection } from "next/server";

import { SinkControls } from "@/components/SinkControls";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { list } from "@/lib/sink-store";

export default async function SinkPage() {
  // The store is mutable module state, so this page must render per request
  // rather than being prerendered at build time.
  await connection();
  const items = list();

  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-10 sm:py-14">
      <header className="mb-6">
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight">receiver</h1>
          <Badge tone="brand">{items.length} received</Badge>
        </div>
        <p className="text-sm leading-relaxed text-fg/80">
          The built-in webhook endpoint at{" "}
          <span className="font-mono text-brand">POST /api/sink</span>. Every run posts
          here, so the delivery step is a real HTTP round trip even with nothing
          configured.
        </p>
        <p className="mt-2 text-xs text-faint">
          Storage is in-memory: it clears on restart, and on a serverless deployment
          each instance keeps its own copy. This is a demo receiver, not an inbox.
        </p>
        <SinkControls />
      </header>

      {items.length === 0 ? (
        <Card>
          <p className="text-sm text-muted">
            Nothing here yet. Build a brief on the{" "}
            <Link href="/" className="text-brand underline">
              main page
            </Link>{" "}
            and it will land here.
          </p>
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {items.map((item) => (
            <Card key={item.id}>
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-faint">
                <Badge tone="ok">received</Badge>
                <span className="font-mono">{item.receivedAt}</span>
              </div>
              {item.headline ? (
                <p className="mb-3 text-sm font-semibold">{item.headline}</p>
              ) : null}
              <details>
                <summary className="cursor-pointer text-xs text-muted hover:text-brand">
                  raw payload
                </summary>
                <div className="scroll-x mt-2">
                  <pre className="rounded-lg border border-line-soft bg-bg p-3 font-mono text-[11px] leading-relaxed text-fg/80">
                    {JSON.stringify(item.payload, null, 2)}
                  </pre>
                </div>
              </details>
            </Card>
          ))}
        </div>
      )}
    </main>
  );
}
