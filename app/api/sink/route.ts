/**
 * The built-in webhook receiver.
 *
 * Its whole reason to exist: with nothing configured, `deliver()` still makes a
 * real HTTP POST to a real endpoint, and /sink shows what arrived. A demo that
 * says "delivered" without anything receiving it is a demo that is lying.
 */

import { clear, list, record } from "@/lib/sink-store";

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "expected a JSON body" }, { status: 400 });
  }
  const item = record(payload);
  return Response.json({ ok: true, id: item.id, receivedAt: item.receivedAt });
}

export async function GET() {
  return Response.json({ items: list() });
}

export async function DELETE() {
  clear();
  return Response.json({ ok: true });
}
