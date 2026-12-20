"use client";

import {
  ORDER_STATE_LABELS,
  ORDER_STATE_ORDER,
  atLeast,
  type Order,
} from "@/lib/orders/machine";

function formatTime(at: number): string {
  try {
    return new Date(at).toLocaleTimeString("es-CO", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return "";
  }
}

export function FlowTracker({ order }: { order: Order }) {
  const alert =
    order.state === "failed"
      ? { tone: "rose", label: "Fallido", text: order.error ?? "La operación falló." }
      : order.state === "refund_pending"
        ? {
            tone: "amber",
            label: "Devolución pendiente",
            text: order.error ?? "El proveedor informó una devolución pendiente.",
          }
        : null;

  return (
    <section
      data-testid="flow-tracker"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-base font-bold">Seguimiento</h2>
        <div className="flex items-center gap-1">
          {order.simulated && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
              SIMULADO
            </span>
          )}
          <span
            data-testid="order-state"
            className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700"
          >
            {ORDER_STATE_LABELS[order.state]}
          </span>
        </div>
      </div>

      <ol className="space-y-1.5 text-sm">
        {ORDER_STATE_ORDER.map((st, i) => {
          const reached = atLeast(order.state, st);
          const current = order.state === st;
          return (
            <li
              key={st}
              data-testid={`tracker-${st}`}
              data-reached={reached ? "true" : "false"}
              aria-current={current ? "step" : undefined}
              className={`flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 ${
                current
                  ? "bg-emerald-50 font-semibold text-emerald-900"
                  : reached
                    ? "text-slate-700"
                    : "text-slate-400"
              }`}
            >
              <span
                className={`flex h-5 w-5 flex-none items-center justify-center rounded-full text-[11px] font-bold ${
                  reached ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-500"
                }`}
              >
                {reached ? "✓" : i + 1}
              </span>
              <span className="min-w-0 flex-1 truncate">{ORDER_STATE_LABELS[st]}</span>
              {current && (
                <span className="shrink-0 text-[11px] font-semibold text-emerald-700">actual</span>
              )}
            </li>
          );
        })}
      </ol>

      {alert && (
        <div
          data-testid="order-alert"
          role="alert"
          className={`mt-3 rounded-xl border p-3 text-sm ${
            alert.tone === "rose"
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-amber-200 bg-amber-50 text-amber-900"
          }`}
        >
          <p className="font-bold">{alert.label}</p>
          <p className="mt-0.5">{alert.text}</p>
        </div>
      )}

      {order.steps.length > 0 && (
        <div className="mt-3 border-t border-slate-100 pt-2">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Pasos registrados
          </p>
          <ul className="space-y-0.5 text-[11px] text-slate-500">
            {order.steps.map((s) => (
              <li key={s.step} className="break-all">
                <span className="font-semibold text-slate-600">{s.step}:</span> {s.ref} ·{" "}
                {formatTime(s.at)}
                {s.simulated ? " (sim)" : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
