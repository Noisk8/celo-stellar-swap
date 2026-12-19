/**
 * Almacén de JWT de autenticación (SEP-10) — SOLO servidor.
 *
 * Seguridad:
 *  - Los tokens viven únicamente en memoria del proceso, atados a un orderId.
 *  - Nunca se envían al cliente, nunca se persisten y nunca se loguean.
 *  - Expiran solos (TTL) y se borran al cancelar la orden.
 */

interface JwtEntry {
  token: string;
  expiresAt: number;
}

const GLOBAL_KEY = "__cso_vank_jwt_store__";

function store(): Map<string, JwtEntry> {
  const g = globalThis as unknown as Record<string, Map<string, JwtEntry> | undefined>;
  if (!g[GLOBAL_KEY]) g[GLOBAL_KEY] = new Map();
  return g[GLOBAL_KEY]!;
}

export function setAuthToken(orderId: string, token: string, ttlMs: number): void {
  store().set(orderId, { token, expiresAt: Date.now() + ttlMs });
}

export function getAuthToken(orderId: string): string | null {
  const entry = store().get(orderId);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    store().delete(orderId);
    return null;
  }
  return entry.token;
}

export function clearAuthToken(orderId: string): void {
  store().delete(orderId);
}
