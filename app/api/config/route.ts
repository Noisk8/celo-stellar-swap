import { NextResponse } from "next/server";
import { connection } from "next/server";
import { ConfigError, getServerConfig, toPublicConfig } from "@/lib/config";
import { probeAnchorReachable } from "@/lib/providers/offramp/vank-offramp";

export const runtime = "nodejs";

/** GET /api/config — configuración pública (sin secretos) y sondas de solo lectura. */
export async function GET(): Promise<NextResponse> {
  await connection();
  try {
    const cfg = getServerConfig();
    let reachable: boolean | null = null;
    if (cfg.mode === "integration") {
      const probe = await probeAnchorReachable(cfg);
      reachable = probe.reachable;
    }
    return NextResponse.json(toPublicConfig(cfg, reachable), {
      headers: { "cache-control": "no-store" },
    });
  } catch (err) {
    if (err instanceof ConfigError) {
      return NextResponse.json(
        { error: err.message, code: "CONFIG_ERROR" },
        { status: 500 },
      );
    }
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Error cargando configuración",
        code: "CONFIG_ERROR",
      },
      { status: 500 },
    );
  }
}
