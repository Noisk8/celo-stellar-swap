/**
 * SwapProvider real: Uniswap v4 en Celo mainnet (solo lectura).
 *
 * - Verifica los metadatos on-chain de COPm y USDT (symbol/decimals) contra
 *   las direcciones oficiales: nunca identifica activos solo por símbolo.
 * - Cotiza con el V4Quoter oficial de Celo (eth_call, no firma ni envía nada).
 * - Si el pool no responde, lanza ProviderUnavailableError con mensaje claro:
 *   nunca cae de vuelta a un mock en silencio.
 */

import { createPublicClient, decodeFunctionResult, encodeFunctionData, http } from "viem";
import { celo } from "viem/chains";
import {
  CELO_COPM,
  CELO_USDT,
  UNISWAP_V4_CELO,
  UNISWAP_V4_POOL_CELO,
} from "@/lib/chains";
import type { ServerConfig } from "@/lib/config";
import { ProviderUnavailableError } from "../types";
import type { SwapProvider, SwapQuote } from "../types";

const QUOTER_ABI = [
  {
    type: "function",
    name: "quoteExactInputSingle",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          {
            name: "poolKey",
            type: "tuple",
            components: [
              { name: "currency0", type: "address" },
              { name: "currency1", type: "address" },
              { name: "fee", type: "uint24" },
              { name: "tickSpacing", type: "int24" },
              { name: "hooks", type: "address" },
            ],
          },
          { name: "zeroForOne", type: "bool" },
          { name: "exactAmount", type: "uint128" },
          { name: "hookData", type: "bytes" },
        ],
      },
    ],
    outputs: [
      { name: "amountOut", type: "uint256" },
      { name: "gasEstimate", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "symbol",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
  },
  {
    type: "function",
    name: "decimals",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
  },
] as const;

function makeCeloClient(rpcUrl: string) {
  return createPublicClient({
    chain: celo,
    transport: http(rpcUrl),
  });
}
type CeloPublicClient = ReturnType<typeof makeCeloClient>;

let cachedClient: CeloPublicClient | null = null;
let cachedRpcUrl = "";
let tokensVerified = false;

function getClient(rpcUrl: string): CeloPublicClient {
  if (!cachedClient || cachedRpcUrl !== rpcUrl) {
    cachedClient = makeCeloClient(rpcUrl);
    cachedRpcUrl = rpcUrl;
    tokensVerified = false;
  }
  return cachedClient;
}

async function verifyToken(
  client: CeloPublicClient,
  address: string,
  expectedSymbol: string,
  expectedDecimals: number,
  label: string,
): Promise<void> {
  const [symbol, decimals] = await Promise.all([
    client.readContract({
      address: address as `0x${string}`,
      abi: QUOTER_ABI,
      functionName: "symbol",
    }),
    client.readContract({
      address: address as `0x${string}`,
      abi: QUOTER_ABI,
      functionName: "decimals",
    }),
  ]);
  if (symbol !== expectedSymbol || Number(decimals) !== expectedDecimals) {
    throw new ProviderUnavailableError(
      "uniswap-v4-celo",
      `Verificación de ${label} falló en ${address}: on-chain dice symbol="${symbol}", decimals=${decimals}; esperado symbol="${expectedSymbol}", decimals=${expectedDecimals}.`,
      "No se opera con un activo que no coincide con la dirección oficial.",
    );
  }
}

export class UniswapV4SwapProvider implements SwapProvider {
  readonly id = "uniswap-v4-celo";
  readonly simulated = false;

  constructor(private readonly cfg: ServerConfig) {}

  async quote(amountCopmUnits: bigint): Promise<SwapQuote> {
    if (amountCopmUnits <= 0n) {
      throw new Error("El monto de entrada debe ser mayor que cero");
    }
    try {
      const client = getClient(this.cfg.celoRpcUrl);
      if (!tokensVerified) {
        await verifyToken(client, CELO_COPM.address, "COPm", 18, "COPm");
        await verifyToken(client, CELO_USDT.address, "USDT", 6, "USDT");
        tokensVerified = true;
      }
      const callData = encodeFunctionData({
        abi: QUOTER_ABI,
        functionName: "quoteExactInputSingle",
        args: [
          {
            poolKey: {
              currency0: UNISWAP_V4_POOL_CELO.currency0,
              currency1: UNISWAP_V4_POOL_CELO.currency1,
              fee: this.cfg.uniswapV4.poolFee,
              tickSpacing: this.cfg.uniswapV4.poolTickSpacing,
              hooks: this.cfg.uniswapV4.poolHook as `0x${string}`,
            },
            zeroForOne: false, // vendemos COPm (currency1) -> recibimos USDT (currency0)
            exactAmount: amountCopmUnits,
            hookData: "0x",
          },
        ],
      });
      const callResult = await client.call({
        to: UNISWAP_V4_CELO.quoter as `0x${string}`,
        data: callData,
      });
      if (!callResult.data) {
        throw new ProviderUnavailableError(
          this.id,
          "V4Quoter no devolvió datos (llamada de solo lectura sin resultado).",
        );
      }
      const decoded = decodeFunctionResult({
        abi: QUOTER_ABI,
        functionName: "quoteExactInputSingle",
        data: callResult.data,
      }) as readonly [bigint, bigint];
      const amountOut = decoded[0];
      if (amountOut === 0n) {
        throw new ProviderUnavailableError(
          this.id,
          "El pool COPm/USDT devolvió una cotización cero (sin liquidez).",
        );
      }
      return {
        providerId: this.id,
        simulated: false,
        amountInCopm: amountCopmUnits.toString(),
        amountOutUsdt: amountOut.toString(),
        feeBps: 0, // la tarifa AMM ya está dentro del quote del pool
        expiresAt: Date.now() + 60_000,
        note: "Cotización real de solo lectura (V4Quoter, Celo mainnet 42220)",
      };
    } catch (err) {
      if (err instanceof ProviderUnavailableError) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      throw new ProviderUnavailableError(
        this.id,
        `No fue posible cotizar en Uniswap v4 (Celo): ${msg.slice(0, 300)}`,
        "Verifica CELO_RPC_URL, los parámetros del pool (UNISWAP_V4_POOL_FEE/TICK_SPACING/HOOK) y la liquidez del pool oficial.",
      );
    }
  }
}
