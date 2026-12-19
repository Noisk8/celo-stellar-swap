/**
 * OffRampProvider simulado (modo demo): representa el retiro COP por Bre-B
 * con el anchor VANK usando constantes ficticias. No llama a ninguna API.
 *
 * La forma de las respuestas imita lo documentado por VANK (SEP-38/SEP-6)
 * para que la UI y la máquina de estados sean idénticas en integración.
 */

import { applyRate } from "@/lib/money";
import { VANK } from "@/lib/chains";
import { validateBreBKey } from "@/lib/validation";
import type {
  CustomerInfo,
  OffRampProvider,
  OffRampQuote,
  OffRampWithdrawalLifecycle,
  ProviderTxStatus,
  WithdrawalTicket,
} from "../types";

/** Rate simulado: 3950 COP por 1 USDC (ficticio, solo demo). */
const SIM_RATE_COP_PER_USDC_NUM = 3950n;
const SIM_RATE_COP_PER_USDC_DEN = 1n;
/** Costo simulado del retiro (comisión + IVA), en bps. */
const SIM_FEE_BPS = 250;
/** Mínimo simulado de retiro: 1 USDC (igual que el sandbox real de VANK). */
const SIM_MIN_WITHDRAWAL_USDC_UNITS = 10n ** 7n; // 1 USDC, 7 decimales
/** Vigencia simulada (la real de VANK para retiros es de 5 min). */
const SIM_TTL_MS = 300_000;

export class MockOffRampProvider
  implements OffRampProvider, OffRampWithdrawalLifecycle
{
  readonly id = "mock-offramp-simulado";
  readonly simulated = true;

  async quote(
    amountUsdcUnits: bigint,
    destinationBreBKey: string,
  ): Promise<OffRampQuote> {
    if (amountUsdcUnits <= 0n) {
      throw new Error("El monto de entrada debe ser mayor que cero");
    }
    const keyCheck = validateBreBKey(destinationBreBKey);
    if (!keyCheck.ok) {
      throw new Error(keyCheck.error);
    }
    if (amountUsdcUnits < SIM_MIN_WITHDRAWAL_USDC_UNITS) {
      throw new Error(
        "El monto es menor al mínimo de retiro simulado (1 USDC). Aumenta el monto de COPm.",
      );
    }
    // USDC (7 dec) -> COP (2 dec): tasa 3950 COP/USDC, luego comisión.
    // unidades COP = unidades USDC * tasa / 10^(7-2)
    const scale = 10n ** 5n; // 7 - 2 = 5
    const gross = applyRate(
      amountUsdcUnits,
      SIM_RATE_COP_PER_USDC_NUM,
      SIM_RATE_COP_PER_USDC_DEN * scale,
      "floor",
    );
    const net = applyRate(gross, BigInt(10_000 - SIM_FEE_BPS), 10_000n, "floor");
    return {
      providerId: this.id,
      simulated: true,
      amountInUsdc: amountUsdcUnits.toString(),
      amountOutCop: net.toString(),
      feeBps: SIM_FEE_BPS,
      rateNum: SIM_RATE_COP_PER_USDC_NUM.toString(),
      rateDen: SIM_RATE_COP_PER_USDC_DEN.toString(),
      minAmountInUsdc: SIM_MIN_WITHDRAWAL_USDC_UNITS.toString(),
      expiresAt: Date.now() + SIM_TTL_MS,
      note: "Simulado: retiro por Bre-B al estilo anchor VANK (SEP-6/SEP-12)",
    };
  }

  /**
   * "Crea" un retiro simulado. Idempotente por account+amount: el store de
   * órdenes impide duplicados; aquí solo generamos un id estable por pedido.
   */
  async createWithdrawal(input: {
    account: string;
    amountUsdcUnits: bigint;
    breBKey: string;
    customer?: CustomerInfo;
    quoteId?: string;
  }): Promise<WithdrawalTicket> {
    const keyCheck = validateBreBKey(input.breBKey);
    if (!keyCheck.ok) throw new Error(keyCheck.error);
    const withdrawalId = `SIM-WD-${input.account.slice(-6).toUpperCase()}-${input.amountUsdcUnits.toString().slice(-4)}`;
    return {
      providerId: this.id,
      withdrawalId,
      status: "pending_user_transfer_start",
      destinationAccount: `SIMANCHOR${input.account.slice(1, 49)}A`,
      memo: "123456",
      memoType: "id",
      amountOutCop: undefined,
      beneficiaryName: "Beneficiaria simulada (demo)",
      simulated: true,
    };
  }

  async getWithdrawalStatus(withdrawalId: string): Promise<ProviderTxStatus> {
    // El avance lo controla la máquina de estados (demo-scenario); aquí solo
    // devolvemos el estado base para compatibilidad de tipos.
    return {
      providerId: this.id,
      withdrawalId,
      status: "pending_external",
      message: "Simulado: el pago Bre-B está en camino",
    };
  }

  /** Clave Bre-B de prueba del sandbox real de VANK (útil en la demo). */
  static testBreBKey(): string {
    return VANK.testBreBKey;
  }
}
