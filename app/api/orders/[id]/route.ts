import { NextResponse, connection } from "next/server";
import { ConfigError, getServerConfig } from "@/lib/config";
import { getOrder, isValidOrderId, rehydrateOrder } from "@/lib/orders/store";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/orders/[id] — estado actual de la orden (para reanudar). */
export async function GET(
  _request: Request,
  ctx: Ctx,
): Promise<NextResponse> {
  await connection();
  const { id } = await ctx.params;
  if (!isValidOrderId(id)) {
    return NextResponse.json({ error: "Id de orden inválido" }, { status: 400 });
  }
  const order = getOrder(id);
  if (!order) {
    return NextResponse.json(
      { error: "Orden no encontrada en el servidor", code: "NOT_FOUND" },
      { status: 404 },
    );
  }
  return NextResponse.json(
    { order },
    { headers: { "cache-control": "no-store" } },
  );
}

/**
 * PUT /api/orders/[id] — rehidrata una orden desde el snapshot del cliente
 * (p.ej. tras reiniciar el servidor en demo). Nunca sobreescribe una orden
 * existente y rechaza snapshots inconsistentes (p.ej. "paid" sin retiro ni
 * confirmación del proveedor).
 */
export async function PUT(
  request: Request,
  ctx: Ctx,
): Promise<NextResponse> {
  await connection();
  const { id } = await ctx.params;
  if (!isValidOrderId(id)) {
    return NextResponse.json({ error: "Id de orden inválido" }, { status: 400 });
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
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  const snapshot = (body as { snapshot?: unknown } | null)?.snapshot;
  if (snapshot && typeof snapshot === "object" && (snapshot as { id?: unknown }).id !== id) {
    return NextResponse.json({ error: "El snapshot no corresponde al id" }, { status: 400 });
  }
  if (snapshot && typeof snapshot === "object" && (snapshot as { mode?: unknown }).mode !== cfg.mode) {
    return NextResponse.json(
      { error: "El snapshot pertenece a otro modo de la aplicación" },
      { status: 409 },
    );
  }
  const result = rehydrateOrder(snapshot);
  if (!result.ok) {
    return NextResponse.json({ error: result.error, code: "INVALID_SNAPSHOT" }, { status: 400 });
  }
  return NextResponse.json(
    { order: result.order, existed: result.existed },
    { headers: { "cache-control": "no-store" } },
  );
}
