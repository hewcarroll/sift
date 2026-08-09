"use client";

import Link from "next/link";
import { useRef, useState } from "react";

import { BriefView } from "@/components/BriefView";
import { Button } from "@/components/ui/Button";
import type { RunResult } from "@/lib/types";

export interface ProfileOption {
  id: string;
  label: string;
  description: string;
}

const MAX_BYTES = 1_000_000;

export function RunForm({
  profiles,
  defaultProfileId,
}: {
  profiles: ProfileOption[];
  defaultProfileId: string;
}) {
  const [profileId, setProfileId] = useState(defaultProfileId);
  const [ask, setAsk] = useState("");
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const active = profiles.find((p) => p.id === profileId);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    const form = new FormData();
    const file = fileRef.current?.files?.[0];
    if (file) {
      if (file.size > MAX_BYTES) {
        setError(
          `${file.name} is ${Math.round(file.size / 1024)} KB. This demo caps input at ${
            MAX_BYTES / 1000
          } KB — use the CLI for anything larger.`,
        );
        setBusy(false);
        return;
      }
      form.set("file", file);
    } else if (text.trim()) {
      form.set("text", text);
    } else {
      setError("Choose a file or paste some data first.");
      setBusy(false);
      return;
    }
    form.set("profile", profileId);
    form.set("ask", ask);

    try {
      const response = await fetch("/api/run", { method: "POST", body: form });
      const body = await response.json();
      if (!response.ok) {
        setError(body?.error ?? `Request failed with ${response.status}.`);
        setResult(null);
      } else {
        setResult(body.result as RunResult);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setResult(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={submit} className="rounded-xl border border-line bg-surface p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium uppercase tracking-wide text-muted">
              Business profile
            </span>
            <select
              value={profileId}
              onChange={(event) => setProfileId(event.target.value)}
              className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm"
            >
              {profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.label}
                </option>
              ))}
            </select>
            {active ? (
              <span className="text-xs text-faint">{active.description}</span>
            ) : null}
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium uppercase tracking-wide text-muted">
              Messy file
            </span>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.tsv,.txt,text/csv,text/plain"
              onChange={(event) =>
                setFileName(event.target.files?.[0]?.name ?? null)
              }
              className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm file:mr-3 file:rounded file:border-0 file:bg-line file:px-2 file:py-1 file:text-xs file:text-fg"
            />
            <span className="text-xs text-faint">
              {fileName ? `${fileName} selected` : "CSV, TSV, or a plain text dump"}
            </span>
          </label>
        </div>

        <label className="mt-4 flex flex-col gap-1.5">
          <span className="text-xs font-medium uppercase tracking-wide text-muted">
            …or paste it
          </span>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={4}
            placeholder="Paste a CSV, or a wall of notes, emails, voicemail transcripts…"
            className="rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-xs"
          />
        </label>

        <label className="mt-4 flex flex-col gap-1.5">
          <span className="text-xs font-medium uppercase tracking-wide text-muted">
            Anything else you want to know?
          </span>
          <input
            value={ask}
            onChange={(event) => setAsk(event.target.value)}
            placeholder="e.g. which customers came back more than once?"
            className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm"
          />
          <span className="text-xs text-faint">
            Appended to the prompt and answered into a dedicated field in the output
            schema. This is the whole mechanism — no magic.
          </span>
        </label>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy}>
            {busy ? "Sifting…" : "Build the brief"}
          </Button>
          <Link href="/sink" className="text-xs text-muted underline hover:text-brand">
            open the receiver
          </Link>
        </div>

        {error ? (
          <p className="mt-4 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-sm text-danger">
            {error}
          </p>
        ) : null}
      </form>

      {result ? <BriefView result={result} /> : null}
    </div>
  );
}
