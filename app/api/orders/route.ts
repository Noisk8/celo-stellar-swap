import { NextResponse, connection } from "next/server";
import crypto from "node:crypto";
import { ConfigError, getServerConfig } from "@/lib/config";
import {
  STELLAR_USDC_CIRCLE_ISSUER,
} from "@/lib/chains";
import { isEvmAddress, isStellarAddress } from "@/lib/validation";
import { getStoredQuote } from "@/lib/quote-store";
import { validateSnapshotQuote } from "@/lib/orders/validate";
import { createOrderRecord, type DemoScenario } from "@/lib/orders/machine";
import {
  getOrder,
  isValidOrderId,
  listOrders,
  saveOrder,
} from "@/lib/orders/store";
import { createServerProviders } from "@/lib/providers/server";
import { discoverAnchor } from "@/lib/providers/offramp/vank-offramp";

export const runtime = "nodejs";

const SCENARIOS = new Set<DemoScenario>(["none", "wrong-issuer", "no-receipt", "refund"]);

/** GET /api/orders — lista de órdenes de la sesión (demo/diagnóstico). */
export async function GET(): Promise<NextResponse> {
  await connection();
  return NextResponse.json(
    { orders: listOrders() },
    { headers: { "cache-control": "no-store" } },
  );
}

/**
 * POST /api/orders — crea una orden a partir de una cotización emitida por
 * el servidor (se busca por quoteId en la caché del servidor; nunca se
 * confía en montos alterados por el cliente).
 */
export async function POST(request: Request): Promise<NextResponse> {
  await connection();
  let cfg;
  try {
    cfg = getServerConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      return NextResponse.json({ error: err.message, code: "CONFIG_ERROR" }, { status: 500 });
    }
    throw err;
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  const input = (body ?? {}) as {
    id?: unknown;
    quoteId?: unknown;
    quote?: unknown;
    celoAddress?: unknown;
    stellarAddress?: unknown;
    scenario?: unknown;
  };

  if (typeof input.id !== "string" || !isValidOrderId(input.id)) {
    return NextResponse.json({ error: "Id de orden inválido" }, { status: 400 });
  }
  const existing = getOrder(input.id);
  if (existing) {
    // Idempotente: la misma orden no se crea dos veces.
    return NextResponse.json(
      { order: existing, existed: true },
      { headers: { "cache-control": "no-store" } },
    );
  }

  if (typeof input.stellarAddress !== "string" || !isStellarAddress(input.stellarAddress)) {
    return NextResponse.json({ error: "Cuenta Stellar inválida" }, { status: 400 });
  }
  if (input.celoAddress !== undefined && input.celoAddress !== null) {
    if (typeof input.celoAddress !== "string" || !isEvmAddress(input.celoAddress)) {
      return NextResponse.json({ error: "Cuenta Celo inválida" }, { status: 400 });
    }
  }

  let scenario: DemoScenario = "none";
  if (cfg.mode === "demo" && typeof input.scenario === "string") {
    if (!SCENARIOS.has(input.scenario as DemoScenario)) {
      return NextResponse.json({ error: "Escenario demo inválido" }, { status: 400 });
    }
    scenario = input.scenario as DemoScenario;
  }

  const quoteId = typeof input.quoteId === "string" ? input.quoteId : "";
  let quote = quoteId ? getStoredQuote(quoteId) : null;
  if (!quote) {
    if (cfg.mode === "integration") {
      return NextResponse.json(
        {
          error: "La cotización expiró o el servidor la perdió. Re-cotiza para crear la orden.",
          code: "QUOTE_NOT_FOUND",
        },
        { status: 409 },
      );
    }
    const check = validateSnapshotQuote(input.quote, cfg.mode);
    if (!check.ok) {
      return NextResponse.json({ error: check.error, code: "INVALID_QUOTE" }, { status: 400 });
    }
    quote = check.quote;
  }
  if (quote.mode !== cfg.mode) {
    return NextResponse.json(
      { error: "La cotización no corresponde al modo del servidor", code: "MODE_MISMATCH" },
      { status: 409 },
    );
  }
  if (Date.now() >= quote.expiresAt) {
    return NextResponse.json(
      { error: "La cotización venció. Re-cotiza antes de crear la orden.", code: "QUOTE_EXPIRED" },
      { status: 409 },
    );
  }

  // Coherencia de proveedores/ambiente en integración.
  const providers = createServerProviders(cfg);
  if (cfg.mode === "integration") {
    const expectedSim = {
      swap: providers.swap.simulated,
      bridge: providers.bridge.simulated,
      offramp: providers.offramp.simulated,
    };
    const ok =
      quote.swap.providerId === providers.swap.id &&
      quote.bridge.providerId === providers.bridge.id &&
      quote.offramp.providerId === providers.offramp.id &&
      quote.swap.simulated === expectedSim.swap &&
      quote.bridge.simulated === expectedSim.bridge &&
      quote.offramp.simulated === expectedSim.offramp;
    if (!ok) {
      return NextResponse.json(
        { error: "La cotización no coincide con los proveedores configurados.", code: "PROVIDER_MISMATCH" },
        { status: 409 },
      );
    }
  }

  let usdcIssuer: string;
  try {
    if (cfg.mode === "demo") {
      usdcIssuer = STELLAR_USDC_CIRCLE_ISSUER;
    } else if (cfg.stellarNetwork === "public") {
      usdcIssuer = STELLAR_USDC_CIRCLE_ISSUER;
    } else {
      const anchor = await discoverAnchor(cfg);
      usdcIssuer = anchor.usdcIssuer ?? STELLAR_USDC_CIRCLE_ISSUER;
    }
  } catch (err) {
    return NextResponse.json(
      {
        error: `No se pudo determinar el emisor USDC del ambiente: ${err instanceof Error ? err.message : String(err)}`,
        code: "ISSUER_UNAVAILABLE",
      },
      { status: 422 },
    );
  }

  const order = createOrderRecord({
    id: input.id,
    now: Date.now(),
    quote,
    celoAddress: (input.celoAddress as string | undefined) ?? null,
    stellarAddress: input.stellarAddress,
    usdcIssuer,
    scenario,
  });
  // Si el cliente no envió id de cotización (fallback demo), generar uno no
  // cambia nada: la orden conserva la cotización validada.
  const saved = saveOrder(order);
  return NextResponse.json(
    { order: saved, existed: false },
    { status: 201, headers: { "cache-control": "no-store" } },
  );
}

/** Utilidad interna expuesta para depuración de ids (no usada por el cliente). */
export function newOrderId(): string {
  return crypto.randomUUID();
}
