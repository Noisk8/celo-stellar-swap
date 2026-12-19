/**
 * Almacén de órdenes en memoria del servidor (demo y sesiones de integración).
 *
 * - Solo se persiste lo mínimo: la llave Bre-B completa NUNCA se guarda,
 *   solo su máscara (`brebKeyMasked`). Tampoco se guardan JWT ni documentos.
 * - El cliente guarda un snapshot en localStorage para reanudar tras recargar;
 *   al reconectar, el servidor reconcilia con `rehydrateOrder` si perdió la
 *   orden (reinicio del proceso en demo). En integración el snapshot del
 *   cliente no puede inventar un estado `paid`: se valida consistencia.
 */

import type { Order } from "./machine";
import { ORDER_STATE_LABELS, type OrderState } from "./machine";

const GLOBAL_KEY = "__cso_order_store__";

interface StoreShape {
  orders: Map<string, Order>;
}

function store(): StoreShape {
  const g = globalThis as unknown as Record<string, StoreShape | undefined>;
  if (!g[GLOBAL_KEY]) g[GLOBAL_KEY] = { orders: new Map() };
  return g[GLOBAL_KEY]!;
}

const ORDER_ID_RE = /^[a-zA-Z0-9_-]{8,80}$/;

export function isValidOrderId(id: string): boolean {
  return ORDER_ID_RE.test(id);
}

export function saveOrder(order: Order): Order {
  const now = Date.now();
  const stored: Order = { ...order, updatedAt: now };
  store().orders.set(order.id, stored);
  // Cota simple para demo: máx 500 órdenes en memoria.
  if (store().orders.size > 500) {
    const oldest = store().orders.keys().next().value;
    if (oldest && oldest !== order.id) store().orders.delete(oldest);
  }
  return stored;
}

export function getOrder(id: string): Order | null {
  return store().orders.get(id) ?? null;
}

export function listOrders(): Order[] {
  return [...store().orders.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export function deleteOrder(id: string): boolean {
  return store().orders.delete(id);
}

/** Solo para tests. */
export function resetOrderStore(): void {
  store().orders.clear();
}

const VALID_STATES = new Set(Object.keys(ORDER_STATE_LABELS));
const SCENARIOS = new Set(["none", "wrong-issuer", "no-receipt", "refund"]);

/**
 * Valida y rehidrata un snapshot enviado por el cliente (tras recargar).
 * Reglas:
 *  - Si la orden ya existe en el servidor, se devuelve la del servidor
 *    (el snapshot del cliente nunca sobreescribe estado del servidor).
 *  - Si no existe, se valida la forma y la consistencia de estados:
 *    `paid` exige retiro + `providerStatus === "completed"`;
 *    `stellar_received`/`breb_pending` exigen recibo verificado;
 *    `breb_pending` exige retiro. Cualquier inconsistencia se rechaza.
 */
export function rehydrateOrder(
  snapshot: unknown,
): { ok: true; order: Order; existed: boolean } | { ok: false; error: string } {
  if (!snapshot || typeof snapshot !== "object") {
    return { ok: false, error: "Snapshot de orden inválido." };
  }
  const raw = snapshot as Partial<Order>;
  if (typeof raw.id !== "string" || !isValidOrderId(raw.id)) {
    return { ok: false, error: "Id de orden inválido." };
  }
  const existing = getOrder(raw.id);
  if (existing) return { ok: true, order: existing, existed: true };

  if (raw.mode !== "demo" && raw.mode !== "integration") {
    return { ok: false, error: "Modo de orden inválido." };
  }
  if (typeof raw.state !== "string" || !VALID_STATES.has(raw.state)) {
    return { ok: false, error: "Estado de orden inválido." };
  }
  const state = raw.state as OrderState;
  if (!raw.quote || typeof raw.quote !== "object" || raw.quote.netCop === undefined) {
    return { ok: false, error: "Cotización de la orden inválida." };
  }
  if (typeof raw.usdcIssuer !== "string" || typeof raw.amountInCopm !== "string") {
    return { ok: false, error: "Datos de la orden inválidos." };
  }
  const rank: Record<OrderState, number> = {
    quoted: 0,
    swap_confirmed: 1,
    bridge_pending: 2,
    stellar_received: 3,
    breb_pending: 4,
    paid: 5,
    failed: -1,
    refund_pending: -1,
  };
  if (rank[state] >= rank.stellar_received && state !== "failed" && state !== "refund_pending") {
    if (!raw.receipt || (raw.receipt as { verified?: boolean }).verified !== true) {
      return {
        ok: false,
        error: "Snapshot inconsistente: estado posterior a Stellar sin recibo verificado.",
      };
    }
  }
  if (rank[state] >= rank.breb_pending && state !== "failed" && state !== "refund_pending") {
    if (!raw.withdrawal || typeof raw.withdrawal !== "object") {
      return {
        ok: false,
        error: "Snapshot inconsistente: estado con retiro sin ticket de retiro.",
      };
    }
  }
  if (state === "paid") {
    if (raw.providerStatus !== "completed") {
      return {
        ok: false,
        error: "Snapshot inconsistente: pagado sin confirmación completed del proveedor.",
      };
    }
  }
  if (
    raw.scenario !== undefined &&
    (typeof raw.scenario !== "string" || !SCENARIOS.has(raw.scenario))
  ) {
    return { ok: false, error: "Escenario inválido." };
  }
  if (raw.brebKeyMasked !== null && raw.brebKeyMasked !== undefined && typeof raw.brebKeyMasked !== "string") {
    return { ok: false, error: "Máscara Bre-B inválida." };
  }
  // Elimina cualquier campo no permitido (p.ej. llave completa) del snapshot.
  const {
    brebKey: _forbiddenBrebKey,
    ...rest
  } = raw as Order & { brebKey?: unknown };
  void _forbiddenBrebKey;
  const order: Order = {
    id: raw.id,
    createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
    updatedAt: Date.now(),
    mode: raw.mode,
    simulated: Boolean(raw.simulated),
    state,
    amountInCopm: raw.amountInCopm,
    quote: raw.quote,
    celoAddress: raw.celoAddress ?? null,
    stellarAddress: raw.stellarAddress ?? null,
    usdcIssuer: raw.usdcIssuer,
    brebKeyMasked: raw.brebKeyMasked ?? null,
    steps: Array.isArray(raw.steps) ? raw.steps : [],
    stepsDone: raw.stepsDone && typeof raw.stepsDone === "object" ? raw.stepsDone : {},
    bridgeReportedCompleted: Boolean(raw.bridgeReportedCompleted),
    receipt: raw.receipt ?? null,
    withdrawal: raw.withdrawal ?? null,
    providerStatus: raw.providerStatus ?? null,
    scenario: (raw.scenario as Order["scenario"]) ?? "none",
    error: raw.error ?? null,
    history: Array.isArray(raw.history) ? raw.history : [{ state, at: Date.now() }],
  };
  // `rest` se referencia para que el destructuring no quede sin uso.
  void rest;
  store().orders.set(order.id, order);
  return { ok: true, order, existed: false };
}
