/**
 * BridgeProvider simulado (modo demo): representa el puente Layerswap
 * (USDT en Celo -> USDC nativo en Stellar) con constantes ficticias.
 * No llama a ninguna API real.
 */

import { applyRate } from "@/lib/money";
import type { BridgeProvider, BridgeQuote } from "../types";

/** Costo simulado del puente, en bps. */
const SIM_FEE_BPS = 90;
/** ETA simulada en minutos. */
const SIM_ETA: [number, number] = [2, 10];
/** Vigencia simulada de la cotización. */
const SIM_TTL_MS = 120_000;

export class MockBridgeProvider implements BridgeProvider {
  readonly id = "mock-bridge-simulado";
  readonly simulated = true;

  async quote(
    amountUsdtUnits: bigint,
    destinationStellarAddress: string,
  ): Promise<BridgeQuote> {
    if (amountUsdtUnits <= 0n) {
      throw new Error("El monto de entrada debe ser mayor que cero");
    }
    if (!destinationStellarAddress || !destinationStellarAddress.startsWith("G")) {
      throw new Error("Destino Stellar inválido para la cotización del puente");
    }
    // USDT Celo (6 dec) -> USDC Stellar (7 dec): valor 1:1, x10 en unidades.
    const gross = amountUsdtUnits * 10n;
    const net = applyRate(gross, BigInt(10_000 - SIM_FEE_BPS), 10_000n, "floor");
    return {
      providerId: this.id,
      simulated: true,
      amountInUsdt: amountUsdtUnits.toString(),
      amountOutUsdc: net.toString(),
      feeBps: SIM_FEE_BPS,
      etaMinutes: SIM_ETA,
      expiresAt: Date.now() + SIM_TTL_MS,
      note: "Simulado: emisor de destino será USDC de Circle verificado en Stellar",
    };
  }
}
