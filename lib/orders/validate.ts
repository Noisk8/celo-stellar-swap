/**
 * Validación de cotizaciones recibidas del cliente (p.ej. al rehidratar una
 * orden tras recargar o si el servidor perdió la caché en demo).
 * Se recalcula el mínimo a recibir y se verifican las consistencias.
 */

import { applyRate } from "@/lib/money";
import { MIN_RECEIVE_SLIPPAGE_BPS, type ComposedQuote } from "@/lib/quote";

const UINT_RE = /^\d+$/;

function isUint(v: unknown): v is string {
  return typeof v === "string" && UINT_RE.test(v) && v.length <= 80;
}

function isInt(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v > 0;
}

export function validateSnapshotQuote(
  input: unknown,
  expectedMode: "demo" | "integration",
): { ok: true; quote: ComposedQuote } | { ok: false; error: string } {
  if (!input || typeof input !== "object") {
    return { ok: false, error: "Cotización inválida" };
  }
  const q = input as Partial<ComposedQuote>;
  if (q.mode !== expectedMode) {
    return { ok: false, error: "La cotización no corresponde al modo del servidor" };
  }
  if (typeof q.quoteId !== "string" || q.quoteId.length < 6) {
    return { ok: false, error: "quoteId inválido" };
  }
  if (!isInt(q.createdAt) || !isInt(q.expiresAt)) {
    return { ok: false, error: "Fechas de cotización inválidas" };
  }
  if (!isUint(q.amountInCopm) || !isUint(q.netCop) || !isUint(q.minReceiveCop)) {
    return { ok: false, error: "Montos de cotización inválidos" };
  }
  const s = q.swap;
  const b = q.bridge;
  const o = q.offramp;
  if (!s || !b || !o) return { ok: false, error: "Piernas incompletas" };
  if (
    typeof s.providerId !== "string" ||
    typeof b.providerId !== "string" ||
    typeof o.providerId !== "string"
  ) {
    return { ok: false, error: "Proveedores inválidos" };
  }
  if (
    typeof s.simulated !== "boolean" ||
    typeof b.simulated !== "boolean" ||
    typeof o.simulated !== "boolean"
  ) {
    return { ok: false, error: "Marcas de simulación inválidas" };
  }
  if (!isUint(s.amountOutUsdt) || !isInt(s.expiresAt) || !Number.isInteger(s.feeBps)) {
    return { ok: false, error: "Swap inválido" };
  }
  if (
    !isUint(b.amountInUsdt) ||
    !isUint(b.amountOutUsdc) ||
    !isInt(b.expiresAt) ||
    !Number.isInteger(b.feeBps) ||
    !Array.isArray(b.etaMinutes) ||
    b.etaMinutes.length !== 2
  ) {
    return { ok: false, error: "Puente inválido" };
  }
  if (
    !isUint(o.amountInUsdc) ||
    !isUint(o.amountOutCop) ||
    !isInt(o.expiresAt) ||
    !Number.isInteger(o.feeBps) ||
    typeof o.rateNum !== "string" ||
    typeof o.rateDen !== "string" ||
    !isUint(o.rateNum) ||
    !isUint(o.rateDen)
  ) {
    return { ok: false, error: "Off-ramp inválido" };
  }
  // Consistencia exacta entre piernas y con el monto de entrada.
  if (s.amountOutUsdt !== b.amountInUsdt) {
    return { ok: false, error: "Inconsistencia swap→puente" };
  }
  if (b.amountOutUsdc !== o.amountInUsdc) {
    return { ok: false, error: "Inconsistencia puente→off-ramp" };
  }
  if (q.amountInCopm !== s.amountInCopm) {
    return { ok: false, error: "El monto de entrada no coincide con el swap" };
  }
  if (o.amountOutCop !== q.netCop) {
    return { ok: false, error: "El neto no coincide con el off-ramp" };
  }
  if (q.simulated !== (s.simulated && b.simulated && o.simulated)) {
    return { ok: false, error: "Marca de simulación inconsistente" };
  }
  // Recalcular el mínimo a recibir (no confiar en el valor del cliente).
  let recomputed: bigint;
  try {
    recomputed = applyRate(
      BigInt(q.netCop),
      BigInt(10_000 - MIN_RECEIVE_SLIPPAGE_BPS),
      10_000n,
      "floor",
    );
  } catch {
    return { ok: false, error: "Neto inválido" };
  }
  if (recomputed.toString() !== q.minReceiveCop) {
    return { ok: false, error: "Mínimo a recibir inconsistente" };
  }
  if (q.expiresAt !== Math.min(s.expiresAt, b.expiresAt, o.expiresAt)) {
    return { ok: false, error: "Vencimiento inconsistente" };
  }
  return { ok: true, quote: q as ComposedQuote };
}
