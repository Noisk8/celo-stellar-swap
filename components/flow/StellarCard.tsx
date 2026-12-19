"use client";

import { atLeast, type Order } from "@/lib/orders/machine";
import { displayUsdc } from "@/lib/quote";

/**
 * Verificación de recepción en Stellar. El puente "completed" NO acredita
 * nada: solo se muestra recibido con un recibo verificado (emisor, destino,
 * monto y red). Cualquier rechazo se explica y el estado no avanza.
 */
export function StellarCard({
  order,
  busy,
  onVerify,
}: {
  order: Order;
  busy: string | null;
  onVerify: () => void;
}) {
  const blocked =
    order.state === "failed" || order.state === "refund_pending" || order.state === "paid";
  if (blocked && !order.receipt) return null;
  if (order.state === "swap_confirmed") return null;

  const verified = order.receipt?.verified === true && atLeast(order.state, "stellar_received");
  const rejected = order.receipt?.verified === false;
  const canVerify = !blocked && !verified;

  return (
    <section
      data-testid="stellar-card"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-base font-bold">Verificación en Stellar</h2>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
          USDC nativo
        </span>
      </div>

      <p className="text-xs text-slate-500">
        {order.bridgeReportedCompleted
          ? "El puente reportó el envío como completado. Eso no basta: verificamos en la red Stellar que el pago tenga el emisor oficial, tu cuenta como destino y el monto mínimo."
          : "Cuando el puente envíe el USDC a Stellar podrás verificar la recepción en la red."}
      </p>

      <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
        <p>
          Cuenta destino: <span className="break-all font-mono text-[11px]">{order.stellarAddress}</span>
        </p>
        <p className="mt-1">
          Emisor USDC esperado: <span className="break-all font-mono text-[11px]">{order.usdcIssuer}</span>
        </p>
        <p className="mt-1">
          Mínimo esperado: <span className="font-semibold">{displayUsdc(order.quote.bridge.amountOutUsdc)} USDC</span>
        </p>
      </div>

      {order.receipt && (
        <div
          data-testid={verified ? "stellar-verified" : "stellar-rejected"}
          className={`mt-3 rounded-xl border p-3 text-sm ${
            verified
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          <p className="font-bold">
            {verified ? "USDC recibido y verificado en Stellar" : "No se acredita como recibido"}
          </p>
          <p className="mt-1 text-xs">{order.receipt.reason}</p>
          {verified && order.receipt.txHash && (
            <p className="mt-1 break-all font-mono text-[11px]">
              Ref. {order.simulated ? "(simulada) " : ""}
              {order.receipt.txHash}
            </p>
          )}
          {verified && order.receipt.amountUnits && (
            <p className="mt-1 text-xs">
              Monto verificado: {displayUsdc(order.receipt.amountUnits)} USDC · red{" "}
              {order.receipt.network}
            </p>
          )}
        </div>
      )}

      {canVerify && (
        <button
          type="button"
          data-testid="btn-stellar-verify"
          onClick={onVerify}
          disabled={busy !== null}
          className="mt-3 w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
        >
          {busy === "verify" ? "Verificando en Stellar…" : "Verificar USDC recibido en Stellar"}
        </button>
      )}

      {rejected && order.state === "bridge_pending" && (
        <p className="mt-2 text-[11px] text-slate-500">
          El estado permanece en «Puente en curso». No se marca USDC recibido hasta que exista un
          pago verificado con el emisor, destino y monto correctos.
        </p>
      )}
    </section>
  );
}
