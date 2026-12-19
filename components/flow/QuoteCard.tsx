"use client";

import { formatDisplay } from "@/lib/money";
import {
  displayCopm,
  displayUsdc,
  displayUsdt,
  secondsLeft,
  type ComposedQuote,
} from "@/lib/quote";

function Badge({ children, tone = "slate" }: { children: React.ReactNode; tone?: "slate" | "amber" | "emerald" | "rose" }) {
  const tones: Record<string, string> = {
    slate: "bg-slate-100 text-slate-700",
    amber: "bg-amber-100 text-amber-900",
    emerald: "bg-emerald-100 text-emerald-800",
    rose: "bg-rose-100 text-rose-800",
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function QuoteCard({
  quote,
  now,
  expired,
  busy,
  canConfirm,
  onRequote,
  onConfirm,
}: {
  quote: ComposedQuote;
  now: number;
  expired: boolean;
  busy: string | null;
  canConfirm: boolean;
  onRequote: () => void;
  onConfirm: () => void;
}) {
  const left = secondsLeft(quote, now || quote.createdAt);
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");
  const netCop = BigInt(quote.netCop);
  const minCop = BigInt(quote.minReceiveCop);

  return (
    <section
      data-testid="quote-card"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-base font-bold">Tu cotización</h2>
        <div className="flex flex-wrap justify-end gap-1">
          {quote.simulated ? (
            <Badge tone="amber">SIMULADO</Badge>
          ) : (
            <Badge tone="emerald">Datos reales (solo lectura)</Badge>
          )}
          {!quote.simulated &&
            (quote.swap.simulated || quote.bridge.simulated || quote.offramp.simulated) && (
              <Badge tone="amber">Pierna simulada</Badge>
            )}
        </div>
      </div>

      <div className="space-y-2 text-sm">
        <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
          <span className="text-slate-500">Entregas</span>
          <span className="font-semibold tabular-nums">
            {displayCopm(quote.amountInCopm)} COPm
          </span>
        </div>

        <div className="rounded-xl border border-slate-100 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">1. Swap Celo (Uniswap v4)</span>
            <Badge tone={quote.swap.simulated ? "amber" : "emerald"}>
              {quote.swap.simulated ? "simulado" : "real"}
            </Badge>
          </div>
          <p className="mt-1 text-slate-600">
            COPm → USDT: <span className="font-semibold tabular-nums">{displayUsdt(quote.swap.amountOutUsdt)} USDT</span>
          </p>
          <p className="text-xs text-slate-400">
            {quote.swap.providerId} · costo {quote.swap.feeBps} bps
          </p>
        </div>

        <div className="rounded-xl border border-slate-100 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">2. Puente (Layerswap)</span>
            <Badge tone={quote.bridge.simulated ? "amber" : "emerald"}>
              {quote.bridge.simulated ? "simulado" : "real"}
            </Badge>
          </div>
          <p className="mt-1 text-slate-600">
            USDT → USDC nativo en Stellar:{" "}
            <span className="font-semibold tabular-nums">{displayUsdc(quote.bridge.amountOutUsdc)} USDC</span>
          </p>
          <p className="text-xs text-slate-400">
            {quote.bridge.providerId} · costo {quote.bridge.feeBps} bps · ETA {quote.bridge.etaMinutes[0]}–{quote.bridge.etaMinutes[1]} min
          </p>
        </div>

        <div className="rounded-xl border border-slate-100 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">3. Retiro por Bre-B (VANK)</span>
            <Badge tone={quote.offramp.simulated ? "amber" : "emerald"}>
              {quote.offramp.simulated ? "simulado" : "real"}
            </Badge>
          </div>
          <p className="mt-1 text-slate-600">
            USDC → COP por Bre-B:{" "}
            <span className="font-semibold tabular-nums">
              ${formatDisplay(BigInt(quote.offramp.amountOutCop), 2)} COP
            </span>
          </p>
          <p className="text-xs text-slate-400">
            {quote.offramp.providerId} · costo {quote.offramp.feeBps} bps
          </p>
        </div>
      </div>

      <div className="mt-4 rounded-2xl bg-emerald-50 p-4">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-medium text-emerald-900">Neto estimado en pesos</span>
          <span data-testid="quote-net" className="text-2xl font-extrabold tabular-nums text-emerald-950">
            ${formatDisplay(netCop, 2)}
          </span>
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-2 border-t border-emerald-200 pt-2">
          <span className="text-sm text-emerald-900">Mínimo a recibir</span>
          <span data-testid="quote-min" className="text-base font-bold tabular-nums text-emerald-950">
            ${formatDisplay(minCop, 2)}
          </span>
        </div>
        <p className="mt-1 text-[11px] text-emerald-800">
          Estimado, no garantizado. El mínimo aplica si completas dentro de la vigencia.
        </p>
      </div>

      <div className="mt-3 flex items-center justify-between rounded-xl bg-slate-100 px-3 py-2 text-sm">
        <span className="text-slate-600">Vigencia de la cotización</span>
        <span
          data-testid="quote-expiry"
          className={`font-bold tabular-nums ${expired ? "text-rose-700" : "text-slate-800"}`}
        >
          {expired ? "Vencida" : `Vence en ${mm}:${ss}`}
        </span>
      </div>

      {expired && (
        <div
          data-testid="quote-expired-alert"
          className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
          role="alert"
        >
          La cotización venció. Re-cotiza para ver las condiciones actuales antes de confirmar.
        </div>
      )}

      <ul className="mt-3 space-y-1 text-xs text-slate-500">
        {quote.warnings.map((w, i) => (
          <li key={i}>• {w}</li>
        ))}
      </ul>

      <div className="mt-4 flex flex-col gap-2">
        {!expired && (
          <button
            type="button"
            data-testid="btn-confirm-swap"
            onClick={onConfirm}
            disabled={!canConfirm || busy !== null}
            className="w-full rounded-xl bg-emerald-700 px-4 py-3 text-base font-bold text-white shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy === "confirm" ? "Confirmando…" : "Confirmar swap y continuar"}
          </button>
        )}
        <button
          type="button"
          data-testid="btn-requote"
          onClick={onRequote}
          disabled={busy !== null}
          className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-50"
        >
          {busy === "quote" ? "Cotizando…" : "Re-cotizar"}
        </button>
        <p className="text-center text-[11px] text-slate-400">
          El flujo no es atómico: son tres pasos encadenados. La firma se hace en tu billetera.
        </p>
      </div>
    </section>
  );
}
