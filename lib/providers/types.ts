/**
 * Contratos de los adaptadores reemplazables.
 *
 * Cuatro interfaces: SwapProvider, BridgeProvider, StellarWallet y
 * OffRampProvider. La demo usa implementaciones simuladas (simulated=true);
 * la integración usa proveedores reales (solo lectura por defecto).
 *
 * Regla de oro: todos los montos viajan como strings de unidades mínimas
 * (bigint). Nunca se usa number para calcular.
 */

export interface SwapQuote {
  providerId: string;
  simulated: boolean;
  /** Unidades mínimas de COPm (18 decimales). */
  amountInCopm: string;
  /** Unidades mínimas de USDT en Celo (6 decimales). */
  amountOutUsdt: string;
  /** Costo estimado de la pierna en bps (informativo). */
  feeBps: number;
  /** Epoch ms en que vence la cotización. */
  expiresAt: number;
  note?: string;
}

export interface BridgeQuote {
  providerId: string;
  simulated: boolean;
  /** Unidades mínimas de USDT en Celo (6 decimales). */
  amountInUsdt: string;
  /** Unidades mínimas de USDC nativo en Stellar (7 decimales). */
  amountOutUsdc: string;
  feeBps: number;
  etaMinutes: [number, number];
  expiresAt: number;
  note?: string;
}

export interface OffRampQuote {
  providerId: string;
  simulated: boolean;
  /** Unidades mínimas de USDC en Stellar (7 decimales). */
  amountInUsdc: string;
  /** Unidades mínimas de COP (2 decimales). */
  amountOutCop: string;
  feeBps: number;
  /** Tasa COP por USDC como racional (para recálculo exacto). */
  rateNum: string;
  rateDen: string;
  /** Mínimo de entrada del proveedor en USDC (7 decimales), si aplica. */
  minAmountInUsdc?: string;
  expiresAt: number;
  note?: string;
}

export interface SwapProvider {
  readonly id: string;
  readonly simulated: boolean;
  quote(amountCopmUnits: bigint): Promise<SwapQuote>;
}

export interface BridgeProvider {
  readonly id: string;
  readonly simulated: boolean;
  quote(
    amountUsdtUnits: bigint,
    destinationStellarAddress: string,
  ): Promise<BridgeQuote>;
}

export interface OffRampProvider {
  readonly id: string;
  readonly simulated: boolean;
  quote(amountUsdcUnits: bigint, destinationBreBKey: string): Promise<OffRampQuote>;
}

/** Ticket de retiro devuelto por el proveedor de off-ramp (SEP-6). */
export interface WithdrawalTicket {
  providerId: string;
  withdrawalId: string;
  /** Estado crudo del proveedor. */
  status: string;
  /** Cuenta destino donde enviar el USDC (cuando el proveedor la indica). */
  destinationAccount?: string;
  memo?: string;
  memoType?: string;
  /** COP neto estimado por el proveedor (2 decimales). */
  amountOutCop?: string;
  /** Beneficiario resuelto por el proveedor (mostrar antes de autorizar). */
  beneficiaryName?: string;
  simulated: boolean;
}

/** Estado de la transacción del proveedor de off-ramp. */
export interface ProviderTxStatus {
  providerId: string;
  withdrawalId: string;
  status: string;
  message?: string;
  amountOutCop?: string;
}

/** Ciclo de vida del retiro (solo lo implementa el proveedor de integración). */
export interface OffRampWithdrawalLifecycle {
  createWithdrawal(input: {
    account: string;
    amountUsdcUnits: bigint;
    breBKey: string;
    customer?: CustomerInfo;
    quoteId?: string;
  }): Promise<WithdrawalTicket>;
  getWithdrawalStatus(withdrawalId: string): Promise<ProviderTxStatus>;
}

/** Datos mínimos del cliente para SEP-12 (no se persisten completos). */
export interface CustomerInfo {
  firstName: string;
  lastName: string;
  idType: string;
  idNumber: string;
  email: string;
}

export class ProviderUnavailableError extends Error {
  constructor(
    public readonly providerId: string,
    message: string,
    public readonly hint?: string,
  ) {
    super(message);
    this.name = "ProviderUnavailableError";
  }
}

// ---------------------------------------------------------------------------
// StellarWallet (lado cliente): la firma SIEMPRE ocurre en la billetera.
// ---------------------------------------------------------------------------

export interface StellarWalletConnection {
  publicKey: string;
  walletId: string;
  network: "testnet" | "public";
}

export class WalletSignatureCancelledError extends Error {
  constructor() {
    super("Firma cancelada en la billetera Stellar");
    this.name = "WalletSignatureCancelledError";
  }
}

export interface StellarWallet {
  readonly id: string;
  connect(): Promise<StellarWalletConnection>;
  getPublicKey(): Promise<string | null>;
  /** Firma una entrada de auth SEP-10 (XDR del challenge). Devuelve XDR firmado. */
  signAuthEntry(authEntryXdr: string, networkPassphrase: string): Promise<string>;
  /** Firma una transacción Stellar (XDR). Devuelve XDR firmado. */
  signTransaction(xdr: string, networkPassphrase: string): Promise<string>;
  disconnect(): Promise<void>;
}
