/**
 * Billetera Stellar real (lado cliente): Stellar Wallets Kit.
 *
 * Módulos:
 *  - Varial (ex Freighter; extensión de navegador) — siempre disponible.
 *  - WalletConnect (móvil) — solo si NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID
 *    está definido; si falta, la opción se deshabilita explícitamente.
 *
 * La firma SIEMPRE ocurre en la billetera del usuario. Aquí no se manejan
 * frases semilla ni llaves privadas.
 */

import {
  WalletSignatureCancelledError,
  type StellarWallet,
  type StellarWalletConnection,
} from "../types";

export type WalletKitKind = "varial" | "walletconnect";

function isCancelError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes("cancel") ||
    msg.includes("reject") ||
    msg.includes("denied") ||
    msg.includes("closed") ||
    msg.includes("declin")
  );
}

export class WalletsKitStellarWallet implements StellarWallet {
  readonly id: string;

  constructor(
    private readonly kind: WalletKitKind,
    private readonly networkPassphrase: string,
    private readonly walletConnectProjectId: string | undefined,
    private readonly network: "testnet" | "public",
  ) {
    this.id = `wallets-kit-${kind}`;
  }

  private async loadKit() {
    const [mod, varialMod, wcMod] = await Promise.all([
      import("@creit.tech/stellar-wallets-kit"),
      import("@creit.tech/stellar-wallets-kit/modules/varial"),
      import("@creit.tech/stellar-wallets-kit/modules/wallet-connect"),
    ]);
    const { StellarWalletsKit, Networks } = mod;
    const modules = [new varialMod.VarialModule()];
    const WalletConnectModule = wcMod.WalletConnectModule;
    if (this.walletConnectProjectId) {
      modules.push(
        new WalletConnectModule({
          projectId: this.walletConnectProjectId,
          metadata: {
            name: "Celo-Stellar Swap",
            description: "COPm (Celo) → USDC (Stellar) → COP por Bre-B",
            url: typeof window !== "undefined" ? window.location.origin : "https://localhost",
            icons: [],
          },
        }),
      );
    }
    StellarWalletsKit.init({
      modules,
      network: this.network === "public" ? Networks.PUBLIC : Networks.TESTNET,
    });
    return StellarWalletsKit;
  }

  async connect(): Promise<StellarWalletConnection> {
    if (typeof window === "undefined") {
      throw new Error("La billetera Stellar solo puede conectarse en el navegador");
    }
    if (this.kind === "walletconnect" && !this.walletConnectProjectId) {
      throw new Error(
        "WalletConnect móvil no está configurado: falta NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID.",
      );
    }
    const kit = await this.loadKit();
    try {
      const { address } = await kit.authModal();
      return { publicKey: address, walletId: this.id, network: this.network };
    } catch (err) {
      if (isCancelError(err)) throw new WalletSignatureCancelledError();
      throw err;
    }
  }

  async getPublicKey(): Promise<string | null> {
    try {
      const kit = await this.loadKit();
      const { address } = await kit.getAddress();
      return address || null;
    } catch {
      return null;
    }
  }

  async signAuthEntry(authEntryXdr: string): Promise<string> {
    const kit = await this.loadKit();
    try {
      const res = await kit.signAuthEntry(authEntryXdr, {
        networkPassphrase: this.networkPassphrase,
      });
      return res.signedAuthEntry;
    } catch (err) {
      if (isCancelError(err)) throw new WalletSignatureCancelledError();
      throw err;
    }
  }

  async signTransaction(xdr: string): Promise<string> {
    const kit = await this.loadKit();
    try {
      const res = await kit.signTransaction(xdr, {
        networkPassphrase: this.networkPassphrase,
      });
      return res.signedTxXdr;
    } catch (err) {
      if (isCancelError(err)) throw new WalletSignatureCancelledError();
      throw err;
    }
  }

  async disconnect(): Promise<void> {
    try {
      const kit = await this.loadKit();
      await kit.disconnect();
    } catch {
      // nada que desconectar
    }
  }
}
