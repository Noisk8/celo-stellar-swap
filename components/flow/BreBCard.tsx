"use client";

import type { Order } from "@/lib/orders/machine";

/**
 * Retiro por Bre-B (SEP-10 + SEP-6/12). La llave Bre-B completa solo vive en
 * el input de memoria durante la llamada; en la orden se muestra enmascarada.
 */
export function BreBCard({
  order,
  brebKey,
  setBrebKey,
  onAuthorize,
  onCheckStatus,
  busy,
  isDemo,
}: {
  order: Order;
  brebKey: string;
  setBrebKey: (v: string) => void;
  onAuthorize: () => void;
  onCheckStatus: () => void;
  busy: string | null;
  isDemo: boolean;
}) {
  if (order.state === "quoted" || order.state === "swap_confirmed" || order.state === "bridge_pending") {
    return null;
  }
  if (order.state === "failed" || order.state === "refund_pending") return null;

  const needsKey = order.state === "stellar_received" && !order.withdrawal;

  return (
    <section
      data-testid="breb-card"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-base font-bold">Retiro por Bre-B</h2>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
          VANK · SEP-10/6/12
        </span>
      </div>

      {needsKey && (
        <>
          <p className="text-xs text-slate-500">
            Ingresa de nuevo tu llave Bre-B para crear el retiro. Se usa solo en esta llamada; no se
            guarda completa en el servidor ni en el navegador.
          </p>
          <label htmlFor="breb-key-retry" className="mt-3 block text-sm font-medium text-slate-700">
            Llave Bre-B
          </label>
          <input
            id="breb-key-retry"
            data-testid="input-breb-retry"
            value={brebKey}
            onChange={(e) => setBrebKey(e.target.value)}
            placeholder="@tuLlave"
            autoComplete="off"
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-base outline-none focus:border-emerald-600"
          />
          {isDemo && (
            <button
              type="button"
              data-testid="btn-fill-breb-retry"
              onClick={() => setBrebKey("@alphamunKey01")}
              className="mt-2 text-xs font-semibold text-emerald-700 underline"
            >
              Usar llave de prueba @alphamunKey01 (simulada)
            </button>
          )}
          <button
            type="button"
            data-testid="btn-authorize-withdrawal"
            onClick={onAuthorize}
            disabled={busy !== null}
            className="mt-3 w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
          >
            {busy === "authorize"
              ? "Firmando autorización y creando retiro…"
              : "Autorizar con mi billetera Stellar y crear retiro"}
          </button>
          <p className="mt-2 text-center text-[11px] text-slate-400">
            Firmas el challenge SEP-10 en tu billetera Stellar para autorizar el retiro.
          </p>
        </>
      )}

      {order.brebKeyMasked && (
        <div className="mt-3 flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm">
          <span className="text-slate-500">Llave Bre-B</span>
          <span data-testid="masked-breb" className="font-mono font-semibold text-slate-800">
            {order.brebKeyMasked}
          </span>
        </div>
      )}

      {order.withdrawal && (
        <div
          data-testid="withdrawal-ticket"
          className="mt-3 space-y-1 rounded-xl border border-slate-100 p-3 text-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500">Retiro</span>
            <span className="break-all font-mono text-xs font-semibold">
              {order.withdrawal.withdrawalId}
            </span>
          </div>
          {order.withdrawal.destinationAccount && (
            <div className="flex items-start justify-between gap-2">
              <span className="text-slate-500">Cuenta anchor</span>
              <span className="break-all text-right font-mono text-[11px]">
                {order.withdrawal.destinationAccount}
              </span>
            </div>
          )}
          {order.withdrawal.memo && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Memo</span>
              <span className="font-mono text-xs font-semibold">{order.withdrawal.memo}</span>
            </div>
          )}
          {order.withdrawal.beneficiaryName && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Beneficiario</span>
              <span className="text-right text-xs font-semibold">
                {order.withdrawal.beneficiaryName}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500">Estado del retiro</span>
            <span className="text-xs font-semibold">{order.providerStatus ?? order.withdrawal.status}</span>
          </div>
        </div>
      )}

      {order.state === "breb_pending" && (
        <>
          <div
            data-testid="breb-pending"
            className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
          >
            <p className="font-bold">Pago Bre-B pendiente</p>
            <p className="mt-0.5 text-xs">
              El retiro fue creado y está en curso. Solo se marcará «Abonado» cuando el proveedor
              confirme el pago completado.
            </p>
          </div>
          <button
            type="button"
            data-testid="btn-provider-status"
            onClick={onCheckStatus}
            disabled={busy !== null}
            className="mt-3 w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
          >
            {busy === "status" ? "Consultando proveedor…" : "Consultar estado del retiro"}
          </button>
        </>
      )}

      {order.state === "paid" && (
        <div
          data-testid="breb-paid"
          className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"
        >
          <p className="font-bold">Pago confirmado por el proveedor</p>
          <p className="mt-0.5 text-xs">Estado del proveedor: {order.providerStatus ?? "completed"}</p>
        </div>
      )}
    </section>
  );
}
