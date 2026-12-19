import { describe, expect, it } from "vitest";
import {
  OrderTransitionError,
  applyProviderStatus,
  applyStellarVerification,
  confirmSwap,
  createOrderRecord,
  markBridgeCompleted,
  markFailed,
  markRefundPending,
  recordWithdrawal,
  type Order,
} from "@/lib/orders/machine";
import { composeQuote } from "@/lib/quote";
import type { ReceiptCheck } from "@/lib/stellar/service";
import type { WithdrawalTicket } from "@/lib/providers/types";

const ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const DEST = "GCGE2IAC24HEBUTFUFEQ6KMKSAD7FTBKT3UYXCKLPYYG4U32FFIWNTXC";

function baseOrder(): Order {
  const quote = composeQuote({
    mode: "demo",
    quoteId: "SIM-Q-TEST",
    now: 1_000_000,
    swap: {
      providerId: "mock-swap-simulado",
      simulated: true,
      amountInCopm: (1000n * 10n ** 18n).toString(),
      amountOutUsdt: "294117",
      feeBps: 20,
      expiresAt: 1_090_000,
    },
    bridge: {
      providerId: "mock-bridge-simulado",
      simulated: true,
      amountInUsdt: "294117",
      amountOutUsdc: "2914400",
      feeBps: 90,
      etaMinutes: [2, 10],
      expiresAt: 1_120_000,
    },
    offramp: {
      providerId: "mock-offramp-simulado",
      simulated: true,
      amountInUsdc: "2914400",
      amountOutCop: "1150930000",
      feeBps: 250,
      rateNum: "3950",
      rateDen: "1",
      minAmountInUsdc: "10000000",
      expiresAt: 1_300_000,
    },
  });
  return createOrderRecord({
    id: "ord-12345678",
    now: 1_000_000,
    quote,
    celoAddress: "0x5A17e0d3a0c0ffee111122223333444455556666",
    stellarAddress: DEST,
    usdcIssuer: ISSUER,
  });
}

const goodReceipt: ReceiptCheck = {
  verified: true,
  reason: "ok",
  txHash: "SIM-STELLAR-PAY-ord12345",
  amountUnits: "2914400",
  network: "testnet",
};

function toReceived(o: Order): Order {
  const a = confirmSwap(o, { now: 1_000_001, freshQuote: true });
  const b = markBridgeCompleted(a, { now: 1_000_002 });
  return applyStellarVerification(
    b,
    {
      receipt: goodReceipt,
      expectedNetwork: "testnet",
      expectedIssuer: ISSUER,
      expectedDestination: DEST,
      minAmountUnits: 2914400n,
    },
    1_000_003,
  );
}

const ticket: WithdrawalTicket = {
  providerId: "mock-offramp-simulado",
  withdrawalId: "SIM-WD-ord12345",
  status: "pending_user_transfer_start",
  simulated: true,
};

