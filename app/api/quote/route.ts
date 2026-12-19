import { NextResponse, connection } from "next/server";
import crypto from "node:crypto";
import { ConfigError, getServerConfig } from "@/lib/config";
import { parseDecimal } from "@/lib/money";
import { isStellarAddress, validateBreBKey } from "@/lib/validation";
import { createServerProviders } from "@/lib/providers/server";
import { ProviderUnavailableError } from "@/lib/providers/types";
import { composeQuote } from "@/lib/quote";
import { saveQuote } from "@/lib/quote-store";

export const runtime = "nodejs";

interface LegReport {
  ok: boolean;
  providerId: string;
  simulated: boolean | null;
  error?: string;
  hint?: string;
}

/**
 * POST /api/quote — cotiza las tres piernas y las compone.
 * Body: { amountCopm: string (decimal), stellarAddress: string, breBKey: string }
 *
 * En integración, si una pierna real falla se responde 422 con el detalle
 * por pierna. NUNCA se sustituye por un mock en silencio.
 */
export async function POST(request: Request): Promise<NextResponse> {
  await connection();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  const { amountCopm, stellarAddress, breBKey } = (body ?? {}) as {
    amountCopm?: unknown;
    stellarAddress?: unknown;
    breBKey?: unknown;
  };

  if (typeof amountCopm !== "string") {
    return NextResponse.json(
      { error: "Ingresa el monto en COPm como texto decimal (ej: 100000)." },
      { status: 400 },
    );
  }
  let amountUnits: bigint;
  try {
    amountUnits = parseDecimal(amountCopm, 18);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Monto inválido" },
      { status: 400 },
    );
  }
  if (amountUnits <= 0n) {
    return NextResponse.json(
      { error: "El monto en COPm debe ser mayor que cero." },
      { status: 400 },
    );
  }
  if (typeof stellarAddress !== "string" || !isStellarAddress(stellarAddress)) {
    return NextResponse.json(
      { error: "Conecta una billetera Stellar válida antes de cotizar." },
      { status: 400 },
    );
  }
  if (typeof breBKey !== "string") {
    return NextResponse.json(
      { error: "Ingresa tu llave Bre-B para cotizar el retiro." },
      { status: 400 },
    );
  }
  const keyCheck = validateBreBKey(breBKey);
  if (!keyCheck.ok) {
    return NextResponse.json({ error: keyCheck.error }, { status: 400 });
  }

  let cfg;
  try {
    cfg = getServerConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      return NextResponse.json({ error: err.message, code: "CONFIG_ERROR" }, { status: 500 });
    }
    throw err;
  }

  const providers = createServerProviders(cfg);
  const legs: Record<"swap" | "bridge" | "offramp", LegReport> = {
    swap: { ok: false, providerId: providers.swap.id, simulated: null },
    bridge: { ok: false, providerId: providers.bridge.id, simulated: null },
    offramp: { ok: false, providerId: providers.offramp.id, simulated: null },
  };

  const validationErrors: string[] = [];
  const legFailure = (report: LegReport, err: unknown) => {
    if (err instanceof ProviderUnavailableError) {
      report.error = err.message;
      report.hint = err.hint;
    } else if (err instanceof Error) {
      report.error = err.message;
      validationErrors.push(err.message);
    } else {
      report.error = String(err);
    }
  };

  // Pierna 1: swap
  let swapQuote;
  try {
    swapQuote = await providers.swap.quote(amountUnits);
    legs.swap = {
      ok: true,
      providerId: swapQuote.providerId,
      simulated: swapQuote.simulated,
    };
  } catch (err) {
    legFailure(legs.swap, err);
  }

  // Pierna 2: puente (solo si el swap cotizó)
  let bridgeQuote;
  if (swapQuote) {
    try {
      bridgeQuote = await providers.bridge.quote(
        BigInt(swapQuote.amountOutUsdt),
        stellarAddress,
      );
      legs.bridge = {
        ok: true,
        providerId: bridgeQuote.providerId,
        simulated: bridgeQuote.simulated,
      };
    } catch (err) {
      legFailure(legs.bridge, err);
    }
  }

  // Pierna 3: off-ramp (solo si el puente cotizó)
  let offrampQuote;
  if (bridgeQuote) {
    try {
      offrampQuote = await providers.offramp.quote(
        BigInt(bridgeQuote.amountOutUsdc),
        breBKey,
      );
      legs.offramp = {
        ok: true,
        providerId: offrampQuote.providerId,
        simulated: offrampQuote.simulated,
      };
    } catch (err) {
      legFailure(legs.offramp, err);
    }
  }

  if (!swapQuote || !bridgeQuote || !offrampQuote) {
    // Errores de validación de negocio (p.ej. mínimo de retiro) → 400 con
    // mensaje amigable; fallas de proveedor → 422 con detalle por pierna.
    const isValidationOnly =
      validationErrors.length > 0 &&
      Object.values(legs).every(
        (l) => l.ok || (!l.hint && l.error && validationErrors.includes(l.error)),
      );
    return NextResponse.json(
      {
        error: isValidationOnly
          ? validationErrors[0]
          : "No se pudo completar la cotización en una o más piernas.",
        code: isValidationOnly ? "VALIDATION_ERROR" : "LEG_FAILED",
        legs,
      },
      { status: isValidationOnly ? 400 : 422 },
    );
  }

  try {
    const quote = composeQuote({
      mode: cfg.mode,
      quoteId:
        cfg.mode === "demo"
          ? `SIM-Q-${crypto.randomUUID()}`
          : `Q-${crypto.randomUUID()}`,
      swap: swapQuote,
      bridge: bridgeQuote,
      offramp: offrampQuote,
    });
    saveQuote(quote);
    // La llave Bre-B completa no se devuelve ni se persiste; solo la máscara
    // se asocia al crear la orden.
    return NextResponse.json({ quote, legs }, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Error componiendo la cotización",
        code: "COMPOSE_ERROR",
        legs,
      },
      { status: 500 },
    );
  }
}
