/**
 * Caché en memoria de cotizaciones emitidas por el servidor (TTL corto).
 * Permite que la creación de la orden use la cotización EXACTA que emitió
 * el servidor (no un monto alterado por el cliente).
 */

import type { ComposedQuote } from "@/lib/quote";

const GLOBAL_KEY = "__cso_quote_store__";
const MAX_ENTRIES = 500;
const MAX_AGE_MS = 15 * 60 * 1000; // más que cualquier vigencia real

interface Entry {
  quote: ComposedQuote;
  storedAt: number;
}

function store(): Map<string, Entry> {
  const g = globalThis as unknown as Record<string, Map<string, Entry> | undefined>;
  if (!g[GLOBAL_KEY]) g[GLOBAL_KEY] = new Map();
  return g[GLOBAL_KEY]!;
}

export function saveQuote(quote: ComposedQuote): void {
  const s = store();
  s.set(quote.quoteId, { quote, storedAt: Date.now() });
  const now = Date.now();
  for (const [k, v] of s) {
    if (now - v.storedAt > MAX_AGE_MS) s.delete(k);
  }
  while (s.size > MAX_ENTRIES) {
    const oldest = s.keys().next().value;
    if (!oldest) break;
    s.delete(oldest);
  }
}

export function getStoredQuote(quoteId: string): ComposedQuote | null {
  const e = store().get(quoteId);
  if (!e) return null;
  if (Date.now() - e.storedAt > MAX_AGE_MS) {
    store().delete(quoteId);
    return null;
  }
  return e.quote;
}

/** Solo para tests. */
export function resetQuoteStore(): void {
  store().clear();
}
