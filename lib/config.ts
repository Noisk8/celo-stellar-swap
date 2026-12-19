/**
 * Configuración del servidor y guarda de ejecución mainnet.
 *
 * Seguridad:
 *  - La ejecución mainnet está BLOQUEADA por defecto, también en backend.
 *    Solo con ALLOW_MAINNET_EXECUTION=true (explícito) se permiten acciones
 *    que mueven valor real en mainnet (crear swap en Layerswap, retiro VANK
 *    en el anchor de producción, pagos en Stellar public).
 *  - El modo demo nunca ejecuta nada real: solo simulaciones etiquetadas.
 *  - No se mezclan cotizaciones mainnet con ejecución testnet: la config
 *    lanza ConfigError si el ambiente del anchor VANK y la red Stellar
 *    configurada son incompatibles.
 *  - Las credenciales (LAYERSWAP_API_KEY, JWT del anchor) viven solo en
 *    servidor y nunca se exponen en /api/config ni en respuestas.
 */

import {
  CELO_DEFAULT_RPC,
  LAYERSWAP,
  STELLAR_HORIZON_PUBLIC,
  STELLAR_HORIZON_TESTNET,
  VANK,
} from "./chains";

export type AppMode = "demo" | "integration";
export type StellarNetwork = "testnet" | "public";

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export class ExecutionBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExecutionBlockedError";
  }
}

export interface ServerConfig {
  mode: AppMode;
  stellarNetwork: StellarNetwork;
  /** true solo si ALLOW_MAINNET_EXECUTION=true y el modo lo permite. */
  allowMainnetExecution: boolean;
  celoRpcUrl: string;
  horizonUrl: string;
  layerswap: {
    baseUrl: string;
    apiKey: string | null;
    sourceNetwork: string;
    destNetwork: string;
    destToken: string;
  };
  vank: {
    baseUrl: string;
    tomlUrl: string;
    /** true si el baseUrl apunta al anchor de producción (mainnet). */
    isProduction: boolean;
    /** SEP-38 sell delivery method for Bre-B withdrawals. */
    sellDeliveryMethod: string;
  };
  uniswapV4: {
    poolFee: number;
    poolTickSpacing: number;
    poolHook: string;
  };
  /** Emisor USDC del sandbox declarado por env (opcional; si no, se lee del toml). */
  stellarTestnetUsdcIssuer: string | null;
  warnings: string[];
}

let cached: ServerConfig | null = null;

function readBool(value: string | undefined, def: boolean): boolean {
  if (value === undefined || value.trim() === "") return def;
  return value === "true" || value === "1";
}

function readInt(value: string | undefined, def: number, name: string): number {
  if (value === undefined || value.trim() === "") return def;
  const n = Number.parseInt(value, 10);
  if (!Number.isInteger(n) || n <= 0) {
    throw new ConfigError(`${name} debe ser un entero positivo (recibido: "${value}")`);
  }
  return n;
}

