/**
 * Compositor de cotizaciones multi-pierna (puro, testeable).
 *
 * Piernas:
 *  1. Swap Celo: COPm -> USDT (Uniswap v4)
 *  2. Puente: USDT Celo -> USDC Stellar (Layerswap)
 *  3. Off-ramp: USDC Stellar -> COP por Bre-B (VANK, SEP-38)
 *
 * El flujo NO es atómico: cada pierna puede fallar o cambiar de precio.
 * Por eso:
 *  - la cotización tiene vencimiento (el mínimo de las tres piernas),
 *  - al vencer se debe re-cotizar antes de firmar,
 *  - si la nueva cotización empeora el neto o el mínimo a recibir, la UI
 *    exige confirmación explícita de la usuaria,
 *  - nunca se etiqueta como "garantizado": es una estimación con mínimo.
 *
 * Todos los montos son strings de unidades mínimas (bigint serializado).
 */

import { applyRate, formatUnits, minUnits } from "@/lib/money";
import type {
  BridgeQuote,
  OffRampQuote,
  SwapQuote,
} from "@/lib/providers/types";

/** Buffer de slippage para el "mínimo a recibir": 50 bps (0.50%). */
export const MIN_RECEIVE_SLIPPAGE_BPS = 50;

export interface ComposedQuote {
  quoteId: string;
  createdAt: number;
  simulated: boolean;
  mode: "demo" | "integration";
  amountInCopm: string;
  swap: {
    providerId: string;
    simulated: boolean;
    amountOutUsdt: string;
    feeBps: number;
    expiresAt: number;
    note?: string;
  };
  bridge: {
    providerId: string;
    simulated: boolean;
    amountInUsdt: string;
    amountOutUsdc: string;
    feeBps: number;
    etaMinutes: [number, number];
    expiresAt: number;
    note?: string;
  };
  offramp: {
    providerId: string;
    simulated: boolean;
    amountInUsdc: string;
    amountOutCop: string;
    feeBps: number;
    rateNum: string;
    rateDen: string;
    minAmountInUsdc?: string;
    expiresAt: number;
    note?: string;
  };
  /** Neto estimado en COP (unidades mínimas, 2 dec). */
  netCop: string;
  /** Mínimo a recibir en COP (neto menos buffer de slippage, floor). */
  minReceiveCop: string;
  /** Vencimiento global = mínimo de las piernas. */
  expiresAt: number;
  warnings: string[];
}

export function composeQuote(input: {
  mode: "demo" | "integration";
  quoteId: string;
  now?: number;
  swap: SwapQuote;
  bridge: BridgeQuote;
  offramp: OffRampQuote;
}): ComposedQuote {
  const { mode, swap, bridge, offramp } = input;
  const now = input.now ?? Date.now();

  // Consistencia exacta entre piernas: lo que sale de una es lo que entra
  // a la siguiente. Si no coincide, hay un bug de integración: se rechaza.
  if (bridge.amountInUsdt !== swap.amountOutUsdt) {
    throw new Error(
      `Inconsistencia entre piernas: swap entrega ${swap.amountOutUsdt} USDT pero el puente espera ${bridge.amountInUsdt} USDT.`,
    );
  }
  if (offramp.amountInUsdc !== bridge.amountOutUsdc) {
    throw new Error(
      `Inconsistencia entre piernas: puente entrega ${bridge.amountOutUsdc} USDC pero el off-ramp espera ${offramp.amountInUsdc} USDC.`,
    );
  }

  const netCop = BigInt(offramp.amountOutCop);
  if (netCop <= 0n) {
    throw new Error("El neto estimado en COP debe ser mayor que cero.");
  }
  const minReceiveCop = applyRate(
    netCop,
    BigInt(10_000 - MIN_RECEIVE_SLIPPAGE_BPS),
    10_000n,
    "floor",
  );

  const simulated = swap.simulated && bridge.simulated && offramp.simulated;
  const expiresAt = Math.min(swap.expiresAt, bridge.expiresAt, offramp.expiresAt);

  const warnings: string[] = [];
  warnings.push(
    "El flujo no es atómico: son tres pasos encadenados (swap, puente y retiro). Si una pierna falla, se muestra el estado real y la devolución cuando aplique.",
  );
  warnings.push(
    "Cotización estimada, no garantizada: el monto final puede variar. Recibirás al menos el mínimo indicado si completas dentro de la vigencia.",
  );
  if (simulated) {
    warnings.push(
      "SIMULACIÓN: montos, tasas y estados son ficticios; no se mueven fondos.",
    );
  } else if (mode === "integration") {
    const simLegs: string[] = [];
    if (swap.simulated) simLegs.push("swap");
    if (bridge.simulated) simLegs.push("puente");
    if (offramp.simulated) simLegs.push("off-ramp");
    if (simLegs.length > 0) {
      warnings.push(
        `Atención: pierna(s) simulada(s) en modo integración: ${simLegs.join(", ")}. No mezclar montos reales con simulados.`,
      );
    }
  }

  return {
    quoteId: input.quoteId,
    createdAt: now,
    simulated,
    mode,
    amountInCopm: swap.amountInCopm,
    swap: {
      providerId: swap.providerId,
      simulated: swap.simulated,
      amountOutUsdt: swap.amountOutUsdt,
      feeBps: swap.feeBps,
      expiresAt: swap.expiresAt,
      note: swap.note,
    },
    bridge: {
      providerId: bridge.providerId,
      simulated: bridge.simulated,
      amountInUsdt: bridge.amountInUsdt,
      amountOutUsdc: bridge.amountOutUsdc,
      feeBps: bridge.feeBps,
      etaMinutes: bridge.etaMinutes,
      expiresAt: bridge.expiresAt,
      note: bridge.note,
    },
    offramp: {
      providerId: offramp.providerId,
      simulated: offramp.simulated,
      amountInUsdc: offramp.amountInUsdc,
      amountOutCop: offramp.amountOutCop,
      feeBps: offramp.feeBps,
      rateNum: offramp.rateNum,
      rateDen: offramp.rateDen,
      minAmountInUsdc: offramp.minAmountInUsdc,
      expiresAt: offramp.expiresAt,
      note: offramp.note,
    },
    netCop: netCop.toString(),
    minReceiveCop: minReceiveCop.toString(),
    expiresAt,
    warnings,
  };
}