describe("máquina de estados de la orden", () => {
  it("confirm-swap exige cotización fresca y direcciones, y es idempotente", () => {
    const o = baseOrder();
    expect(() => confirmSwap(o, { now: 1, freshQuote: false })).toThrow(OrderTransitionError);
    const noAddr = createOrderRecord({
      id: "ord-12345678",
      now: 1_000_000,
      quote: o.quote,
      usdcIssuer: ISSUER,
    });
    expect(() => confirmSwap(noAddr, { now: 1, freshQuote: true })).toThrow(OrderTransitionError);
    const once = confirmSwap(o, { now: 1_000_001, freshQuote: true });
    expect(once.state).toBe("swap_confirmed");
    const twice = confirmSwap(once, { now: 1_000_002, freshQuote: false });
    expect(twice).toBe(once);
    expect(twice.steps.filter((s) => s.step === "swap")).toHaveLength(1);
  });

  it("puente completado NO marca USDC recibido: falta verificación Stellar", () => {
    const a = confirmSwap(baseOrder(), { now: 1_000_001, freshQuote: true });
    const b = markBridgeCompleted(a, { now: 1_000_002 });
    expect(b.state).toBe("bridge_pending");
    expect(b.bridgeReportedCompleted).toBe(true);
    expect(b.receipt).toBeNull();
  });

  it("rechaza recibos con emisor incorrecto, monto bajo o sin red coincidente", () => {
    const b = markBridgeCompleted(
      confirmSwap(baseOrder(), { now: 1_000_001, freshQuote: true }),
      { now: 1_000_002 },
    );
    const wrongIssuer: ReceiptCheck = {
      verified: false,
      reason: "Se encontró un pago con ticker USDC pero de un emisor distinto al oficial.",
      network: "testnet",
    };
    const r1 = applyStellarVerification(
      b,
      {
        receipt: wrongIssuer,
        expectedNetwork: "testnet",
        expectedIssuer: ISSUER,
        expectedDestination: DEST,
        minAmountUnits: 2914400n,
      },
      1_000_003,
    );
    expect(r1.state).toBe("bridge_pending");
    expect(r1.receipt?.verified).toBe(false);

    const low: ReceiptCheck = {
      verified: true,
      reason: "ok",
      txHash: "SIM-X",
      amountUnits: "2914399",
      network: "testnet",
    };
    const r2 = applyStellarVerification(
      b,
      {
        receipt: low,
        expectedNetwork: "testnet",
        expectedIssuer: ISSUER,
        expectedDestination: DEST,
        minAmountUnits: 2914400n,
      },
      1_000_003,
    );
    expect(r2.state).toBe("bridge_pending");
    expect(r2.error).toMatch(/menor al mínimo/);

    const wrongNet: ReceiptCheck = { ...goodReceipt, network: "public" };
    const r3 = applyStellarVerification(
      b,
      {
        receipt: wrongNet,
        expectedNetwork: "testnet",
        expectedIssuer: ISSUER,
        expectedDestination: DEST,
        minAmountUnits: 2914400n,
      },
      1_000_003,
    );
    expect(r3.state).toBe("bridge_pending");
  });

  it("abona solo con confirmación completed del proveedor y en breb_pending", () => {
    const rec = toReceived(baseOrder());
    expect(rec.state).toBe("stellar_received");
    expect(() =>
      applyProviderStatus(
        rec,
        { providerId: "p", withdrawalId: "x", status: "completed" },
        1_000_010,
      ),
    ).toThrow(OrderTransitionError);

    const withWd = recordWithdrawal(rec, {
      ticket,
      brebKeyMasked: "@alp***01",
      now: 1_000_004,
    });
    expect(withWd.state).toBe("breb_pending");
    // Idempotencia: un segundo ticket no reemplaza ni duplica el retiro.
    const again = recordWithdrawal(withWd, {
      ticket: { ...ticket, withdrawalId: "OTRO" },
      brebKeyMasked: "@alp***01",
      now: 1_000_005,
    });
    expect(again.withdrawal?.withdrawalId).toBe(ticket.withdrawalId);
    expect(again.steps.filter((s) => s.step === "withdrawal")).toHaveLength(1);

    const pending = applyProviderStatus(
      withWd,
      { providerId: "p", withdrawalId: ticket.withdrawalId, status: "pending_external" },
      1_000_006,
    );
    expect(pending.state).toBe("breb_pending");

    const paid = applyProviderStatus(
      pending,
      { providerId: "p", withdrawalId: ticket.withdrawalId, status: "completed" },
      1_000_007,
    );
    expect(paid.state).toBe("paid");
    // Terminal: no se revierte ni se vuelve a marcar.
    expect(
      applyProviderStatus(paid, { providerId: "p", withdrawalId: "x", status: "error" }, 1_000_008)
        .state,
    ).toBe("paid");
  });

  it("no crea retiro sin verificación Stellar", () => {
    const b = markBridgeCompleted(
      confirmSwap(baseOrder(), { now: 1_000_001, freshQuote: true }),
      { now: 1_000_002 },
    );
    expect(() =>
      recordWithdrawal(b, { ticket, brebKeyMasked: "@alp***01", now: 1_000_003 }),
    ).toThrow(OrderTransitionError);
  });

  it("maneja devolución pendiente y fallo terminal", () => {
    const refund = markRefundPending(baseOrder(), "reembolso", 1_000_001);
    expect(refund.state).toBe("refund_pending");
    expect(markFailed(refund, "otro", 1_000_002).state).toBe("refund_pending");
    const failed = markFailed(baseOrder(), "cancelada", 1_000_001);
    expect(failed.state).toBe("failed");
    expect(() => confirmSwap(failed, { now: 1, freshQuote: true })).toThrow(OrderTransitionError);

    const rec = toReceived(baseOrder());
    const wd = recordWithdrawal(rec, { ticket, brebKeyMasked: "@alp***01", now: 1_000_004 });
    const providerRefund = applyProviderStatus(
      wd,
      { providerId: "p", withdrawalId: ticket.withdrawalId, status: "error", message: "fail" },
      1_000_005,
    );
    expect(providerRefund.state).toBe("refund_pending");
  });
});