export function getServerConfig(): ServerConfig {
  if (cached) return cached;

  const mode: AppMode =
    process.env.APP_MODE === "integration" ? "integration" : "demo";
  const stellarNetwork: StellarNetwork =
    process.env.STELLAR_NETWORK === "public" ? "public" : "testnet";
  const allowMainnetExecution = readBool(
    process.env.ALLOW_MAINNET_EXECUTION,
    false,
  );

  const vankBaseUrl =
    process.env.VANK_BASE_URL?.trim() ||
    (stellarNetwork === "public"
      ? VANK.production.baseUrl
      : VANK.sandbox.baseUrl);
  const vankIsProduction = vankBaseUrl.includes("anchor.thisisvank.com") && !vankBaseUrl.includes("dev-stable");

  const warnings: string[] = [];

  // No mezclar cotizaciones mainnet con ejecución testnet.
  if (mode === "integration") {
    if (stellarNetwork === "testnet" && vankIsProduction) {
      throw new ConfigError(
        "Configuración mixta bloqueada: STELLAR_NETWORK=testnet con VANK_BASE_URL de producción (mainnet). " +
          "Usa el sandbox dev-stable-anchor.thisisvank.com para testnet.",
      );
    }
    if (stellarNetwork === "public" && !vankIsProduction) {
      throw new ConfigError(
        "Configuración mixta bloqueada: STELLAR_NETWORK=public con VANK_BASE_URL de sandbox (testnet). " +
          "Usa anchor.thisisvank.com para mainnet.",
      );
    }
    if (!process.env.LAYERSWAP_API_KEY) {
      warnings.push(
        stellarNetwork === "public"
          ? "Falta LAYERSWAP_API_KEY: sin ella no hay cotización real del puente y /api/quote responderá 422 en la pierna del puente (no se simula en silencio)."
          : "Red Stellar testnet: la pierna del puente Layerswap (mainnet) permanece simulada y etiquetada; no se usa para ejecutar valor real.",
      );
    }
    if (stellarNetwork === "testnet") {
      warnings.push(
        "Red Stellar testnet: el puente Layerswap real opera en mainnet; en testnet la pierna de puente permanece simulada y solo las consultas de Celo/Stellar son reales (solo lectura).",
      );
    }
    if (!process.env.STELLAR_TESTNET_USDC_ISSUER) {
      warnings.push(
        "Falta STELLAR_TESTNET_USDC_ISSUER: en testnet el emisor de USDC se leerá del stellar.toml del anchor (si responde).",
      );
    }
  }

  const cfg: ServerConfig = {
    mode,
    stellarNetwork,
    allowMainnetExecution,
    celoRpcUrl: process.env.CELO_RPC_URL?.trim() || CELO_DEFAULT_RPC,
    horizonUrl:
      process.env.HORIZON_URL?.trim() ||
      (stellarNetwork === "public"
        ? STELLAR_HORIZON_PUBLIC
        : STELLAR_HORIZON_TESTNET),
    layerswap: {
      baseUrl: process.env.LAYERSWAP_BASE_URL?.trim() || LAYERSWAP.baseUrl,
      apiKey: process.env.LAYERSWAP_API_KEY?.trim() || null,
      sourceNetwork:
        process.env.LAYERSWAP_SOURCE_NETWORK?.trim() || LAYERSWAP.sourceNetwork,
      destNetwork:
        process.env.LAYERSWAP_DEST_NETWORK?.trim() || LAYERSWAP.destNetwork,
      destToken:
        process.env.LAYERSWAP_DEST_TOKEN?.trim() || LAYERSWAP.destToken,
    },
    vank: {
      baseUrl: vankBaseUrl,
      tomlUrl: `${vankBaseUrl.replace(/\/$/, "")}/.well-known/stellar.toml`,
      isProduction: vankIsProduction,
      sellDeliveryMethod: process.env.VANK_SELL_DELIVERY_METHOD?.trim() || "breb",
    },
    uniswapV4: {
      poolFee: readInt(
        process.env.UNISWAP_V4_POOL_FEE,
        100,
        "UNISWAP_V4_POOL_FEE",
      ),
      poolTickSpacing: readInt(
        process.env.UNISWAP_V4_POOL_TICK_SPACING,
        1,
        "UNISWAP_V4_POOL_TICK_SPACING",
      ),
      poolHook:
        process.env.UNISWAP_V4_POOL_HOOK?.trim() ||
        "0x0000000000000000000000000000000000000000",
    },
    stellarTestnetUsdcIssuer:
      process.env.STELLAR_TESTNET_USDC_ISSUER?.trim() || null,
    warnings,
  };

  cached = cfg;
  return cfg;
}

/** Solo para tests: limpia la caché de configuración. */
export function resetServerConfigCache(): void {
  cached = null;
}

export type GuardedAction =
  | "layerswap-swap-create"
  | "vank-withdrawal"
  | "stellar-mainnet-payment";

/**
 * Guarda de ejecución: lanza ExecutionBlockedError si la acción movería
 * valor real sin la explícita aprobación por env. Las consultas de solo
 * lectura no pasan por esta guarda.
 */
export function assertExecutionAllowed(
  cfg: ServerConfig,
  action: GuardedAction,
): void {
  if (cfg.mode === "demo") {
    throw new ExecutionBlockedError(
      "Modo demo: no se ejecutan acciones reales. Cambia APP_MODE=integration para integraciones de solo lectura.",
    );
  }
  const affectsMainnet =
    action === "stellar-mainnet-payment" ||
    (action === "vank-withdrawal" && cfg.vank.isProduction) ||
    action === "layerswap-swap-create";
  if (affectsMainnet && !cfg.allowMainnetExecution) {
    throw new ExecutionBlockedError(
      `Ejecución mainnet bloqueada por defecto (acción: ${action}). ` +
        "Establece ALLOW_MAINNET_EXECUTION=true solo cuando el proveedor y el uso estén aprobados.",
    );
  }
}

/** Configuración pública que el cliente puede ver (sin secretos). */
export interface PublicConfig {
  mode: AppMode;
  stellarNetwork: StellarNetwork;
  executionEnabled: boolean;
  horizonUrl: string;
  celoRpcConfigured: boolean;
  flags: {
    layerswapKeyConfigured: boolean;
    vankBaseUrl: string;
    vankIsProduction: boolean;
    vankSandboxReachable: boolean | null; // null = aún no se sondea
  };
  /** Project ID público de WalletConnect (opcional; si falta, móvil deshabilitado). */
  walletConnectProjectId: string | null;
  warnings: string[];
}

export function toPublicConfig(
  cfg: ServerConfig,
  vankSandboxReachable: boolean | null,
): PublicConfig {
  return {
    mode: cfg.mode,
    stellarNetwork: cfg.stellarNetwork,
    executionEnabled: cfg.allowMainnetExecution && cfg.mode === "integration",
    horizonUrl: cfg.horizonUrl,
    celoRpcConfigured: Boolean(process.env.CELO_RPC_URL),
    flags: {
      layerswapKeyConfigured: Boolean(cfg.layerswap.apiKey),
      vankBaseUrl: cfg.vank.baseUrl,
      vankIsProduction: cfg.vank.isProduction,
      vankSandboxReachable,
    },
    walletConnectProjectId:
      process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID?.trim() || null,
    warnings: cfg.warnings,
  };
}
