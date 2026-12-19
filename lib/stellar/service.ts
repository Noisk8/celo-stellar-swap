/**
 * Servicio Stellar (solo servidor): verificación y preparación de pagos USDC.
 *
 * Reglas:
 *  - Ninguna llave privada vive aquí; las transacciones se construyen SIN
 *    firmar y la firma ocurre siempre en la billetera Stellar del usuario.
 *  - "USDC recibido" SOLO se marca si el pago existe en Horizon con:
 *      red correcta, asset_code="USDC", asset_issuer del ambiente,
 *      destination = cuenta del usuario y amount >= mínimo cotizado.
 *    Que el puente diga "completed" no basta.
 *  - Los montos se parsean con parseDecimal (strings exactos), nunca Number.
 */

import {
  Asset,
  BASE_FEE,
  Horizon,
  Memo,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { assertExecutionAllowed, type ServerConfig } from "@/lib/config";
import { parseDecimal, formatUnits } from "@/lib/money";
import { STELLAR_USDC_DECIMALS } from "@/lib/chains";

export function networkPassphrase(cfg: ServerConfig): string {
  return cfg.stellarNetwork === "public" ? Networks.PUBLIC : Networks.TESTNET;
}

export function horizonServer(cfg: ServerConfig): Horizon.Server {
  return new Horizon.Server(cfg.horizonUrl, { allowHttp: false });
}

/** Verificación criptográfica de dirección Stellar (además del regex). */
export function isValidStellarAccount(address: string): boolean {
  return StrKey.isValidEd25519PublicKey(address);
}

export interface ReceiptCheck {
  verified: boolean;
  reason: string;
  /** Hash del pago SOLO cuando existe de verdad en la red. */
  txHash?: string;
  amountUnits?: string;
  network?: string;
}

export interface VerifyReceiptInput {
  destination: string;
  /** Emisor esperado según red (Circle mainnet o el del toml en testnet). */
  issuer: string;
  /** Monto mínimo en unidades de USDC (7 dec) que debe llegar. */
  minAmountUnits: bigint;
}

/**
 * Busca en los pagos recientes de la cuenta un pago USDC que cumpla TODAS
 * las condiciones (emisor, destino, monto). Ignora cualquier asset con
 * código distinto o emisor distinto (p.ej. un USDC falso de otro emisor).
 */
export async function verifyUsdcReceipt(
  cfg: ServerConfig,
  input: VerifyReceiptInput,
): Promise<ReceiptCheck> {
  if (!isValidStellarAccount(input.destination)) {
    return { verified: false, reason: "La cuenta destino Stellar no es válida." };
  }
  if (!isValidStellarAccount(input.issuer)) {
    return { verified: false, reason: "El emisor USDC del ambiente no es válido." };
  }
  if (input.minAmountUnits <= 0n) {
    return { verified: false, reason: "El monto mínimo a verificar debe ser > 0." };
  }
  const server = horizonServer(cfg);
  let payments: Horizon.ServerApi.PaymentOperationRecord[];
  try {
    const page = await server
      .payments()
      .forAccount(input.destination)
      .order("desc")
      .limit(50)
      .call();
    payments = page.records as Horizon.ServerApi.PaymentOperationRecord[];
  } catch (err) {
    return {
      verified: false,
      reason: `Horizon ${cfg.stellarNetwork} no respondió: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  let sawWrongIssuer = false;
  for (const p of payments) {
    if (p.type !== "payment") continue;
    const rec = p as unknown as Record<string, unknown>;
    const assetType = rec.asset_type;
    const assetCode = rec.asset_code;
    const assetIssuer = rec.asset_issuer;
    const to = rec.to;
    const amount = rec.amount;
    if (assetType !== "credit_alphanum4") continue;
    if (assetCode !== "USDC") continue;
    if (assetIssuer !== input.issuer) {
      if (to === input.destination) sawWrongIssuer = true;
      continue;
    }
    if (to !== input.destination) continue;
    if (typeof amount !== "string") continue;
    let units: bigint;
    try {
      units = parseDecimal(amount, STELLAR_USDC_DECIMALS);
    } catch {
      continue;
    }
    if (units >= input.minAmountUnits) {
      return {
        verified: true,
        reason: `Pago USDC verificado en Horizon ${cfg.stellarNetwork}: emisor ${input.issuer.slice(0, 6)}…, destino ${input.destination.slice(0, 6)}…, monto ${formatUnits(units, 7)} USDC.`,
        txHash: typeof rec.transaction_hash === "string" ? rec.transaction_hash : undefined,
        amountUnits: units.toString(),
        network: cfg.stellarNetwork,
      };
    }
  }

  return {
    verified: false,
    reason: sawWrongIssuer
      ? "Se encontró un pago con ticker USDC pero de un emisor distinto al oficial. No se acredita como USDC recibido."
      : "Aún no aparece en Horizon un pago USDC con emisor, destino y monto correctos. El puente 'completed' no basta.",
  };
}

export interface TrustlineCheck {
  ok: boolean;
  reason: string;
  hasUsdcTrustline: boolean;
  xlmBalance?: string;
}

/** Consulta si la cuenta existe en Horizon y tiene trustline del USDC correcto. */
export async function checkAccountUsdcReady(
  cfg: ServerConfig,
  account: string,
  issuer: string,
): Promise<TrustlineCheck> {
  if (!isValidStellarAccount(account)) {
    return { ok: false, reason: "Cuenta Stellar inválida", hasUsdcTrustline: false };
  }
  try {
    const acc = await horizonServer(cfg).loadAccount(account);
    const balances = acc.balances as unknown as Array<Record<string, unknown>>;
    const hasUsdc = balances.some(
      (b) =>
        b.asset_type === "credit_alphanum4" &&
        b.asset_code === "USDC" &&
        b.asset_issuer === issuer,
    );
    const native = balances.find((b) => b.asset_type === "native");
    return {
      ok: true,
      hasUsdcTrustline: hasUsdc,
      xlmBalance: typeof native?.balance === "string" ? native.balance : undefined,
      reason: hasUsdc
        ? "Cuenta activa con trustline USDC del emisor correcto."
        : "La cuenta existe pero no tiene trustline del USDC oficial.",
    };
  } catch (err) {
    return {
      ok: false,
      hasUsdcTrustline: false,
      reason: `No se pudo cargar la cuenta en Horizon: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export interface BuildPaymentInput {
  source: string;
  destination: string;
  amountUnits: bigint;
  memo?: string;
  memoType?: "id" | "text" | "hash";
  issuer: string;
  timeoutSeconds?: number;
}

/**
 * Construye una transacción Stellar SIN FIRMAR (Payment USDC + Memo).
 * El XDR devuelto se envía al cliente para que la billetera lo firme.
 */
export async function buildUsdcPaymentXdr(
  cfg: ServerConfig,
  input: BuildPaymentInput,
): Promise<{ xdr: string; networkPassphrase: string; memo: string }> {
  if (!isValidStellarAccount(input.source) || !isValidStellarAccount(input.destination)) {
    throw new Error("Cuenta Stellar inválida al construir el pago");
  }
  if (!isValidStellarAccount(input.issuer)) {
    throw new Error("Emisor USDC inválido al construir el pago");
  }
  if (input.amountUnits <= 0n) throw new Error("Monto de pago inválido");
  const account = await horizonServer(cfg).loadAccount(input.source);
  const passphrase = networkPassphrase(cfg);
  const asset = new Asset("USDC", input.issuer);
  let builder = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: passphrase,
  }).addOperation(
    Operation.payment({
      destination: input.destination,
      asset,
      amount: formatUnits(input.amountUnits, STELLAR_USDC_DECIMALS),
    }),
  );
  const memo = input.memo?.trim();
  if (memo) {
    if (input.memoType === "text") builder = builder.addMemo(Memo.text(memo));
    else if (input.memoType === "hash") builder = builder.addMemo(Memo.hash(memo));
    else builder = builder.addMemo(Memo.id(memo));
  }
  const tx = builder.setTimeout(input.timeoutSeconds ?? 300).build();
  return {
    xdr: tx.toXDR(),
    networkPassphrase: passphrase,
    memo: memo ?? "",
  };
}

/**
 * Envía una transacción YA FIRMADA por la billetera del usuario.
 * No se confía en que el llamador ya haya comprobado la guarda.
 */
export async function submitSignedTransaction(
  cfg: ServerConfig,
  signedXdr: string,
): Promise<{ hash: string; ledger?: number }> {
  if (cfg.mode === "demo" || cfg.stellarNetwork === "public") {
    assertExecutionAllowed(cfg, "stellar-mainnet-payment");
  }
  const passphrase = networkPassphrase(cfg);
  const tx = TransactionBuilder.fromXDR(signedXdr, passphrase);
  const res = await horizonServer(cfg).submitTransaction(tx);
  return {
    hash: res.hash,
    ledger: typeof res.ledger === "number" ? res.ledger : undefined,
  };
}

/** Sonda de solo lectura a Horizon (para /api/diagnostics). */
export async function probeHorizon(
  cfg: ServerConfig,
): Promise<{ reachable: boolean; latestLedger?: number; error?: string }> {
  try {
    const res = await fetch(cfg.horizonUrl, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(6_000),
      cache: "no-store",
    });
    if (!res.ok) return { reachable: false, error: `HTTP ${res.status}` };
    const body = (await res.json()) as { history_latest_ledger?: number };
    return {
      reachable: true,
      latestLedger:
        typeof body.history_latest_ledger === "number"
          ? body.history_latest_ledger
          : undefined,
    };
  } catch (err) {
    return {
      reachable: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
