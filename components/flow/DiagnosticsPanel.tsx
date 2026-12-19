"use client";

export interface DiagnosticLeg {
  leg: string;
  status: "ok" | "error" | "blocked" | "simulated" | string;
  providerId: string;
  message: string;
  hint?: string;
}

export interface DiagnosticsData {
  mode: string;
  stellarNetwork?: string;
  executionEnabled?: boolean;
  legs: DiagnosticLeg[];
  warnings?: string[];
}

/** Panel de diagnóstico real (solo integración): consultas de solo lectura. */
export function DiagnosticsPanel({
  data,
  loading,
  error,
  onRefresh,
}: {
  data: DiagnosticsData | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}) {
  const styles: Record<string, string> = {
    ok: "border-emerald-200 bg-emerald-50 text-emerald-900",
    error: "border-rose-200 bg-rose-50 text-rose-800",
    blocked: "border-amber-200 bg-amber-50 text-amber-900",
    simulated: "border-slate-200 bg-slate-50 text-slate-700",
  };
  return (
    <section
      data-testid="diagnostics-panel"
      className="rounded-2xl border border-sky-200 bg-sky-50/50 p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-sky-950">Diagnóstico de integración</h2>
        <button
          type="button"
          data-testid="btn-diagnostics"
          onClick={onRefresh}
          disabled={loading}
          className="rounded-lg border border-sky-300 bg-white px-3 py-1.5 text-xs font-semibold text-sky-900 disabled:opacity-50"
        >
          {loading ? "Consultando…" : "Consultar estado real"}
        </button>
      </div>
      <p className="mt-1 text-[11px] text-sky-900/80">
        Consultas de solo lectura a Celo/Uniswap v4, Layerswap, VANK (stellar.toml) y Horizon. No se
        firma ni se envía nada.
      </p>
      {error && <p className="mt-2 text-xs text-rose-700">{error}</p>}
      {data && (
        <ul className="mt-3 space-y-2">
          {data.legs.map((leg) => (
            <li
              key={`${leg.leg}-${leg.providerId}`}
              className={`rounded-xl border p-2.5 text-xs ${styles[leg.status] ?? styles.simulated}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold uppercase">{leg.leg}</span>
                <span className="rounded-full bg-white/70 px-2 py-0.5 text-[10px] font-semibold">
                  {leg.status}
                </span>
              </div>
              <p className="mt-1 break-words">{leg.message}</p>
              {leg.hint && <p className="mt-1 text-[11px] opacity-80">{leg.hint}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
