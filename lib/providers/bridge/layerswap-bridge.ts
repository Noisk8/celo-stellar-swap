/**
 * BridgeProvider real: Layerswap API v2 (solo lectura de cotizaciones).
 *
 * Ruta: USDT en Celo -> USDC nativo en Stellar (Circle).
 * La API requiere X-LS-APIKEY (solo servidor; nunca se expone al cliente).
 *
 * Precisión: la respuesta de Layerswap trae números JSON (double). Para no
 * pasar montos por Number se extrae el literal decimal del texto crudo y se
 * parsea con parseDecimal (ver lib/money.ts).
 */

import { formatUnits } from "@/lib/money";
import type { ServerConfig } from "@/lib/config";
import { ProviderUnavailableError } from "../types";
import type { BridgeProvider, BridgeQuote } from "../types";

/**
 * Extrae un literal numérico decimal de un JSON crudo como string, sin
 * convertirlo a number. Rechaza notación científica (pérdida de precisión).
 */
export function extractNumberLiteral(
  json: string,
  key: string,
): string | null {
  const re = new RegExp(`"${key}"\\s*:\\s*("?)(-?\\d+(?:\\.\\d+)?)\\1`);
  const m = re.exec(json);
  if (!m) return null;
  const literal = m[2];
  if (/e/i.test(literal)) return null; // notación científica: rechazada
  return literal;
}

export class LayerswapBridgeProvider implements BridgeProvider {
  readonly id = "layerswap-v2";
  readonly simulated = false;

  constructor(private readonly cfg: ServerConfig) {}

  async quote(
    amountUsdtUnits: bigint,
    destinationStellarAddress: string,
  ): Promise<BridgeQuote> {
    const apiKey = this.cfg.layerswap.apiKey;
    if (!apiKey) {
      throw new ProviderUnavailableError(
        this.id,
        "Falta LAYERSWAP_API_KEY en el servidor.",
        "Obtén una clave en el Partner Dashboard de Layerswap y configúrala solo en el servidor (.env). Sin clave no hay cotización real del puente.",
      );
    }
    if (!destinationStellarAddress.startsWith("G")) {
      throw new Error("Destino Stellar inválido para la cotización del puente");
    }
    const amountDecimal = formatUnits(amountUsdtUnits, 6);
    const url = new URL(`${this.cfg.layerswap.baseUrl.replace(/\/$/, "")}/quote`);
    url.searchParams.set("source_network", this.cfg.layerswap.sourceNetwork);
    url.searchParams.set("source_token", "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e");
    url.searchParams.set("destination_network", this.cfg.layerswap.destNetwork);
    url.searchParams.set("destination_token", this.cfg.layerswap.destToken);
    url.searchParams.set("amount", amountDecimal);
    url.searchParams.set("destination_address", destinationStellarAddress);

    let res: Response;
    try {
      res = await fetch(url, {
        headers: {
          accept: "application/json",
          "X-LS-APIKEY": apiKey,
        },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      throw new ProviderUnavailableError(
        this.id,
        `No hubo respuesta de Layerswap: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    const text = await res.text();
    if (!res.ok) {
      let code = "";
      let message = "";
      try {
        const parsed = JSON.parse(text) as {
          error?: { code?: string; message?: string };
        };
        code = parsed.error?.code ?? "";
        message = parsed.error?.message ?? "";
      } catch {
        // 400 con cuerpo vacío según la documentación de Layerswap
      }
      throw new ProviderUnavailableError(
        this.id,
        `Layerswap respondió ${res.status}${code ? ` (${code})` : ""}: ${message || text.slice(0, 200)}`,
        res.status === 403
          ? "La clave API es inválida o no corresponde al ambiente."
          : code === "ROUTE_NOT_FOUND_ERROR"
            ? "La ruta USDT(Celo)->USDC(Stellar) no está disponible con estos parámetros; confirma nombres de red/token con GET /networks y GET /connections."
            : undefined,
      );
    }

    const receive = extractNumberLiteral(text, "receive_amount");
    if (receive === null) {
      throw new ProviderUnavailableError(
        this.id,
        "La respuesta de Layerswap no incluyó receive_amount legible.",
      );
    }
    const totalFee = extractNumberLiteral(text, "total_fee");
    const minReceive = extractNumberLiteral(text, "min_receive_amount");

    // receive_amount viene en unidades del token destino (USDC, 7 decimales).
    const { parseDecimal } = await import("@/lib/money");
    const amountOutUsdc = parseDecimal(receive, 7);
    if (amountOutUsdc <= 0n) {
      throw new ProviderUnavailableError(this.id, "Layerswap cotizó cero.");
    }

    // feeBps aproximado sobre el bruto (solo informativo; el monto neto es el real).
    let feeBps = 0;
    if (totalFee !== null) {
      const feeUnits = parseDecimal(totalFee, 6); // tarifa en USDT de origen
      const gross = amountOutUsdc / 10n + feeUnits; // aproximación 1:1 + tarifa
      if (gross > 0n) {
        feeBps = Number((feeUnits * 10_000n) / gross);
      }
    }

    return {
      providerId: this.id,
      simulated: false,
      amountInUsdt: amountUsdtUnits.toString(),
      amountOutUsdc: amountOutUsdc.toString(),
      feeBps,
      etaMinutes: [5, 30],
      expiresAt: Date.now() + 120_000,
      note: minReceive !== null
        ? `Cotización real de Layerswap; mínimo a recibir ${minReceive} USDC`
        : "Cotización real de Layerswap (v2)",
    };
  }
}
