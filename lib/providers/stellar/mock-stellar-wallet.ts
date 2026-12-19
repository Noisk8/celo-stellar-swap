/**
 * Billetera Stellar SIMULADA (solo modo demo).
 *
 * - La clave pública es determinista y pública; NUNCA debe recibir fondos.
 * - No firma de verdad: devuelve marcadores `SIM-…` (sin forma de
 *   transacción/hash real).
 * - Soporta simular cancelación de la siguiente firma (para probar el
 *   estado "firma cancelada").
 */

import {
  WalletSignatureCancelledError,
  type StellarWallet,
  type StellarWalletConnection,
} from "../types";

/** Clave pública demo (simulación, sin fondos). */
export const DEMO_STELLAR_PUBLIC_KEY =
  "GCGE2IAC24HEBUTFUFEQ6KMKSAD7FTBKT3UYXCKLPYYG4U32FFIWNTXC";

/** Dirección Celo demo (simulada, sin fondos). */
export const DEMO_CELO_ADDRESS = "0x5A17e0d3a0c0ffee111122223333444455556666";

let cancelNextSignature = false;

/** Solo para tests/demo: la próxima firma se cancela como si la usuaria cerrara la billetera. */
export function setMockCancelNextSignature(value: boolean): void {
  cancelNextSignature = value;
}

export class MockStellarWallet implements StellarWallet {
  readonly id = "mock-stellar-simulado";
  private connected = false;

  constructor(private readonly address: string = DEMO_STELLAR_PUBLIC_KEY) {}

  async connect(): Promise<StellarWalletConnection> {
    this.connected = true;
    return {
      publicKey: this.address,
      walletId: this.id,
      network: "testnet",
    };
  }

  async getPublicKey(): Promise<string | null> {
    return this.connected ? this.address : null;
  }

  async signAuthEntry(authEntryXdr: string): Promise<string> {
    if (cancelNextSignature) {
      cancelNextSignature = false;
      throw new WalletSignatureCancelledError();
    }
    if (!authEntryXdr) throw new Error("Challenge SEP-10 vacío");
    return `SIM-SIGNED-AUTH-${this.address.slice(0, 6)}`;
  }

  async signTransaction(xdr: string): Promise<string> {
    if (cancelNextSignature) {
      cancelNextSignature = false;
      throw new WalletSignatureCancelledError();
    }
    if (!xdr) throw new Error("Transacción Stellar vacía");
    return `SIM-SIGNED-TX-${this.address.slice(0, 6)}`;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }
}
