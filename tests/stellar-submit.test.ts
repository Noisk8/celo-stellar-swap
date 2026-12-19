import { expect, it } from "vitest";
import { ExecutionBlockedError, getServerConfig } from "@/lib/config";
import { submitSignedTransaction } from "@/lib/stellar/service";

it.each(["demo", "integration"] as const)(
  "blocks a public-network submission in %s mode before decoding or sending it",
  async (mode) => {
    const cfg = {
      ...getServerConfig(),
      stellarNetwork: "public" as const,
      mode,
      allowMainnetExecution: false,
    };
    await expect(submitSignedTransaction(cfg, "")).rejects.toBeInstanceOf(
      ExecutionBlockedError,
    );
  },
);

it.each([false, true])("blocks a demo testnet submission regardless of approval (%s)", async (allowMainnetExecution) => {
  const cfg = { ...getServerConfig(), mode: "demo" as const, stellarNetwork: "testnet" as const, allowMainnetExecution };
  await expect(submitSignedTransaction(cfg, "")).rejects.toBeInstanceOf(ExecutionBlockedError);
});

it("preserves XDR validation for an integration testnet submission", async () => {
  const cfg = { ...getServerConfig(), mode: "integration" as const, stellarNetwork: "testnet" as const, allowMainnetExecution: false };
  await expect(submitSignedTransaction(cfg, "")).rejects.toThrow(/TransactionEnvelope/);
});
