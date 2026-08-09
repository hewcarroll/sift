/**
 * Brief profiles — the configurable surface.
 *
 * A profile is everything that makes the same pipeline produce a different
 * business's report: which columns to look for, which of them are money/dates,
 * the category vocabulary, what counts as needing attention, and the tone.
 *
 * Adding a client type is adding one object here. Nothing else changes.
 */

export interface Profile {
  id: string;
  label: string;
  description: string;
  /**
   * logical field -> candidate header names. Matching is fuzzy (case- and
   * punctuation-insensitive, substring-tolerant), so "Date Rec'd " finds "date".
   */
  fields: Record<string, string[]>;
  moneyFields: string[];
  dateFields: string[];
  phoneFields: string[];
  /**
   * Serial/identity fields excluded from duplicate detection. Two rows that
   * differ only by ticket number are still the same job billed twice.
   */
  identityFields: string[];
  /** Logical field holding the free text the model categorizes. */
  textField: string;
  /** Logical field summed per category in the rollup. */
  rollupField: string;
  /** Logical fields worth a top-N frequency count. */
  frequencyFields: string[];
  categories: string[];
  /**
   * Keywords per category, used ONLY by the no-model fallback. When a key is
   * present the model does this job far better; these exist so the app still
   * produces something honest with nothing configured.
   */
  categoryHints: Record<string, string[]>;
  /** Prose hints handed to the model about what deserves attention. */
  attentionRules: string[];
  tone: string;
}

export const PROFILES: Profile[] = [
  {
    id: "marine",
    label: "Marine / powersports service shop",
    description:
      "Repair-order log from a boat or powersports shop. Groups work by system, surfaces stalled jobs and margin risk.",
    fields: {
      job: ["job #", "job", "job no", "ro", "ro #", "work order", "wo"],
      date: ["date rec'd", "date received", "date", "opened", "date in"],
      customer: ["customer", "client", "account", "name"],
      phone: ["phone", "tel", "telephone", "mobile", "contact"],
      description: ["problem description", "problem", "description", "complaint", "notes", "issue"],
      labor: ["labor $", "labor", "labour", "labor cost"],
      parts: ["parts $", "parts", "parts cost", "materials"],
      total: ["total", "total $", "amount", "invoice total", "grand total"],
      status: ["status", "state", "stage"],
      tech: ["tech", "technician", "assigned", "mechanic"],
    },
    moneyFields: ["labor", "parts", "total"],
    dateFields: ["date"],
    phoneFields: ["phone"],
    identityFields: ["job"],
    textField: "description",
    rollupField: "total",
    frequencyFields: ["status", "tech", "customer"],
    categories: [
      "engine",
      "drivetrain",
      "electrical",
      "hull-and-cosmetic",
      "plumbing-and-pumps",
      "trailer",
      "routine-maintenance",
    ],
    categoryHints: {
      engine: ["start", "crank", "fire", "carb", "fuel", "overheat", "spark", "ignition", "compression", "wot", "ethanol"],
      drivetrain: ["lower unit", "outdrive", "prop", "shift", "gear", "bellows", "gimbal", "tilt", "trim", "reverse", "linkage", "steering"],
      electrical: ["battery", "wiring", "harness", "nav light", "vhf", "radio", "switch", "charge", "alternator", "corroded"],
      "hull-and-cosmetic": ["hull", "gelcoat", "blister", "wax", "paint", "transom", "scratch", "buff", "soft spot"],
      "plumbing-and-pumps": ["bilge", "pump", "livewell", "impeller", "water pump", "hose", "vent", "tank", "float"],
      trailer: ["trailer", "bearing", "winch", "axle"],
      "routine-maintenance": ["annual", "service", "oil change", "inspection", "repack"],
    },
    attentionRules: [
      "Jobs sitting in a waiting-on-parts or open state are the shop's biggest cash drag — call them out.",
      "A customer appearing several times in a short window may be a comeback (rework), not a loyal customer. Flag it as worth checking.",
      "A job whose parts cost is zero but whose labor is high may be a mis-keyed ticket.",
      "Negative or zero totals usually mean a credit, a warranty job, or a data-entry error.",
      "Work with no technician assigned cannot be scheduled.",
    ],
    tone:
      "Plain, direct, and practical. You are writing for a shop owner who is on the floor, not at a desk. No corporate filler.",
  },
  {
    id: "generic",
    label: "Generic small-business log",
    description:
      "Any dated transaction or job log. Broad category set, minimal assumptions about column names.",
    fields: {
      date: ["date", "created", "opened", "timestamp", "day"],
      customer: ["customer", "client", "account", "name", "company"],
      phone: ["phone", "tel", "mobile", "contact"],
      description: ["description", "notes", "details", "item", "service", "problem", "summary"],
      total: ["total", "amount", "price", "revenue", "value", "cost"],
      status: ["status", "state", "stage"],
    },
    moneyFields: ["total"],
    dateFields: ["date"],
    phoneFields: ["phone"],
    identityFields: [],
    textField: "description",
    rollupField: "total",
    frequencyFields: ["status", "customer"],
    categories: [
      "sales",
      "service",
      "support",
      "billing",
      "logistics",
      "internal",
    ],
    categoryHints: {
      sales: ["quote", "order", "purchase", "sale", "invoice", "deal"],
      service: ["repair", "fix", "install", "service", "maintenance", "job"],
      support: ["question", "help", "issue", "complaint", "problem", "call"],
      billing: ["payment", "refund", "charge", "billing", "credit", "balance"],
      logistics: ["delivery", "shipping", "pickup", "transport", "freight"],
      internal: ["admin", "internal", "training", "meeting", "review"],
    },
    attentionRules: [
      "Anything still open or unresolved at the end of the period deserves a mention.",
      "Unusually large or unusually small amounts are worth a second look.",
      "A repeated customer in a short window may indicate an unresolved problem.",
    ],
    tone: "Plain and neutral. Short sentences. No jargon.",
  },
];

export const DEFAULT_PROFILE_ID = "marine";

export function getProfile(id: string | undefined | null): Profile {
  const found = PROFILES.find((p) => p.id === id);
  if (found) return found;
  const fallback = PROFILES.find((p) => p.id === DEFAULT_PROFILE_ID);
  if (!fallback) throw new Error("No profiles defined");
  return fallback;
}
