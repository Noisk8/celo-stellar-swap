/**
 * Máquina de estados de una orden (pura y testeable).
 *
 * Secuencia feliz:
 *   quoted → swap_confirmed → bridge_pending → stellar_received
 *          → breb_pending → paid
 * Fallas:
 *   failed (terminal para el intento) o refund_pending (devolución pendiente
 *   cuando el proveedor informa reembolso).
 *
 * Guardas clave:
 *  - `stellar_received` SOLO se alcanza con un recibo verificado en Stellar:
 *    red correcta, emisor USDC oficial del ambiente, destino = cuenta del
 *    usuario y monto >= mínimo. "El puente dijo completed" NO basta.
 *  - `paid` SOLO se alcanza con confirmación `completed` del proveedor de
 *    off-ramp. Un pago en Stellar por sí solo no marca pagado.
 *  - Idempotencia: cada paso tiene una clave en `stepsDone`. Reintentar un
 *    paso ya hecho devuelve la misma referencia y NO ejecuta nada de nuevo
 *    (nunca dos retiros ni dos envíos para la misma orden).
 */

import type { ComposedQuote } from "@/lib/quote";
import type { ReceiptCheck } from "@/lib/stellar/service";
import type { ProviderTxStatus, WithdrawalTicket } from "@/lib/providers/types";

export type OrderState =
  | "quoted"
  | "swap_confirmed"
  | "bridge_pending"
  | "stellar_received"
  | "breb_pending"
  | "paid"
  | "failed"
  | "refund_pending";

export const ORDER_STATE_LABELS: Record<OrderState, string> = {
  quoted: "Cotizado",
  swap_confirmed: "Swap confirmado",
  bridge_pending: "Puente en curso",
  stellar_received: "USDC recibido en Stellar",
  breb_pending: "Pago Bre-B pendiente",
  paid: "Abonado",
  failed: "Fallido",
  refund_pending: "Devolución pendiente",
};

export const ORDER_STATE_ORDER: OrderState[] = [
  "quoted",
  "swap_confirmed",
  "bridge_pending",
  "stellar_received",
  "breb_pending",
  "paid",
];

export class OrderTransitionError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "OrderTransitionError";
  }
}

export type DemoScenario = "none" | "wrong-issuer" | "no-receipt" | "refund";

export interface OrderStep {
  step: string;
  ref: string;
  at: number;
  simulated: boolean;
}

export interface OrderHistoryEntry {
  state: OrderState;
  at: number;
  note?: string;
}

export interface Order {
  id: string;
  createdAt: number;
  updatedAt: number;
  mode: "demo" | "integration";
  simulated: boolean;
  state: OrderState;
  amountInCopm: string;
  quote: ComposedQuote;
  celoAddress: string | null;
  stellarAddress: string | null;
  usdcIssuer: string;
  brebKeyMasked: string | null;
  steps: OrderStep[];
  stepsDone: Record<string, string>;
  bridgeReportedCompleted: boolean;
  receipt: ReceiptCheck | null;
  withdrawal: WithdrawalTicket | null;
  providerStatus: string | null;
  scenario: DemoScenario;
  error: string | null;
  history: OrderHistoryEntry[];
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function touch(order: Order, now: number, state: OrderState, note?: string): void {
  order.updatedAt = now;
  order.state = state;
  order.history.push(note ? { state, at: now, note } : { state, at: now });
}

function ensureStep(
  order: Order,
  step: string,
  makeRef: () => string,
  now: number,
): { ref: string; created: boolean } {
  const existing = order.stepsDone[step];
  if (existing) return { ref: existing, created: false };
  const ref = makeRef();
  order.stepsDone[step] = ref;
  order.steps.push({ step, ref, at: now, simulated: order.simulated });
  return { ref, created: true };
}

/** Referencias de simulación: SIEMPRE prefijo SIM-, nunca hashes reales. */
export function simRef(kind: string, orderId: string): string {
  const id = orderId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10).toUpperCase();
  switch (kind) {
    case "swap":
      return `SIM-SWAP-${id}`;
    case "bridge":
      return `SIM-BRIDGE-${id}`;
    case "stellar-tx":
      return `SIM-STELLAR-PAY-${id}`;
    case "withdrawal":
      return `SIM-BREB-WD-${id}`;
    case "provider":
      return `SIM-BREB-PAY-${id}`;
    case "auth":
      return `SIM-SEP10-${id}`;
    default:
      return `SIM-${kind.toUpperCase()}-${id}`;
  }
}

