"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { Button } from "@/components/ui/Button";

/**
 * Refresh controls for the receiver.
 *
 * Polling calls `router.refresh()` rather than fetching into local state, so the
 * server component stays the single source of truth and there is no client-side
 * cache to drift out of sync.
 */
export function SinkControls() {
  const router = useRouter();

  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(timer);
  }, [router]);

  async function clearAll() {
    await fetch("/api/sink", { method: "DELETE" });
    router.refresh();
  }

  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <Button type="button" onClick={() => router.refresh()}>
        Refresh
      </Button>
      <button
        type="button"
        onClick={() => void clearAll()}
        className="text-xs text-muted underline hover:text-danger"
      >
        clear
      </button>
      <Link href="/" className="text-xs text-muted underline hover:text-brand">
        back to sift
      </Link>
    </div>
  );
}
