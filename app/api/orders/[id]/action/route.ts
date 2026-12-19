import { NextResponse, connection } from "next/server";
import {
  ConfigError,
  ExecutionBlockedError,
  assertExecutionAllowed,
  getServerConfig,
} from "@/lib/config";
import { validateBreBKey, maskBreBKey } from "@/lib/validation";
import { isQuoteExpired } from "@/lib/quote";
import {
  OrderTransitionError,
  applyProviderStatus,
  applyStellarVerification,
  confirmSwap,
  markBridgeCompleted,
  markFailed,
  markRefundPending,
  recordWithdrawal,
  simRef,
  type DemoScenario,
  type Order,
} from "@/lib/orders/machine";
import { getOrder, isValidOrderId, saveOrder } from "@/lib/orders/store";
import { createServerProviders } from "@/lib/providers/server";
import { ProviderUnavailableError } from "@/lib/providers/types";
import {
  requestSep10Challenge,
  submitSep10Challenge,
  VankOffRampProvider,
} from "@/lib/providers/offramp/vank-offramp";
import { verifyUsdcReceipt, type ReceiptCheck } from "@/lib/stellar/service";
import { validateSnapshotQuote } from "@/lib/orders/validate";


type Ctx = { params: Promise<{ id: string }> };

const SCENARIOS = new Set<DemoScenario>(["none", "wrong-issuer", "no-receipt", "refund"]);

function errorResponse(err: unknown): NextResponse {
  if (err instanceof OrderTransitionError) {
    const status = err.code === "QUOTE_EXPIRED" || err.code === "INVALID_STATE" ? 409 : 400;
    return NextResponse.json({ error: err.message, code: err.code }, { status });
  }
  if (err instanceof ExecutionBlockedError) {
    return NextResponse.json({ error: err.message, code: "EXECUTION_BLOCKED" }, { status: 403 });
  }
  if (err instanceof ProviderUnavailableError) {
    return NextResponse.json(
      { error: err.message, hint: err.hint, code: "PROVIDER_UNAVAILABLE" },
      { status: 422 },
    );
  }
  if (err instanceof ConfigError) {
    return NextResponse.json({ error: err.message, code: "CONFIG_ERROR" }, { status: 500 });
  }
  return NextResponse.json(
    { error: err instanceof Error ? err.message : "Error procesando la acción", code: "ACTION_ERROR" },
    { status: 500 },
  );
}

function withStep(order: Order, step: string, ref: string, now: number): Order {
  if (order.stepsDone[step]) return order;
  const next: Order = JSON.parse(JSON.stringify(order)) as Order;
  next.stepsDone[step] = ref;
  next.steps.push({ step, ref, at: now, simulated: next.simulated });
  next.updatedAt = now;
  return next;
}

function notImplemented(message: string): NextResponse {
  return NextResponse.json({ error: message, code: "NOT_IMPLEMENTED" }, { status: 501 });
}

/**
 * POST /api/orders/[id]/action — avanza la máquina de estados.
 * Body: { action, ...params }
 *
 * Todas las transiciones pasan por las guardas de la máquina y la guarda de
 * ejecución mainnet (que bloquea por defecto las acciones que mueven valor).
 */
