import { describe, expect, it } from "vitest";
import {
  MoneyError,
  applyRate,
  divRound,
  formatDisplay,
  formatUnits,
  mulBps,
  parseDecimal,
  subUnits,
  unitsEqualScaled,
} from "@/lib/money";

describe("money (bigint, unidades mínimas)", () => {
  it("parsea y formatea decimales exactos", () => {
    expect(parseDecimal("100", 18)).toBe(100n * 10n ** 18n);
    expect(parseDecimal("1234.5", 2)).toBe(123450n);
    expect(parseDecimal("0.0000001", 7)).toBe(1n);
    expect(formatUnits(123450n, 2)).toBe("1234.5");
    expect(formatUnits(parseDecimal("1.2300", 4), 4)).toBe("1.23");
    expect(formatDisplay(123450n, 2)).toBe("1.234,5");
    expect(formatDisplay(parseDecimal("1234567.891", 3), 3, 2)).toBe("1.234.567,89");
  });

  it("rechaza entradas inválidas", () => {
    expect(() => parseDecimal("-1", 2)).toThrow(MoneyError);
    expect(() => parseDecimal("1,5", 2)).toThrow(MoneyError);
    expect(() => parseDecimal("1e5", 2)).toThrow(MoneyError);
    expect(() => parseDecimal("1.234", 2)).toThrow(MoneyError);
    expect(() => parseDecimal("", 2)).toThrow(MoneyError);
    expect(() => subUnits(1n, 2n)).toThrow(MoneyError);
    expect(() => applyRate(10n, 1n, 0n)).toThrow(MoneyError);
  });

  it("redondea explícitamente floor/ceil", () => {
    expect(divRound(10n, 3n, "floor")).toBe(3n);
    expect(divRound(10n, 3n, "ceil")).toBe(4n);
    expect(mulBps(1000n, 250, "floor")).toBe(25n);
    expect(mulBps(1001n, 50, "ceil")).toBe(6n);
    // 1000 COPm(18) a 3400 COPm/USDT = 294117 unidades USDT (floor), luego fee 20 bps -> 293528
    const gross = applyRate(1000n * 10n ** 18n, 1n, 3400n * 10n ** 12n, "floor");
    expect(gross).toBe(294117n);
    expect(mulBps(gross, 9980, "floor")).toBe(293528n);
  });

  it("compara montos con distintos decimales", () => {
    expect(unitsEqualScaled(1n, 6, 10n, 7)).toBe(true);
    expect(unitsEqualScaled(1n, 6, 11n, 7)).toBe(false);
  });
});
