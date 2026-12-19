/**
 * SwapProvider simulado (modo demo).
 *
 * TODO esto es SIMULADO: tasas y costos son constantes ficticias etiquetadas.
 * No se lee ni se escribe nada en Celo. No usa datos mainnet.
 */

import { applyRate, formatUnits } from "@/lib/money";
import type { SwapProvider, SwapQuote } from "../types";

/** Rate simulado: 3400 COPm por 1 USDT (ficticio, solo demo). */
const SIM_RATE_COPM_PER_USDT = 3400n;
/** Costo simulado de la pierna (gas + propinación de pool), en bps. */
const SIM_FEE_BPS = 20;
/** Vigencia simulada de la cotización. */
const SIM_TTL_MS = 90_000;

export class MockSwapProvider implements SwapProvider {
  readonly id = "mock-swap-simulado";
  readonly simulated = true;

  async quote(amountCopmUnits: bigint): Promise<SwapQuote> {
    if (amountCopmUnits <= 0n) {
      throw new Error("El monto de entrada debe ser mayor que cero");
    }
    // COPm (18 dec) -> USDT (6 dec): dividir por la tasa y por 10^(18-6).
    const scale = 10n ** 12n;
    const gross = applyRate(
      amountCopmUnits,
      1n,
      SIM_RATE_COPM_PER_USDT * scale,
      "floor",
    );
    const net = applyRate(gross, BigInt(10_000 - SIM_FEE_BPS), 10_000n, "floor");
    return {
      providerId: this.id,
      simulated: true,
      amountInCopm: amountCopmUnits.toString(),
      amountOutUsdt: net.toString(),
      feeBps: SIM_FEE_BPS,
      expiresAt: Date.now() + SIM_TTL_MS,
      note: `Simulado: 1 USDT ≈ ${SIM_RATE_COPM_PER_USDT} COPm (dato ficticio)`,
    };
  }
}

/** Para mensajes de UI/debug: representación legible de un monto simulado. */
export function describeSimSwap(units: bigint): string {
  return `${formatUnits(units, 6)} USDT (sim)`;
}