export async function POST(request: Request, ctx: Ctx): Promise<NextResponse> {
  await connection();
  const { id } = await ctx.params;
  if (!isValidOrderId(id)) {
    return NextResponse.json({ error: "Id de orden inválido" }, { status: 400 });
  }
  let cfg;
  try {
    cfg = getServerConfig();
  } catch (err) {
    return errorResponse(err);
  }
  const order = getOrder(id);
  if (!order) {
    return NextResponse.json({ error: "Orden no encontrada" }, { status: 404 });
  }
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    body = (parsed ?? {}) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  const action = body.action;
  const now = Date.now();

  try {
    if (order.mode !== cfg.mode) {
      return NextResponse.json(
        { error: "La orden pertenece a otro modo de la aplicación.", code: "MODE_MISMATCH" },
        { status: 409 },
      );
    }

    switch (action) {
      case "demo-scenario": {
        if (cfg.mode !== "demo") {
          return NextResponse.json(
            { error: "Los escenarios solo existen en modo demo.", code: "DEMO_ONLY" },
            { status: 403 },
          );
        }
        const scenario = body.scenario;
        if (typeof scenario !== "string" || !SCENARIOS.has(scenario as DemoScenario)) {
          return NextResponse.json({ error: "Escenario inválido" }, { status: 400 });
        }
        if (order.state !== "quoted") {
          return NextResponse.json(
            { error: "El escenario solo puede cambiarse antes de confirmar el swap.", code: "INVALID_STATE" },
            { status: 409 },
          );
        }
        const next: Order = JSON.parse(JSON.stringify(order)) as Order;
        next.scenario = scenario as DemoScenario;
        next.updatedAt = now;
        return NextResponse.json({ order: saveOrder(next) });
      }

      case "demo-expire-quote": {
        if (cfg.mode !== "demo") {
          return NextResponse.json({ error: "Solo en modo demo.", code: "DEMO_ONLY" }, { status: 403 });
        }
        if (order.state !== "quoted") {
          return NextResponse.json(
            { error: "Solo se puede vencer una cotización antes de confirmar el swap.", code: "INVALID_STATE" },
            { status: 409 },
          );
        }
        const next: Order = JSON.parse(JSON.stringify(order)) as Order;
        next.quote.expiresAt = now - 1;
        next.updatedAt = now;
        return NextResponse.json({ order: saveOrder(next) });
      }

      case "sep10-challenge": {
        if (!order.stellarAddress) {
          return NextResponse.json(
            { error: "Falta la cuenta Stellar en la orden.", code: "MISSING_ADDRESS" },
            { status: 409 },
          );
        }
        if (cfg.mode === "demo") {
          return NextResponse.json({
            challenge: {
              transaction: `SIM-SEP10-CHALLENGE-${order.id}`,
              networkPassphrase: "SIM-DEMO-NETWORK-PASSPHRASE",
              simulated: true,
            },
          });
        }
        const challenge = await requestSep10Challenge(cfg, order.stellarAddress);
        // Solo se devuelve el challenge (no el JWT; el JWT se guarda en servidor).
        return NextResponse.json({ challenge: { ...challenge, simulated: false } });
      }

      case "sep10-submit": {
        const signed = body.signedTransaction;
        if (typeof signed !== "string" || signed.length === 0) {
          return NextResponse.json({ error: "Falta la firma SEP-10" }, { status: 400 });
        }
        if (!order.stellarAddress) {
          return NextResponse.json({ error: "Falta la cuenta Stellar" }, { status: 409 });
        }
        if (cfg.mode === "demo") {
          if (!signed.startsWith("SIM-SIGNED-AUTH-")) {
            return NextResponse.json(
              { error: "Firma simulada inválida para SEP-10 demo.", code: "INVALID_SIGNATURE" },
              { status: 400 },
            );
          }
        } else {
          await submitSep10Challenge(cfg, order.stellarAddress, signed);
        }
        const next = withStep(order, "sep10", simRef("auth", order.id), now);
        return NextResponse.json({ order: saveOrder(next) });
      }

      case "update-quote": {
        if (order.state !== "quoted") {
          return NextResponse.json(
            { error: "Solo se puede re-cotizar una orden antes de confirmar el swap.", code: "INVALID_STATE" },
            { status: 409 },
          );
        }
        const check = validateSnapshotQuote(body.quote, cfg.mode);
        if (!check.ok) {
          return NextResponse.json({ error: check.error, code: "INVALID_QUOTE" }, { status: 400 });
        }
        const fresh = check.quote;
        if (isQuoteExpired(fresh, now)) {
          return NextResponse.json(
            { error: "La nueva cotización ya venció. Re-cotiza de nuevo.", code: "QUOTE_EXPIRED" },
            { status: 409 },
          );
        }
        if (cfg.mode === "integration") {
          const providers = createServerProviders(cfg);
          if (
            fresh.swap.providerId !== providers.swap.id ||
            fresh.bridge.providerId !== providers.bridge.id ||
            fresh.offramp.providerId !== providers.offramp.id
          ) {
            return NextResponse.json(
              { error: "La nueva cotización no coincide con los proveedores configurados.", code: "PROVIDER_MISMATCH" },
              { status: 409 },
            );
          }
        }
        const next: Order = JSON.parse(JSON.stringify(order)) as Order;
        next.quote = fresh;
        next.amountInCopm = fresh.amountInCopm;
        next.simulated = fresh.simulated;
        next.error = null;
        next.updatedAt = now;
        next.history.push({
          state: next.state,
          at: now,
          note: "Cotización actualizada tras re-cotizar (confirmación explícita si empeoró).",
        });
        return NextResponse.json({ order: saveOrder(next) });
      }

      case "confirm-swap": {
        if (cfg.mode === "integration") {
          assertExecutionAllowed(cfg, "layerswap-swap-create");
          return notImplemented(
            "La ejecución del swap en Celo (firma EVM + envío) no está habilitada: requiere aprobación del proveedor y ALLOW_MAINNET_EXECUTION=true. En integración las cotizaciones son de solo lectura.",
          );
        }
        const freshQuote = !isQuoteExpired(order.quote, now);
        const next = confirmSwap(order, { now, freshQuote });
        return NextResponse.json({ order: saveOrder(next) });
      }

      case "bridge-complete": {
        if (cfg.mode === "integration") {
          assertExecutionAllowed(cfg, "layerswap-swap-create");
          return notImplemented(
            "El inicio real del puente Layerswap requiere ejecución mainnet aprobada. En integración las cotizaciones son de solo lectura.",
          );
        }
        const next = markBridgeCompleted(order, { now });
        return NextResponse.json({ order: saveOrder(next) });
      }

      case "stellar-verify": {
        if (cfg.mode === "integration") {
          if (!order.stellarAddress) {
            return NextResponse.json({ error: "Falta la cuenta Stellar" }, { status: 409 });
          }
          const receipt: ReceiptCheck = await verifyUsdcReceipt(cfg, {
            destination: order.stellarAddress,
            issuer: order.usdcIssuer,
            minAmountUnits: BigInt(order.quote.bridge.amountOutUsdc),
          });
          const next = applyStellarVerification(
            order,
            {
              receipt,
              expectedNetwork: cfg.stellarNetwork,
              expectedIssuer: order.usdcIssuer,
              expectedDestination: order.stellarAddress,
              minAmountUnits: BigInt(order.quote.bridge.amountOutUsdc),
            },
            now,
          );
          return NextResponse.json({ order: saveOrder(next) });
        }

        // Demo: escenarios simulados.
        if (order.scenario === "refund") {
          const next = markRefundPending(
            order,
            "Escenario simulado: el proveedor rechazó el pago y devolverá el USDC (el sandbox de VANK devuelve 1.11 USDC).",
            now,
          );
          return NextResponse.json({ order: saveOrder(next) });
        }
        if (order.state !== "bridge_pending" && order.state !== "stellar_received") {
          throw new OrderTransitionError(
            "INVALID_STATE",
            "Primero confirma el swap y completa el puente antes de verificar Stellar.",
          );
        }
        const simReceipt: ReceiptCheck = {
          verified: order.scenario === "none",
          network: "testnet",
          reason:
            order.scenario === "wrong-issuer"
              ? "Pago encontrado con ticker USDC pero emisor distinto al oficial (SIM). No se acredita como USDC recibido."
              : order.scenario === "no-receipt"
                ? "El puente reportó completado, pero no hay pago USDC verificado en Stellar (simulado). No se marca recibido."
                : "Pago USDC verificado en Horizon (simulado): emisor, destino y monto correctos.",
          txHash: order.scenario === "none" ? simRef("stellar-tx", order.id) : undefined,
          amountUnits:
            order.scenario === "none" ? order.quote.bridge.amountOutUsdc : undefined,
        };
        const next = applyStellarVerification(
          order,
          {
            receipt: simReceipt,
            expectedNetwork: "testnet",
            expectedIssuer: order.usdcIssuer,
            expectedDestination: order.stellarAddress ?? "",
            minAmountUnits: BigInt(order.quote.bridge.amountOutUsdc),
          },
          now,
        );
        return NextResponse.json({ order: saveOrder(next) });
      }

      case "create-withdrawal": {
        const rawKey = body.breBKey;
        if (typeof rawKey !== "string") {
          return NextResponse.json(
            { error: "Ingresa tu llave Bre-B para crear el retiro." },
            { status: 400 },
          );
        }
        const keyCheck = validateBreBKey(rawKey);
        if (!keyCheck.ok) {
          return NextResponse.json({ error: keyCheck.error }, { status: 400 });
        }
        if (order.withdrawal) {
          // Idempotente: NUNCA se crea un segundo retiro para la misma orden.
          return NextResponse.json({ order, idempotent: true });
        }
        if (!order.stepsDone["sep10"]) {
          return NextResponse.json(
            {
              error: "Primero autoriza el retiro firmando el challenge SEP-10 con tu billetera Stellar.",
              code: "NEED_AUTH",
            },
            { status: 409 },
          );
        }
        if (cfg.mode === "integration") {
          assertExecutionAllowed(cfg, "vank-withdrawal");
          const real = createServerProviders(cfg).offramp;
          if (!real.createWithdrawal || !real.getWithdrawalStatus) {
            return notImplemented("El proveedor de off-ramp no expone el ciclo de retiro.");
          }
          const ticket = await real.createWithdrawal({
            account: order.stellarAddress!,
            amountUsdcUnits: BigInt(order.quote.bridge.amountOutUsdc),
            breBKey: keyCheck.key,
          });
          const next = recordWithdrawal(order, {
            ticket,
            brebKeyMasked: maskBreBKey(keyCheck.key),
            now,
          });
          return NextResponse.json({ order: saveOrder(next) });
        }
        const providers = createServerProviders(cfg);
        if (!providers.offramp.createWithdrawal) {
          return notImplemented("El proveedor simulado no expone createWithdrawal.");
        }
        const ticket = await providers.offramp.createWithdrawal({
          account: order.stellarAddress!,
          amountUsdcUnits: BigInt(order.quote.bridge.amountOutUsdc),
          breBKey: keyCheck.key,
        });
        const next = recordWithdrawal(order, {
          ticket,
          brebKeyMasked: maskBreBKey(keyCheck.key),
          now,
        });
        return NextResponse.json({ order: saveOrder(next) });
      }

      case "provider-status": {
        if (!order.withdrawal) {
          return NextResponse.json(
            { error: "Aún no hay retiro creado para consultar estado.", code: "INVALID_STATE" },
            { status: 409 },
          );
        }
        if (cfg.mode === "integration") {
          const provider = new VankOffRampProvider(cfg);
          const status = await provider.getWithdrawalStatus(order.withdrawal.withdrawalId);
          const next = applyProviderStatus(order, status, now);
          return NextResponse.json({ order: saveOrder(next), providerStatus: status });
        }
        if (order.state !== "breb_pending") {
          // Idempotente en estados terminales o anteriores.
          return NextResponse.json({ order, providerStatus: { status: order.providerStatus } });
        }
        if (order.scenario === "refund") {
          const next = applyProviderStatus(
            order,
            {
              providerId: "mock-offramp-simulado",
              withdrawalId: order.withdrawal.withdrawalId,
              status: "error",
              message: "Escenario simulado: pago rechazado; devolución pendiente (1.11 USDC según sandbox VANK).",
            },
            now,
          );
          return NextResponse.json({ order: saveOrder(next) });
        }
        const next = applyProviderStatus(
          order,
          {
            providerId: "mock-offramp-simulado",
            withdrawalId: order.withdrawal.withdrawalId,
            status: "completed",
            message: "Pago Bre-B confirmado por el proveedor (simulado).",
          },
          now,
        );
        return NextResponse.json({ order: saveOrder(next) });
      }

      case "cancel": {
        if (order.state !== "quoted" && order.state !== "swap_confirmed" && order.state !== "bridge_pending") {
          return NextResponse.json(
            { error: "La orden ya no puede cancelarse en este estado.", code: "INVALID_STATE" },
            { status: 409 },
          );
        }
        const next = markFailed(order, "Cancelada por la usuaria (simulado).", now);
        return NextResponse.json({ order: saveOrder(next) });
      }

      default:
        return NextResponse.json({ error: "Acción desconocida" }, { status: 400 });
    }
  } catch (err) {
    return errorResponse(err);
  }
}
