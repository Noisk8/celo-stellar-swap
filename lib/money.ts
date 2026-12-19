/**
 * Aritmética exacta de montos.
 *
 * Regla del proyecto: NUNCA se usa `number` para calcular montos.
 * Todas las cantidades son `bigint` en unidades mínimas (minor units) con
 * decimales explícitos. Las tasas se expressed como racionales
 * (numerador/denominador bigint) y los porcentajes como bps enteros.
 *
 * Redondeo:
 *  - lo que la usuaria PAGA se redondea hacia arriba (ceil),
 *  - lo que la usuaria RECIBE se redondea hacia abajo (floor).
 * El llamador debe elegir el modo explícitamente.
 */

export type Rounding = "floor" | "ceil";

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyError";
  }
}

const DECIMAL_RE = /^(\d+)(?:\.(\d+))?$/;

/**
 * Convierte un decimal estricto ("123.45") a unidades mínimas bigint.
 * Acepta como máximo `decimals` fracciones. No acepta notación científica,
 * negativos, separadores de miles ni comas: la UI normaliza la entrada.
 */
export function parseDecimal(input: string, decimals: number): bigint {
  if (typeof input !== "string") {
    throw new MoneyError("El monto debe ser un string decimal");
  }
  const s = input.trim();
  if (s.length === 0) throw new MoneyError("Monto vacío");
  const m = DECIMAL_RE.exec(s);
  if (!m) {
    throw new MoneyError(
      `Monto inválido: "${input}". Use solo dígitos y como máximo un punto decimal.`,
    );
  }
  const whole = m[1];
  const frac = m[2] ?? "";
  if (frac.length > decimals) {
    throw new MoneyError(
      `El monto tiene más de ${decimals} decimales (unidad mínima excedida)`,
    );
  }
  const padded = frac.padEnd(decimals, "0");
  return BigInt(whole) * 10n ** BigInt(decimals) + (padded ? BigInt(padded) : 0n);
}

/** Formatea unidades bigint a decimal exacto sin notación científica. */
export function formatUnits(units: bigint, decimals: number): string {
  const neg = units < 0n;
  const u = neg ? -units : units;
  const base = 10n ** BigInt(decimals);
  const whole = u / base;
  const frac = u % base;
  let fracStr = frac.toString().padStart(decimals, "0");
  if (decimals > 0) fracStr = fracStr.replace(/0+$/, "");
  const sign = neg ? "-" : "";
  return fracStr ? `${sign}${whole}.${fracStr}` : `${sign}${whole}`;
}

/** Agrupa la parte entera con puntos (estilo es-CO): 1234567 -> "1.234.567". */
export function groupIntegerPart(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/**
 * Formato legible para la UI (solo display; ningún cálculo usa esto).
 * Ej.: formatDisplay(parseDecimal("1234.5", 2), 2) === "1.234,50"
 */
export function formatDisplay(
  units: bigint,
  decimals: number,
  maxFractionDigits = decimals,
): string {
  const neg = units < 0n;
  const u = neg ? -units : units;
  const base = 10n ** BigInt(decimals);
  const whole = u / base;
  const frac = u % base;
  let fracStr = frac.toString().padStart(decimals, "0");
  if (maxFractionDigits < decimals) {
    // Truncar (nunca redondear en display: el monto real ya está en units)
    fracStr = fracStr.slice(0, maxFractionDigits);
  }
  fracStr = fracStr.replace(/0+$/, "");
  const wholeStr = groupIntegerPart(whole.toString());
  const sign = neg ? "-" : "";
  return fracStr ? `${sign}${wholeStr},${fracStr}` : `${sign}${wholeStr}`;
}

/** División entera con redondeo explícito (denominador > 0). */
export function divRound(
  numerator: bigint,
  denominator: bigint,
  rounding: Rounding = "floor",
): bigint {
  if (denominator <= 0n) throw new MoneyError("Denominador inválido");
  if (numerator < 0n) throw new MoneyError("divRound no admite negativos");
  const q = numerator / denominator;
  const r = numerator % denominator;
  if (r === 0n) return q;
  return rounding === "ceil" ? q + 1n : q;
}

/** Aplica un porcentaje en basis points (bps) con redondeo explícito. */
export function mulBps(
  units: bigint,
  bps: number,
  rounding: Rounding = "floor",
): bigint {
  if (!Number.isInteger(bps) || bps < 0 || bps > 1_000_000) {
    throw new MoneyError(`bps inválido: ${bps}`);
  }
  if (units < 0n) throw new MoneyError("mulBps no admite negativos");
  return divRound(units * BigInt(bps), 10_000n, rounding);
}

/** Aplica una tasa racional (rateNum/rateDen) con redondeo explícito. */
export function applyRate(
  units: bigint,
  rateNum: bigint,
  rateDen: bigint,
  rounding: Rounding = "floor",
): bigint {
  if (rateDen <= 0n || rateNum < 0n) throw new MoneyError("Tasa inválida");
  if (units < 0n) throw new MoneyError("applyRate no admite negativos");
  return divRound(units * rateNum, rateDen, rounding);
}

export function addUnits(a: bigint, b: bigint): bigint {
  return a + b;
}

/** Resta que lanza si el resultado sería negativo (dinero nunca negativo). */
export function subUnits(a: bigint, b: bigint): bigint {
  if (b > a) throw new MoneyError("Resultado negativo bloqueado");
  return a - b;
}

export function minUnits(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

export function maxUnits(a: bigint, b: bigint): bigint {
  return a > b ? a : b;
}

/**
 * Convierte una cantidad a bps enteros de un total (solo para display/
 * comparisons de tolerancia; la comparación de montos siempre usa bigint).
 */
export function toBps(part: bigint, whole: bigint): number {
  if (whole <= 0n) return 0;
  return Number((part * 10_000n) / whole);
}

/** Compara dos montos con distintos decimales vía una tasa racional. */
export function unitsEqualScaled(
  a: bigint,
  aDecimals: number,
  b: bigint,
  bDecimals: number,
): boolean {
  if (aDecimals === bDecimals) return a === b;
  if (aDecimals < bDecimals) {
    return a * 10n ** BigInt(bDecimals - aDecimals) === b;
  }
  return a === b * 10n ** BigInt(aDecimals - bDecimals);
}
