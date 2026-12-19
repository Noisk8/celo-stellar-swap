"use client";

import { formatDisplay } from "@/lib/money";
import { ORDER_STATE_LABELS, type Order } from "@/lib/orders/machine";
import { displayUsdc } from "@/lib/quote";

/**
 * Comprobante / cierre de la orden. En demo las referencias llevan prefijo
 * SIM- y se etiquetan como simuladas; nunca se muestran hashes con forma de
 * transacción real.
 */
export function ReceiptCard({ order, onNew }: { order: Order; onNew: () => void }) {
  const terminal =
    order.state === "paid" || order.state === "failed" || order.state === "refund_pending";
  if (!terminal) return null;

  const paid = order.state === "paid";
  const refund = order.state === "refund_pending";
  const netCop = BigInt(order.quote.netCop);
  const minCop = BigInt(order.quote.minReceiveCop);

  return (
    <section
      data-testid="receipt-card"
      data-state={order.state}
      className={`rounded-2xl border p-4 shadow-sm ${
        paid
          ? "border-emerald-300 bg-emerald-50"
          : refund
            ? "border-amber-300 bg-amber-50"
            : "border-rose-300 bg-rose-50"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-extrabold">
          {paid ? "¡Listo! Pago abonado" : refund ? "Devolución pendiente" : "Operación fallida"}
        </h2>
        {order.simulated && (
          <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[11px] font-bold text-amber-950">
            SIMULADO
          </span>
        )}
      </div>
      <p data-testid="receipt-state" className="mt-1 text-sm font-semibold">
        {ORDER_STATE_LABELS[order.state]}
      </p>

      {paid ? (
        <>
          <div className="mt-3 flex items-baseline justify-between gap-2 rounded-xl bg-white/70 px-3 py-2">
            <span className="text-sm text-emerald-900">Neto abonado (estimado)</span>
            <span className="text-xl font-extrabold tabular-nums text-emerald-950">
              ${formatDisplay(netCop, 2)} COP
            </span>
          </div>
          <p className="mt-1 text-xs text-emerald-900">
            Mínimo a recibir: ${formatDisplay(minCop, 2)} COP · USDC verificado:{" "}
            {displayUsdc(order.quote.bridge.amountOutUsdc)} USDC
          </p>
          {order.brebKeyMasked && (
            <p className="mt-1 text-xs text-emerald-900">
              Bre-B: <span className="font-mono font-semibold">{order.brebKeyMasked}</span>
            </p>
          )}
          <p className="mt-1 text-xs text-emerald-900">
            Confirmación del proveedor: <span className="font-semibold">{order.providerStatus}</span>
          </p>
        </>
      ) : (
        <p className="mt-2 text-sm text-slate-700">
          {order.error ?? "No se pudo completar la operación."}
        </p>
      )}

      <div className="mt-3 border-t border-current/10 pt-2 text-[11px] text-slate-500">
        <p className="font-semibold uppercase tracking-wide">Referencias</p>
        <ul className="mt-1 space-y-0.5">
          {order.steps.map((s) => (
            <li key={s.step} className="break-all">
              {s.step}: {s.ref}
              {s.simulated || order.simulated ? " (sim)" : ""}
            </li>
          ))}
        </ul>
        {order.withdrawal && (
          <p className="mt-1">
            Retiro: {order.withdrawal.withdrawalId}
            {order.simulated ? " (sim)" : ""}
          </p>
        )}
      </div>

      <button
        type="button"
        data-testid="btn-new-operation"
        onClick={onNew}
        className="mt-4 w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white"
      >
        Nueva operación
      </button>
    </section>
  );
}