function integrationRef(kind: string): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `REQ-${kind.toUpperCase()}-${rand.toUpperCase()}`;
}

export function makeStepRef(order: Pick<Order, "simulated" | "id">, kind: string): string {
  return order.simulated ? simRef(kind, order.id) : integrationRef(kind);
}

export function createOrderRecord(input: {
  id: string;
  now: number;
  quote: ComposedQuote;
  celoAddress?: string | null;
  stellarAddress?: string | null;
  usdcIssuer: string;
  scenario?: DemoScenario;
}): Order {
  const now = input.now;
  const quote = clone(input.quote);
  const order: Order = {
    id: input.id,
    createdAt: now,
    updatedAt: now,
    mode: quote.mode,
    simulated: quote.simulated,
    state: "quoted",
    amountInCopm: quote.amountInCopm,
    quote,
    celoAddress: input.celoAddress ?? null,
    stellarAddress: input.stellarAddress ?? null,
    usdcIssuer: input.usdcIssuer,
    brebKeyMasked: null,
    steps: [],
    stepsDone: {},
    bridgeReportedCompleted: false,
    receipt: null,
    withdrawal: null,
    providerStatus: null,
    scenario: input.scenario ?? "none",
    error: null,
    history: [{ state: "quoted", at: now }],
  };
  return order;
}

const TERMINAL: OrderState[] = ["paid", "failed", "refund_pending"];

export function isTerminal(state: OrderState): boolean {
  return TERMINAL.includes(state);
}

const RANK: Record<OrderState, number> = {
  quoted: 0,
  swap_confirmed: 1,
  bridge_pending: 2,
  stellar_received: 3,
  breb_pending: 4,
  paid: 5,
  failed: -1,
  refund_pending: -1,
};

/** ¿El estado actual está en o más allá de `state` en la secuencia feliz? */
export function atLeast(current: OrderState, state: OrderState): boolean {
  if (current === "failed" || current === "refund_pending") return false;
  return RANK[current] >= RANK[state];
}

/**
 * Paso 1: confirmar el swap (firma de la transacción en Celo).
 * Requiere cotización vigente y direcciones presentes.
 */
export function confirmSwap(
  order: Order,
  input: { now: number; freshQuote: boolean },
): Order {
  if (order.state === "failed" || order.state === "refund_pending") {
    throw new OrderTransitionError(
      "INVALID_STATE",
      `No se puede confirmar el swap en estado ${ORDER_STATE_LABELS[order.state]}.`,
    );
  }
  if (atLeast(order.state, "swap_confirmed")) {
    // Idempotente: ya confirmado, no se repite el envío.
    return order;
  }
  if (order.state !== "quoted") {
    throw new OrderTransitionError("INVALID_STATE", "Estado inválido para confirmar swap.");
  }
  if (!order.celoAddress || !order.stellarAddress) {
    throw new OrderTransitionError(
      "MISSING_ADDRESSES",
      "Conecta tus billeteras Celo y Stellar antes de confirmar.",
    );
  }
  if (!input.freshQuote) {
    throw new OrderTransitionError(
      "QUOTE_EXPIRED",
      "La cotización venció. Re-cotiza antes de confirmar.",
    );
  }
  const next = clone(order);
  const { ref } = ensureStep(next, "swap", () => makeStepRef(next, "swap"), input.now);
  next.error = null;
  touch(next, input.now, "swap_confirmed", `Swap confirmado (${ref})`);
  return next;
}

/**
 * Paso 2: el puente reporta que completó (o se inicia). Nunca marca
 * `stellar_received`; solo habilita la verificación en Stellar.
 */