export function isQuoteExpired(quote: Pick<ComposedQuote, "expiresAt">, now = Date.now()): boolean {
  return now >= quote.expiresAt;
}

export function secondsLeft(quote: Pick<ComposedQuote, "expiresAt">, now = Date.now()): number {
  return Math.max(0, Math.ceil((quote.expiresAt - now) / 1000));
}

export interface WorsenResult {
  worsened: boolean;
  reasons: string[];
}

/**
 * Compara una cotización nueva contra la anterior. Se considera
 * empeoramiento si baja el neto, baja el mínimo a recibir o vence antes.
 * La UI debe pedir confirmación explícita antes de continuar.
 */
export function compareQuotes(
  previous: Pick<ComposedQuote, "netCop" | "minReceiveCop" | "expiresAt">,
  next: Pick<ComposedQuote, "netCop" | "minReceiveCop" | "expiresAt">,
): WorsenResult {
  const reasons: string[] = [];
  if (BigInt(next.netCop) < BigInt(previous.netCop)) {
    reasons.push(
      `El neto estimado bajó de ${formatUnits(BigInt(previous.netCop), 2)} a ${formatUnits(BigInt(next.netCop), 2)} COP.`,
    );
  }
  if (BigInt(next.minReceiveCop) < BigInt(previous.minReceiveCop)) {
    reasons.push(
      `El mínimo a recibir bajó de ${formatUnits(BigInt(previous.minReceiveCop), 2)} a ${formatUnits(BigInt(next.minReceiveCop), 2)} COP.`,
    );
  }
  if (next.expiresAt < previous.expiresAt) {
    reasons.push("La nueva cotización vence antes que la anterior.");
  }
  return { worsened: reasons.length > 0, reasons };
}

/** Suma informativa de costos de las tres piernas (en bps, solo referencia). */
export function totalFeeBps(quote: ComposedQuote): number {
  return quote.swap.feeBps + quote.bridge.feeBps + quote.offramp.feeBps;
}

/** Display helpers (solo formato; no calculan montos). */
export function displayCop(units: string | bigint): string {
  return formatUnits(BigInt(units), 2);
}
export function displayUsdc(units: string | bigint): string {
  return formatUnits(BigInt(units), 7);
}
export function displayUsdt(units: string | bigint): string {
  return formatUnits(BigInt(units), 6);
}
export function displayCopm(units: string | bigint): string {
  return formatUnits(BigInt(units), 18);
}

/** min de dos bigints, reexportado por comodidad. */
export { minUnits };
