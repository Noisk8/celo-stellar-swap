"use client";

import type { DemoScenario } from "@/lib/orders/machine";

/**
 * Panel de simulación (solo modo demo): forzar vencimiento de la cotización,
 * simular cancelación de firma, elegir escenario de falla y reiniciar.
 * No existe en integración.
 */
export function DemoPanel({
  scenario,
  scenarioLocked,
  onScenarioChange,
  onForceExpire,
  expireDisabled,
  onArmCancel,
  cancelArmed,
  onReset,
}: {
  scenario: DemoScenario;
  scenarioLocked: boolean;
  onScenarioChange: (s: DemoScenario) => void;
  onForceExpire: () => void;
  expireDisabled: boolean;
  onArmCancel: () => void;
  cancelArmed: boolean;
  onReset: () => void;
}) {
  return (
    <section
      data-testid="demo-panel"
      className="rounded-2xl border border-dashed border-amber-400 bg-amber-50/60 p-4"
    >
      <h2 className="text-sm font-bold text-amber-950">Panel de simulación (demo)</h2>
      <p className="mt-1 text-[11px] text-amber-900/80">
        Herramientas para probar estados difíciles sin mover fondos. Todo lo generado aquí es
        ficticio (refs SIM-…).
      </p>

      <label htmlFor="demo-scenario" className="mt-3 block text-xs font-semibold text-amber-950">
        Escenario de la operación
      </label>
      <select
        id="demo-scenario"
        data-testid="select-scenario"
        value={scenario}
        disabled={scenarioLocked}
        onChange={(e) => onScenarioChange(e.target.value as DemoScenario)}
        className="mt-1 w-full rounded-xl border border-amber-300 bg-white px-3 py-2.5 text-sm disabled:opacity-60"
      >
        <option value="none">Normal (flujo completo simulado)</option>
        <option value="wrong-issuer">USDC con emisor incorrecto</option>
        <option value="no-receipt">Puente completado sin pago en Stellar</option>
        <option value="refund">Retiro rechazado → devolución pendiente</option>
      </select>
      {scenarioLocked && (
        <p className="mt-1 text-[11px] text-amber-800">
          El escenario quedó fijado al confirmar el swap.
        </p>
      )}

      <div className="mt-3 grid grid-cols-1 gap-2">
        <button
          type="button"
          data-testid="btn-force-expire"
          onClick={onForceExpire}
          disabled={expireDisabled}
          className="w-full rounded-xl border border-amber-400 bg-white px-3 py-2.5 text-sm font-semibold text-amber-950 disabled:opacity-50"
        >
          Forzar vencimiento de la cotización
        </button>
        <button
          type="button"
          data-testid="btn-arm-cancel-signature"
          onClick={onArmCancel}
          className={`w-full rounded-xl border px-3 py-2.5 text-sm font-semibold ${
            cancelArmed
              ? "border-rose-400 bg-rose-100 text-rose-900"
              : "border-amber-400 bg-white text-amber-950"
          }`}
        >
          {cancelArmed
            ? "Próxima firma se cancelará (toca de nuevo para desarmar)"
            : "Simular cancelación de la próxima firma"}
        </button>
        <button
          type="button"
          data-testid="btn-reset-demo"
          onClick={onReset}
          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700"
        >
          Reiniciar demo
        </button>
      </div>
    </section>
  );
}
