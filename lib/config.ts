/**
 * Central config + feature detection.
 *
 * The whole app must build and run with ZERO env vars. Nothing here throws and
 * nothing is required — each integration activates only when its key is present,
 * and every call site asks these predicates first. That is what lets the demo
 * work on a laptop with nothing configured and on a deployment with everything.
 */

import type { ProviderId } from "@/lib/types";

// ------------------------------------------------------------------ model

export function getAnthropicKey(): string {
  return process.env.ANTHROPIC_API_KEY ?? "";
}

export function isClaudeConfigured(): boolean {
  return Boolean(getAnthropicKey());
}

/**
 * Sonnet 5 by default: this task is classification plus four sentences of
 * prose, and Opus 5 runs adaptive thinking by default, which costs seconds of
 * latency this workload does not need. Override with BRIEF_MODEL.
 */
export function getModel(): string {
  return process.env.BRIEF_MODEL ?? "claude-sonnet-5";
}

/** An OpenAI-compatible endpoint (llama-server, Ollama) for local inference. */
export function getLocalBaseUrl(): string {
  return process.env.BRIEF_LOCAL_BASE_URL ?? "";
}

export function getLocalModel(): string {
  return process.env.BRIEF_LOCAL_MODEL ?? "local-model";
}

export function isLocalConfigured(): boolean {
  return Boolean(getLocalBaseUrl());
}

/**
 * Which inference path runs. BRIEF_PROVIDER forces one; otherwise the best
 * available wins, and "offline" is always available so there is no failure mode
 * where the app cannot produce a brief.
 */
export function getProvider(): ProviderId {
  const forced = process.env.BRIEF_PROVIDER;
  if (forced === "anthropic" || forced === "local" || forced === "offline") {
    return forced;
  }
  if (isClaudeConfigured()) return "anthropic";
  if (isLocalConfigured()) return "local";
  return "offline";
}

/**
 * Public list prices, USD per million tokens. Deliberately the standard rate,
 * not Sonnet 5's promotional rate — a cost readout should never flatter itself.
 */
const PRICING: Record<string, { input: number; output: number }> = {
  "claude-opus-5": { input: 5, output: 25 },
  "claude-sonnet-5": { input: 3, output: 15 },
  "claude-haiku-4-5": { input: 1, output: 5 },
  "claude-opus-4-8": { input: 5, output: 25 },
};

export function priceFor(model: string): { input: number; output: number } | null {
  return PRICING[model] ?? null;
}

// --------------------------------------------------------------- delivery

export function getWebhookUrl(): string {
  return process.env.BRIEF_WEBHOOK_URL ?? "";
}

export function isWebhookConfigured(): boolean {
  return Boolean(getWebhookUrl());
}

export function getResendKey(): string {
  return process.env.RESEND_API_KEY ?? "";
}

export function getEmailTo(): string {
  return process.env.BRIEF_EMAIL_TO ?? "";
}

export function getEmailFrom(): string {
  // Resend's shared sender needs no domain verification, but only delivers to
  // the account owner's own address. Fine for a demo; stated in the README.
  return process.env.BRIEF_EMAIL_FROM ?? "onboarding@resend.dev";
}

export function isEmailConfigured(): boolean {
  return Boolean(getResendKey() && getEmailTo());
}

export function getSiteUrl(): string {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  return "http://localhost:3000";
}

/** Vercel's filesystem is read-only outside /tmp, and /tmp does not persist. */
export function canWriteRunLog(): boolean {
  return !process.env.VERCEL;
}