export function markBridgeCompleted(
  order: Order,
  input: { now: number },
): Order {
  if (atLeast(order.state, "bridge_pending")) {
    // Idempotente; solo actualiza la bandera de reporte del puente.
    const next = clone(order);
    next.bridgeReportedCompleted = true;
    next.updatedAt = input.now;
    return next;
  }
  if (order.state !== "swap_confirmed") {
    throw new OrderTransitionError(
      "INVALID_STATE",
      `El puente solo puede iniciarse tras el swap confirmado (estado actual: ${ORDER_STATE_LABELS[order.state]}).`,
    );
  }
  const next = clone(order);
  ensureStep(next, "bridge", () => makeStepRef(next, "bridge"), input.now);
  next.bridgeReportedCompleted = true;
  next.error = null;
  touch(
    next,
    input.now,
    "bridge_pending",
    "Puente en curso (reportado completado; falta verificar USDC en Stellar)",
  );
  return next;
}

export interface StellarVerificationInput {
  /** Recibo ya consultado en Horizon / simulado. */
  receipt: ReceiptCheck;
  expectedNetwork: "testnet" | "public";
  expectedIssuer: string;
  expectedDestination: string;
  minAmountUnits: bigint;
}

/**
 * Paso 3: acredita la recepción en Stellar SOLO si el recibo cumple todas
 * las condiciones. Si no, el estado permanece en `bridge_pending` y se
 * registra el motivo (no se pierde el progreso, no se marca recibido).
 */
export function applyStellarVerification(
  order: Order,
  input: StellarVerificationInput,
  now: number,
): Order {
  if (order.state === "failed" || order.state === "refund_pending") {
    throw new OrderTransitionError(
      "INVALID_STATE",
      `La orden está en estado ${ORDER_STATE_LABELS[order.state]}; no admite verificación.`,
    );
  }
  const next = clone(order);
  const r = input.receipt;
  const baseOk =
    r.verified &&
    r.network === input.expectedNetwork &&
    r.amountUnits !== undefined &&
    r.amountUnits !== "";
  let reason = r.reason || "Recibo no verificado.";
  let ok = baseOk;
  if (ok) {
    try {
      const amt = BigInt(r.amountUnits!);
      if (amt < input.minAmountUnits) {
        ok = false;
        reason = "El monto recibido en Stellar es menor al mínimo cotizado.";
      }
    } catch {
      ok = false;
      reason = "Monto del recibo ilegible.";
    }
  }
  if (ok && !r.txHash) {
    ok = false;
    reason = "El recibo verificado no incluye hash de transacción.";
  }
  if (ok && order.stellarAddress !== input.expectedDestination) {
    ok = false;
    reason = "El destino del recibo no coincide con la cuenta Stellar de la orden.";
  }
  if (ok && order.usdcIssuer !== input.expectedIssuer) {
    ok = false;
    reason = "El emisor esperado no coincide con el configurado en la orden.";
  }

  if (!ok) {
    next.receipt = { ...r, verified: false, reason };
    next.updatedAt = now;
    next.error = reason;
    next.history.push({
      state: next.state,
      at: now,
      note: `Verificación Stellar rechazada: ${reason}`,
    });
    return next;
  }

  if (atLeast(next.state, "stellar_received") && next.state !== "bridge_pending") {
    // Ya acreditado: idempotente, no crear otro paso.
    next.receipt = { ...r, verified: true };
    next.error = null;
    next.updatedAt = now;
    return next;
  }
  if (next.state !== "bridge_pending" && next.state !== "stellar_received") {
    throw new OrderTransitionError(
      "INVALID_STATE",
      `No se puede acreditar Stellar en estado ${ORDER_STATE_LABELS[next.state]}.`,
    );
  }
  if (!next.stepsDone["stellar-tx"]) {
    next.stepsDone["stellar-tx"] = r.txHash!;
    next.steps.push({
      step: "stellar-tx",
      ref: r.txHash!,
      at: now,
      simulated: next.simulated,
    });
  }
  next.receipt = { ...r, verified: true };
  next.error = null;
  touch(next, now, "stellar_received", "USDC verificado en Stellar (emisor, destino y monto)");
  return next;
}

