import { describe, expect, it } from "vitest";
import {
  compareQuotes,
  composeQuote,
  isQuoteExpired,
  secondsLeft,
  type ComposedQuote,
} from "@/lib/quote";
import type { BridgeQuote, OffRampQuote, SwapQuote } from "@/lib/providers/types";

function legs(now = 1_000_000n) {
  const swap: SwapQuote = {
    providerId: "mock-swap-simulado",
    simulated: true,
    amountInCopm: (1000n * 10n ** 18n).toString(),
    amountOutUsdt: "294117",
    feeBps: 20,
    expiresAt: Number(now) + 90_000,
  };
  const bridge: BridgeQuote = {
    providerId: "mock-bridge-simulado",
    simulated: true,
    amountInUsdt: "294117",
    amountOutUsdc: "2914400",
    feeBps: 90,
    etaMinutes: [2, 10],
    expiresAt: Number(now) + 120_000,
  };
  const offramp: OffRampQuote = {
    providerId: "mock-offramp-simulado",
    simulated: true,
    amountInUsdc: "2914400",
    amountOutCop: "1150930000", // 11.509.300,00 COP
    feeBps: 250,
    rateNum: "3950",
    rateDen: "1",
    minAmountInUsdc: "10000000",
    expiresAt: Number(now) + 300_000,
  };
  return { swap, bridge, offramp };
}

describe("quote composer", () => {
  it("compone las tres piernas, calcula mínimo y vencimiento global", () => {
    const l = legs();
    const q = composeQuote({ mode: "demo", quoteId: "SIM-Q-1", now: 1_000_000, ...l });
    expect(q.simulated).toBe(true);
    expect(q.netCop).toBe("1150930000");
    // mínimo = neto - 50 bps (floor)
    expect(q.minReceiveCop).toBe("1145175350");
    expect(q.expiresAt).toBe(1_090_000);
    expect(q.warnings.join(" ")).toMatch(/no es atómico/);
    expect(q.warnings.join(" ")).toMatch(/no garantizada/);
    expect(q.warnings.join(" ")).toMatch(/SIMULACIÓN/);
  });

  it("rechaza inconsistencias entre piernas", () => {
    const l = legs();
    expect(() =>
      composeQuote({
        mode: "demo",
        quoteId: "Q",
        now: 1,
        swap: { ...l.swap, amountOutUsdt: "999" },
        bridge: l.bridge,
        offramp: l.offramp,
      }),
    ).toThrow(/Inconsistencia/);
    expect(() =>
      composeQuote({
        mode: "demo",
        quoteId: "Q",
        now: 1,
        swap: l.swap,
        bridge: { ...l.bridge, amountOutUsdc: "1" },
        offramp: l.offramp,
      }),
    ).toThrow(/Inconsistencia/);
  });

  it("marca pierna simulada en integración con aviso explícito", () => {
    const l = legs();
    const q = composeQuote({
      mode: "integration",
      quoteId: "Q",
      now: 1_000_000,
      swap: { ...l.swap, simulated: false },
      bridge: l.bridge,
      offramp: { ...l.offramp, simulated: false },
    });
    expect(q.simulated).toBe(false);
    expect(q.warnings.join(" ")).toMatch(/pierna\(s\) simulada\(s\).*puente/);
  });

  it("detecta vencimiento y empeoramiento", () => {
    const q1 = composeQuote({ mode: "demo", quoteId: "Q1", now: 1_000_000, ...legs() });
    expect(isQuoteExpired(q1, q1.expiresAt - 1)).toBe(false);
    expect(isQuoteExpired(q1, q1.expiresAt)).toBe(true);
    expect(secondsLeft(q1, q1.expiresAt - 5_500)).toBe(6);

    const worse: Pick<ComposedQuote, "netCop" | "minReceiveCop" | "expiresAt"> = {
      netCop: (BigInt(q1.netCop) - 1n).toString(),
      minReceiveCop: (BigInt(q1.minReceiveCop) - 1n).toString(),
      expiresAt: q1.expiresAt,
    };
    const cmp = compareQuotes(q1, worse);
    expect(cmp.worsened).toBe(true);
    expect(cmp.reasons.length).toBe(2);

    const better = { ...q1, netCop: (BigInt(q1.netCop) + 100n).toString() };
    expect(compareQuotes(q1, better).worsened).toBe(false);
  });
});
