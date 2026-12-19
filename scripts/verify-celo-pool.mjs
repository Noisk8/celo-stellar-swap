/**
 * Verificación de solo lectura del pool Uniswap v4 COPm/USDT en Celo mainnet.
 * No firma ni envía nada: usa eth_call contra el V4Quoter oficial de Celo.
 *
 * Fuentes de las direcciones (verificadas dic-2026):
 *  - docs.celo.org/build/tools/contracts/uniswap-contracts (v4 en Celo 42220)
 *  - docs.mento.org (StableTokenCOP / COPm en Celo)
 *
 * Uso: node scripts/verify-celo-pool.mjs [RPC_URL]
 */
import { createPublicClient, http } from "viem";
import { celo } from "viem/chains";

const RPC = process.argv[2] ?? "https://forno.celo.org";

// Direcciones verificadas (no por símbolo):
export const CELO_USDT = "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e"; // Tether USD (official), 6 dec
export const CELO_COPM = "0x8a567e2ae79ca692bd748ab832081c45de4041ea"; // Mento COPm (ex cCOP), 18 dec
export const CELO_V4_QUOTER = "0x28566da1093609182dff2cb2a91cfd72e61d66cd"; // V4Quoter (lens)
export const CELO_V4_POOL_MANAGER = "0x288dc841A52FCA2707c6947B3A777c5E56cd87BC";

const quoterAbi = [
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
];

const client = createPublicClient({ chain: celo, transport: http(RPC) });

// currency0 debe ser < currency1 (uint160). USDT < COPm, así que vendemos COPm (currency1): zeroForOne=false.
const [currency0, currency1] =
  CELO_USDT.toLowerCase() < CELO_COPM.toLowerCase()
    ? [CELO_USDT, CELO_COPM]
    : [CELO_COPM, CELO_USDT];
const zeroForOne = currency0 === CELO_USDT ? false : true;

const FEES = [100, 500, 3000, 10000];
const TICK_SPACINGS = [1, 10, 60, 200];
const ONE_COPM = 1000n * 10n ** 18n; // 1000 COPm (18 dec)

let found = 0;
for (const fee of FEES) {
  for (const tickSpacing of TICK_SPACINGS) {
    try {
      const [amountOut] = await client.readContract({
        address: CELO_V4_QUOTER,
        abi: quoterAbi,
        functionName: "quoteExactInputSingle",
        args: [
          {
            poolKey: {
              currency0,
              currency1,
              fee,
              tickSpacing,
              hooks: "0x0000000000000000000000000000000000000000",
            },
            zeroForOne,
            exactAmount: ONE_COPM,
            hookData: "0x",
          },
        ],
      });
      const out = Number(amountOut) / 1e6; // USDT 6 dec
      const price = Number(amountOut) / 1e6 / 1000;
      console.log(`✅ pool fee=${fee} tickSpacing=${tickSpacing}: 1000 COPm -> ${out.toFixed(4)} USDT (≈ ${price.toFixed(4)} USDT/COPm)`);
      found++;
    } catch {
      // pool inexistente o sin liquidez: se ignora en el barrido
    }
  }
}
if (found === 0) {
  console.log("❌ Ningún pool v4 COPm/USDT sin hook respondió en el barrido fee×tickSpacing.");
  console.log("   Posibles causas: parámetros de pool distintos, pool con hook, o inexistencia.");
  console.log("   El adaptador queda configurable por env (UNISWAP_V4_POOL_FEE / TICK_SPACING / HOOK).");
  process.exitCode = 1;
}
