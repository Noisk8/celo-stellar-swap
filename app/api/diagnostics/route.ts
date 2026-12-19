import { NextResponse, connection } from "next/server";
import { ConfigError, getServerConfig } from "@/lib/config";
import { createServerProviders } from "@/lib/providers/server";
import { ProviderUnavailableError } from "@/lib/providers/types";
import { probeAnchorReachable, discoverAnchor } from "@/lib/providers/offramp/vank-offramp";
import { probeHorizon } from "@/lib/stellar/service";

export const runtime = "nodejs";

interface LegDiagnostic {
  leg: "swap" | "bridge" | "offramp" | "stellar";
  status: "ok" | "error" | "blocked" | "simulated";
  providerId: string;
  message: string;
  hint?: string;
}

function timeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label}: timeout tras ${ms} ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/**
 * GET /api/diagnostics — estado real de cada pierna (solo lectura).
 * En demo no sale a la red: reporta todo como simulado.
 * En integración consulta Celo/Uniswap v4, Layerswap, VANK (stellar.toml) y
 * Horizon, sin ejecutar nada que mueva fondos ni exponer credenciales.
 */
export async function GET(): Promise<NextResponse> {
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

  if (cfg.mode === "demo") {
    const legs: LegDiagnostic[] = [
      {
        leg: "swap",
        status: "simulated",
        providerId: "mock-swap-simulado",
        message: "Swap simulado (sin llamadas reales a Celo).",
      },
      {
        leg: "bridge",
        status: "simulated",
        providerId: "mock-bridge-simulado",
        message: "Puente simulado (sin llamadas a Layerswap).",
      },
      {
        leg: "offramp",
        status: "simulated",
        providerId: "mock-offramp-simulado",
        message: "Off-ramp simulado (sin llamadas a VANK).",
      },
      {
        leg: "stellar",
        status: "simulated",
        providerId: "mock-stellar-simulado",
        message: "Stellar simulado (sin llamadas a Horizon).",
      },
    ];
    return NextResponse.json(
      { mode: "demo", legs },
      { headers: { "cache-control": "no-store" } },
    );
  }

  const providers = createServerProviders(cfg);
  const legs: LegDiagnostic[] = [];

  // 1. Swap real (lectura V4Quoter + verificación symbol/decimals)
  try {
    const q = await timeout(providers.swap.quote(1000n * 10n ** 18n), 15_000, "swap");
    legs.push({
      leg: "swap",
      status: "ok",
      providerId: providers.swap.id,
      message: `Lectura real OK: 1000 COPm ≈ ${q.amountOutUsdt} unidades USDT (6 dec).`,
    });
  } catch (err) {
    legs.push({
      leg: "swap",
      status: "error",
      providerId: providers.swap.id,
      message: err instanceof Error ? err.message : String(err),
      hint: err instanceof ProviderUnavailableError ? err.hint : undefined,
    });
  }

  // 2. Puente Layerswap
  if (providers.bridge.simulated) {
    legs.push({
      leg: "bridge",
      status: "simulated",
      providerId: providers.bridge.id,
      message: "Red Stellar testnet: pierna de puente simulada y etiquetada (Layerswap opera mainnet).",
    });
  } else if (!cfg.layerswap.apiKey) {
    legs.push({
      leg: "bridge",
      status: "blocked",
      providerId: providers.bridge.id,
      message: "Sin LAYERSWAP_API_KEY no hay cotización real del puente.",
      hint: "Configura LAYERSWAP_API_KEY solo en el servidor (Partner Dashboard de Layerswap).",
    });
  } else {
    try {
      const q = await timeout(
        providers.bridge.quote(10_000_000n, "GCGE2IAC24HEBUTFUFEQ6KMKSAD7FTBKT3UYXCKLPYYG4U32FFIWNTXC"),
        15_000,
        "bridge",
      );
      legs.push({
        leg: "bridge",
        status: "ok",
        providerId: providers.bridge.id,
        message: `Lectura real OK: 10 USDT → ${q.amountOutUsdc} unidades USDC Stellar (7 dec).`,
      });
    } catch (err) {
      legs.push({
        leg: "bridge",
        status: "error",
        providerId: providers.bridge.id,
        message: err instanceof Error ? err.message : String(err),
        hint: err instanceof ProviderUnavailableError ? err.hint : undefined,
      });
    }
  }

  // 3. Off-ramp VANK: solo lectura del stellar.toml (sin retirar)
  const probe = await probeAnchorReachable(cfg);
  if (!probe.reachable) {
    legs.push({
      leg: "offramp",
      status: "error",
      providerId: "vank-offramp",
      message: `Anchor VANK no alcanzable (${cfg.vank.baseUrl}): ${probe.error ?? "sin respuesta"}`,
      hint: "El sandbox dev-stable-anchor.thisisvank.com no responde (timeout TCP, verificado 2026-12-19). Producción es solo lectura y la ejecución mainnet está bloqueada.",
    });
  } else {
    try {
      const anchor = await discoverAnchor(cfg);
      legs.push({
        leg: "offramp",
        status: "ok",
        providerId: "vank-offramp",
        message: `stellar.toml OK. SEP-10: ${anchor.webAuthEndpoint}; SEP-6: ${anchor.transferServer}; emisor USDC: ${anchor.usdcIssuer}.`,
      });
    } catch (err) {
      legs.push({
        leg: "offramp",
        status: "error",
        providerId: "vank-offramp",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // 4. Horizon Stellar
  const horizon = await probeHorizon(cfg);
  legs.push({
    leg: "stellar",
    status: horizon.reachable ? "ok" : "error",
    providerId: `horizon-${cfg.stellarNetwork}`,
    message: horizon.reachable
      ? `Horizon ${cfg.stellarNetwork} alcanzable (último ledger: ${horizon.latestLedger ?? "n/d"}).`
      : `Horizon no respondió: ${horizon.error ?? "error"}`,
  });

  return NextResponse.json(
    {
      mode: "integration",
      stellarNetwork: cfg.stellarNetwork,
      executionEnabled: cfg.allowMainnetExecution,
      legs,
      warnings: cfg.warnings,
    },
    { headers: { "cache-control": "no-store" } },
  );
}
