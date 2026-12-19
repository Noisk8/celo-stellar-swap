import { afterEach, describe, expect, it } from "vitest";
import {
  ConfigError,
  ExecutionBlockedError,
  assertExecutionAllowed,
  getServerConfig,
  resetServerConfigCache,
  toPublicConfig,
} from "@/lib/config";
import { VANK } from "@/lib/chains";

const ENV_KEYS = [
  "APP_MODE",
  "STELLAR_NETWORK",
  "ALLOW_MAINNET_EXECUTION",
  "VANK_BASE_URL",
  "LAYERSWAP_API_KEY",
  "STELLAR_TESTNET_USDC_ISSUER",
  "NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID",
] as const;

const saved: Record<string, string | undefined> = {};
for (const k of ENV_KEYS) saved[k] = process.env[k];

function resetEnv() {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  resetServerConfigCache();
}

afterEach(() => {
  resetEnv();
});

describe("config del servidor y guardas mainnet", () => {
  it("por defecto es demo y bloquea la ejecución", () => {
    resetEnv();
    delete process.env.APP_MODE;
    resetServerConfigCache();
    const cfg = getServerConfig();
    expect(cfg.mode).toBe("demo");
    expect(cfg.stellarNetwork).toBe("testnet");
    expect(cfg.allowMainnetExecution).toBe(false);
    expect(() => assertExecutionAllowed(cfg, "layerswap-swap-create")).toThrow(
      ExecutionBlockedError,
    );
    expect(toPublicConfig(cfg, null).executionEnabled).toBe(false);
  });

  it("integración en testnet con VANK producción se bloquea (config mixta)", () => {
    resetEnv();
    process.env.APP_MODE = "integration";
    process.env.STELLAR_NETWORK = "testnet";
    process.env.VANK_BASE_URL = VANK.production.baseUrl;
    resetServerConfigCache();
    expect(() => getServerConfig()).toThrow(ConfigError);
  });

  it("integración en public con VANK sandbox se bloquea (config mixta)", () => {
    resetEnv();
    process.env.APP_MODE = "integration";
    process.env.STELLAR_NETWORK = "public";
    process.env.VANK_BASE_URL = VANK.sandbox.baseUrl;
    resetServerConfigCache();
    expect(() => getServerConfig()).toThrow(ConfigError);
  });

  it("integración public sin ALLOW_MAINNET_EXECUTION sigue bloqueando mainnet", () => {
    resetEnv();
    process.env.APP_MODE = "integration";
    process.env.STELLAR_NETWORK = "public";
    delete process.env.ALLOW_MAINNET_EXECUTION;
    resetServerConfigCache();
    const cfg = getServerConfig();
    expect(cfg.mode).toBe("integration");
    expect(cfg.allowMainnetExecution).toBe(false);
    expect(() => assertExecutionAllowed(cfg, "layerswap-swap-create")).toThrow(
      ExecutionBlockedError,
    );
    expect(() => assertExecutionAllowed(cfg, "vank-withdrawal")).toThrow(
      ExecutionBlockedError,
    );
    expect(() => assertExecutionAllowed(cfg, "stellar-mainnet-payment")).toThrow(
      ExecutionBlockedError,
    );
  });

  it("ALLOW_MAINNET_EXECUTION=true explícito habilita acciones tras la guarda", () => {
    resetEnv();
    process.env.APP_MODE = "integration";
    process.env.STELLAR_NETWORK = "public";
    process.env.ALLOW_MAINNET_EXECUTION = "true";
    resetServerConfigCache();
    const cfg = getServerConfig();
    expect(() => assertExecutionAllowed(cfg, "vank-withdrawal")).not.toThrow();
  });

  it("toPublicConfig nunca filtra credenciales", () => {
    resetEnv();
    process.env.APP_MODE = "integration";
    process.env.STELLAR_NETWORK = "public";
    process.env.LAYERSWAP_API_KEY = "super-secret-key-123";
    process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID = "wc-public-id";
    resetServerConfigCache();
    const cfg = getServerConfig();
    const pub = toPublicConfig(cfg, true);
    expect(pub.flags.layerswapKeyConfigured).toBe(true);
    const json = JSON.stringify(pub);
    expect(json).not.toContain("super-secret-key-123");
    expect(json).not.toContain("super-secret");
    expect(pub.walletConnectProjectId).toBe("wc-public-id");
  });
});
