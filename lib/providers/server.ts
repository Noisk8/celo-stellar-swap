/**
 * Selector de proveedores de servidor (swap, puente, off-ramp).
 *
 * - Demo: SIEMPRE mocks simulados (no se llama a nada real).
 * - Integración: proveedores reales. En testnet, la pierna del puente
 *   (Layerswap) es simulada porque Layerswap opera mainnet; se avisa en la
 *   cotización y en /api/config (nunca en silencio).
 * - Si una pierna real falla, se propaga ProviderUnavailableError; nunca se
 *   cae a un mock en silencio.
 */

import type { ServerConfig } from "@/lib/config";
import type { BridgeProvider, OffRampProvider, SwapProvider } from "./types";
import { MockSwapProvider } from "./swap/mock-swap";
import { MockBridgeProvider } from "./bridge/mock-bridge";
import { MockOffRampProvider } from "./offramp/mock-offramp";
import { UniswapV4SwapProvider } from "./swap/uniswap-v4-swap";
import { LayerswapBridgeProvider } from "./bridge/layerswap-bridge";
import { VankOffRampProvider } from "./offramp/vank-offramp";

export interface ServerProviders {
  swap: SwapProvider;
  bridge: BridgeProvider;
  offramp: OffRampProvider & Partial<import("./types").OffRampWithdrawalLifecycle>;
}

export function createServerProviders(cfg: ServerConfig): ServerProviders {
  if (cfg.mode === "demo") {
    return {
      swap: new MockSwapProvider(),
      bridge: new MockBridgeProvider(),
      offramp: new MockOffRampProvider(),
    };
  }
  return {
    swap: new UniswapV4SwapProvider(cfg),
    bridge:
      cfg.stellarNetwork === "public"
        ? new LayerswapBridgeProvider(cfg)
        : new MockBridgeProvider(),
    offramp: new VankOffRampProvider(cfg),
  };
}
