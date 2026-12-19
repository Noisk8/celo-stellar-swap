"use client";

export function SimBanner({
  mode,
  executionEnabled,
  warnings,
}: {
  mode: "demo" | "integration";
  executionEnabled: boolean;
  warnings: string[];
}) {
  if (mode === "demo") {
    return (
      <div
        data-testid="sim-banner"
        className="sticky top-0 z-20 -mx-4 mb-3 bg-amber-400 px-4 py-2 text-center text-sm font-bold text-amber-950 shadow-sm"
        role="status"
      >
        Simulación: no se mueven fondos
      </div>
    );
  }
  return (
    <div
      data-testid="sim-banner"
      className="sticky top-0 z-20 -mx-4 mb-3 bg-sky-700 px-4 py-2 text-center text-sm font-semibold text-white shadow-sm"
      role="status"
    >
      {executionEnabled
        ? "Integración: ejecución mainnet habilitada por configuración"
        : "Integración: solo lectura — ejecución de fondos bloqueada"}
      {warnings.length > 0 && (
        <div className="mt-1 text-xs font-normal opacity-90">{warnings[0]}</div>
      )}
    </div>
  );
}
