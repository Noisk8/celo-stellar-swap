/**
 * Selector de billetera Stellar en el cliente.
 *
 * - Demo: MockStellarWallet (simulada, sin firma real).
 * - Integración: Stellar Wallets Kit (Varial / WalletConnect móvil).
 *
 * La librería del kit se importa dinámicamente dentro de los métodos de la
 * billetera (solo cuando la usuaria conecta), no en el bundle inicial.
 */
"use client";

import type { StellarWallet } from "./types";
import { MockStellarWallet, DEMO_STELLAR_PUBLIC_KEY } from "./stellar/mock-stellar-wallet";
import {
  WalletsKitStellarWallet,
  type WalletKitKind,
} from "./stellar/walletskit-stellar-wallet";

export interface ClientWalletOptions {
  mode: "demo" | "integration";
  network: "testnet" | "public";
  networkPassphrase: string;
  walletConnectProjectId?: string;
}

export function createClientStellarWallet(
  kind: "mock" | WalletKitKind,
  opts: ClientWalletOptions,
): StellarWallet {
  if (opts.mode === "demo" || kind === "mock") {
    return new MockStellarWallet(DEMO_STELLAR_PUBLIC_KEY);
  }
  return new WalletsKitStellarWallet(
    kind,
    opts.networkPassphrase,
    opts.walletConnectProjectId,
    opts.network,
  );
}