/**
 * Paso 4: registra el retiro creado en el proveedor (una sola vez).
 * Requiere `stellar_received`. Si ya existe retiro, devuelve el mismo
 * (idempotente) y descarta cualquier nuevo ticket para no duplicar envíos.
 */
export function recordWithdrawal(
  order: Order,
  input: {
    ticket: WithdrawalTicket;
    brebKeyMasked: string;
    now: number;
  },
): Order {
  if (order.withdrawal) {
    return order; // idempotente: nunca un segundo retiro
  }
  if (order.state !== "stellar_received") {
    throw new OrderTransitionError(
      "INVALID_STATE",
      `Solo se crea el retiro cuando el USDC está verificado en Stellar (estado actual: ${ORDER_STATE_LABELS[order.state]}).`,
    );
  }
  const next = clone(order);
  next.withdrawal = input.ticket;
  next.brebKeyMasked = input.brebKeyMasked;
  next.providerStatus = input.ticket.status;
  next.stepsDone["withdrawal"] = input.ticket.withdrawalId;
  next.steps.push({
    step: "withdrawal",
    ref: input.ticket.withdrawalId,
    at: input.now,
    simulated: next.simulated,
  });
  next.error = null;
  touch(next, input.now, "breb_pending", "Retiro creado; pago Bre-B pendiente de confirmación del proveedor");
  return next;
}

/**
 * Paso 5: aplica el estado del proveedor de off-ramp.
 *  - `completed` → `paid` (abonado) SOLO si ya estamos en `breb_pending`.
 *  - `error`/`failed`/`refunded` con devolución → `refund_pending`.
 *  - otros estados → permanece `breb_pending` con el estado crudo.
 */
export function applyProviderStatus(
  order: Order,
  status: ProviderTxStatus,
  now: number,
): Order {
  if (order.state === "paid" || order.state === "failed" || order.state === "refund_pending") {
    return order; // terminal: no se revierte desde un estado posterior
  }
  if (order.state !== "breb_pending" && order.state !== "stellar_received") {
    throw new OrderTransitionError(
      "INVALID_STATE",
      `Aún no hay retiro en curso (estado actual: ${ORDER_STATE_LABELS[order.state]}).`,
    );
  }
  const next = clone(order);
  const s = status.status.toLowerCase();
  next.providerStatus = status.status;
  next.updatedAt = now;

  if (s === "completed") {
    if (next.state !== "breb_pending") {
      throw new OrderTransitionError(
        "INVALID_STATE",
        "El proveedor no puede marcar completado un retiro que no fue creado.",
      );
    }
    const { ref } = ensureStep(next, "paid", () => makeStepRef(next, "provider"), now);
    next.error = null;
    touch(next, now, "paid", `Abonado confirmado por el proveedor (${status.providerId}: ${ref})`);
    return next;
  }
  if (s === "error" || s === "failed" || s === "refunded" || s === "returned") {
    next.error = status.message ?? `El proveedor reportó estado ${status.status}`;
    touch(
      next,
      now,
      "refund_pending",
      `El proveedor reportó ${status.status}; devolución pendiente`,
    );
    return next;
  }
  next.history.push({
    state: next.state,
    at: now,
    note: `Proveedor: ${status.status}${status.message ? ` — ${status.message}` : ""}`,
  });
  return next;
}

/** Marca la orden como fallida (sin devolución informada por el proveedor). */
export function markFailed(order: Order, reason: string, now: number): Order {
  if (isTerminal(order.state)) return order;
  const next = clone(order);
  next.error = reason;
  touch(next, now, "failed", reason);
  return next;
}

/** Marca devolución pendiente (p.ej. VANK devuelve con 1.11 USDC). */
export function markRefundPending(order: Order, reason: string, now: number): Order {
  if (isTerminal(order.state)) return order;
  const next = clone(order);
  next.error = reason;
  touch(next, now, "refund_pending", reason);
  return next;
}
