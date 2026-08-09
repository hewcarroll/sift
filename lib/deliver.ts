/**
 * Send the brief somewhere. Plain `fetch`, no SDKs, no retries.
 *
 * Three channels, and the important property is what happens when they are not
 * configured: nothing fails. An unconfigured channel reports `skipped` and names
 * the exact environment variable that would turn it on. That is the difference
 * between software you can hand to a client today and software that needs a
 * setup meeting first.
 *
 * `deliver` never throws.
 */

import {
  getEmailFrom,
  getEmailTo,
  getResendKey,
  getSiteUrl,
  getWebhookUrl,
  isEmailConfigured,
  isWebhookConfigured,
} from "@/lib/config";
import { toWebhookPayload } from "@/lib/render";
import type { DeliveryReport, RunResult } from "@/lib/types";

const TIMEOUT_MS = 10_000;

async function post(url: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

function failureDetail(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "TimeoutError") return `no response within ${TIMEOUT_MS / 1000}s`;
    return error.message;
  }
  return String(error);
}

export async function deliver(
  result: RunResult,
  markdown: string,
): Promise<DeliveryReport[]> {
  const payload = toWebhookPayload(result, markdown);
  const reports: DeliveryReport[] = [];

  // 1. The built-in receiver. Always attempted so a zero-config demo still
  //    proves a real HTTP round trip rather than claiming one.
  const inboxUrl = `${getSiteUrl()}/api/sink`;
  try {
    const res = await post(inboxUrl, payload);
    reports.push({
      channel: "inbox",
      status: res.ok ? "sent" : "failed",
      detail: res.ok
        ? "delivered to the built-in receiver — open /sink to read it"
        : `receiver returned ${res.status}`,
    });
  } catch (error) {
    reports.push({
      channel: "inbox",
      status: "failed",
      detail: `${inboxUrl} — ${failureDetail(error)}`,
    });
  }

  // 2. The client's real webhook (Slack-compatible).
  if (!isWebhookConfigured()) {
    reports.push({
      channel: "webhook",
      status: "skipped",
      detail: "set BRIEF_WEBHOOK_URL to post this to Slack or any webhook",
    });
  } else {
    try {
      const res = await post(getWebhookUrl(), payload);
      reports.push({
        channel: "webhook",
        status: res.ok ? "sent" : "failed",
        detail: res.ok ? `posted to ${hostOf(getWebhookUrl())}` : `endpoint returned ${res.status}`,
      });
    } catch (error) {
      reports.push({ channel: "webhook", status: "failed", detail: failureDetail(error) });
    }
  }

  // 3. Email via Resend.
  if (!isEmailConfigured()) {
    reports.push({
      channel: "email",
      status: "skipped",
      detail: "set RESEND_API_KEY and BRIEF_EMAIL_TO to email this brief",
    });
  } else {
    try {
      const res = await post(
        "https://api.resend.com/emails",
        {
          from: getEmailFrom(),
          to: [getEmailTo()],
          subject: result.brief?.headline ?? `${result.profileLabel} — operations brief`,
          text: markdown,
        },
        { Authorization: `Bearer ${getResendKey()}` },
      );
      reports.push({
        channel: "email",
        status: res.ok ? "sent" : "failed",
        detail: res.ok ? `emailed to ${getEmailTo()}` : `Resend returned ${res.status}`,
      });
    } catch (error) {
      reports.push({ channel: "email", status: "failed", detail: failureDetail(error) });
    }
  }

  return reports;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "the configured endpoint";
  }
}
