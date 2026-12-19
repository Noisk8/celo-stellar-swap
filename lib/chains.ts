/**
 * Constantes de red y direcciones verificadas.
 *
 * Regla del proyecto: ningún activo se identifica solo por símbolo.
 * Toda dirección listada aquí fue verificada contra la fuente oficial
 * (documentación o lectura on-chain) en la fecha indicada.
 */

/** Celo mainnet */
export const CELO_CHAIN_ID = 42220;
export const CELO_EXPLORER = "https://celoscan.io";
export const CELO_DEFAULT_RPC = "https://forno.celo.org";

/**
 * COPm (Mento, ex cCOP) en Celo mainnet.
 * Fuente: docs.mento.org → "Addresses" → StableTokenCOP (Celo Mainnet).
 * Verificado on-chain 2026-12-19 vía RPC: symbol()="COPm", decimals()=18.
 */
export const CELO_COPM = {
  address: "0x8a567e2ae79ca692bd748ab832081c45de4041ea",
  decimals: 18,
  symbol: "COPm",
  verifiedOn: "2026-12-19",
} as const;

/**
 * USDT (Tether oficial) en Celo mainnet.
 * Fuente: docs.celo.org → "Fee currency contracts" (Tether USD).
 */
export const CELO_USDT = {
  address: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e",
  decimals: 6,
  symbol: "USDT",
  verifiedOn: "2026-12-19",
} as const;

/**
 * Uniswap v4 en Celo mainnet (42220).
 * Fuente: docs.celo.org → "Uniswap Contracts" y developers.uniswap.org → v4 Deployments.
 */
export const UNISWAP_V4_CELO = {
  poolManager: "0x288dc841A52FCA2707c6947B3A777c5E56cd87BC",
  /** Lens V4Quoter (quoteExactInputSingle), verificado con scripts/verify-celo-pool.mjs */
  quoter: "0x28566da1093609182dff2cb2a91cfd72e61d66cd",
  universalRouter: "0xcb695bc5d3aa22cad1e6df07801b061a05a0233a",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
} as const;

/**
 * Pool oficial COPm/USDT en Uniswap v4 (Celo mainnet).
 * Verificado on-chain 2026-12-19 (solo lectura, scripts/verify-celo-pool.mjs):
 * quoteExactInputSingle(fee=100, tickSpacing=1, hooks=0x0) → 1000 COPm ≈ 0.2975 USDT.
 * currency0 < currency1 (uint160): USDT < COPm.
 */
export const UNISWAP_V4_POOL_CELO = {
  currency0: CELO_USDT.address,
  currency1: CELO_COPM.address,
  fee: 100,
  tickSpacing: 1,
  hook: "0x0000000000000000000000000000000000000000",
  verifiedOn: "2026-12-19",
} as const;

/** Stellar */
export const STELLAR_HORIZON_TESTNET = "https://horizon-testnet.stellar.org";
export const STELLAR_HORIZON_PUBLIC = "https://horizon.stellar.org";
export const STELLAR_FRIENDBOT = "https://friendbot.stellar.org";
export const STELLAR_EXPERT = "https://stellar.expert";

/**
 * USDC de Circle en Stellar mainnet.
 * Fuente: stellar.toml de VANK (anchor.thisisvank.com), verificado 2026-12-19;
 * coincide con el emisor oficial de Circle.
 */
export const STELLAR_USDC_CIRCLE_ISSUER =
  "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
/** USDC en Stellar usa 7 decimales. */
export const STELLAR_USDC_DECIMALS = 7;

/**
 * VANK — anchor Stellar para USDC ⇄ COP (retiros por Bre-B).
 * Fuentes: vank.co/en/anchor-stellar (guía de integración) y stellar.toml
 * de anchor.thisisvank.com, verificados 2026-12-19.
 *
 * Endpoints descubiertos en el stellar.toml de producción:
 *  - SEP-10  WEB_AUTH_ENDPOINT      https://anchor.thisisvank.com/auth
 *  - SEP-6   TRANSFER_SERVER        https://anchor.thisisvank.com/sep6
 *  - SEP-24  TRANSFER_SERVER_SEP24  https://anchor.thisisvank.com/sep24
 *  - SEP-12  KYC_SERVER             https://anchor.thisisvank.com/sep12
 *  - SEP-38  ANCHOR_QUOTE_SERVER    https://anchor.thisisvank.com/sep38
 * En runtime SIEMPRE se leen del stellar.toml del ambiente (fuente de verdad);
 * estas constantes son el respaldo documentado.
 */
export const VANK = {
  production: {
    baseUrl: "https://anchor.thisisvank.com",
    signingKey: "GAAR4YCPM4MURBTMPFK3ITM2DTIFO6NNOSK6NJRL5SJFYPPA6CUZIQB4",
    usdcIssuer: STELLAR_USDC_CIRCLE_ISSUER,
    network: "public" as const,
  },
  sandbox: {
    baseUrl: "https://dev-stable-anchor.thisisvank.com",
    /** El emisor de USDC del sandbox se lee del stellar.toml del ambiente. */
    network: "testnet" as const,
  },
  /** Clave Bre-B de prueba del sandbox (guía oficial VANK, sección 7). */
  testBreBKey: "@alphamunKey01",
  /** Identidad de prueba del sandbox (ficticia, datos oficiales de la guía). */
  testCustomer: {
    firstName: "Tester",
    lastName: "Sandbox",
    idType: "CC",
    idNumber: "1000000001",
    email: "tester@example.com",
  },
  /** Monto mínimo de retiro del sandbox (USDC), según la guía. */
  minWithdrawalUsdc: "1",
  /** Ventas de cotización SEP-38: 5 min retiros, 10 min depósitos (guía). */
  quoteTtlWithdrawSeconds: 300,
} as const;

/** Layerswap v2 — base URL y parámetros de red.
 *  Fuente: docs.layerswap.io/api/overview (verificado 2026-12-19).
 *  La red de Celo se pasa como chain id (42220) según la referencia de GET /quote.
 *  El nombre de la red Stellar destino y el identificador de USDC deben
 *  confirmarse contra GET /networks con una API key (pendiente de credencial).
 */
export const LAYERSWAP = {
  baseUrl: "https://api.layerswap.io/api/v2",
  /** Chain id de Celo; la API acepta chain id numérico para redes EVM. */
  sourceNetwork: "42220",
  /** Nombre sugerido de la red destino; confirmar con GET /networks. */
  destNetwork: "STELLAR_MAINNET",
  /** Identificador del token destino; confirmar con GET /connections. */
  destToken: "USDC",
  sourceToken: CELO_USDT.address,
} as const;
