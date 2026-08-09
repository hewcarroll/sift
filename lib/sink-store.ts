/**
 * The built-in webhook receiver's storage.
 *
 * Deliberately in-memory: it exists so a zero-config demo can prove a real HTTP
 * round trip, not to be a durable inbox. It resets on reload, and on a
 * serverless deployment each instance has its own copy. The UI says so.
 */

export interface SinkItem {
  id: string;
  receivedAt: string;
  headline: string;
  payload: unknown;
}

const MAX_ITEMS = 20;

// Survives hot-reload in dev, which otherwise clears the inbox mid-demo.
const globalForSink = globalThis as unknown as { __siftSink?: SinkItem[] };
const items: SinkItem[] = (globalForSink.__siftSink ??= []);

export function record(payload: unknown): SinkItem {
  const headline =
    typeof payload === "object" && payload !== null && "text" in payload
      ? String((payload as { text?: unknown }).text ?? "")
      : "";
  const item: SinkItem = {
    id: `${Date.now().toString(36)}-${items.length}`,
    receivedAt: new Date().toISOString(),
    headline,
    payload,
  };
  items.unshift(item);
  if (items.length > MAX_ITEMS) items.length = MAX_ITEMS;
  return item;
}

export function list(): SinkItem[] {
  return items;
}

export function clear(): void {
  items.length = 0;
}
