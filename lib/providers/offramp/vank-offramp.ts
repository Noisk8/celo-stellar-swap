/**
 * OffRampProvider real: VANK (anchor Stellar, retiro USDC -> COP por Bre-B).
 *
 * Implementa SEP-10 (auth), SEP-38 (quote), SEP-6 (withdraw) y SEP-12 (KYC
 * mínimo) según la guía pública de VANK y su stellar.toml.
 *
 * IMPORTANTE (bloqueo conocido, 2026-12-19):
 *  - El sandbox `dev-stable-anchor.thisisvank.com` NO responde (timeout TCP).
 *  - Por eso este adaptador está implementado pero NO ha podido probarse
 *    contra el sandbox. Los endpoints y el emisor USDC se descubren en
 *    runtime desde el `stellar.toml` del ambiente (fuente de verdad);
 *    nunca se hardcodean endpoints de un ambiente.
 *  - Producción (mainnet) es solo de lectura mientras
 *    ALLOW_MAINNET_EXECUTION=false (guarda en config).
 *  - Ningún token de sesión se registra ni se envía al cliente.
 */

import { parse as parseToml } from "smol-toml";
import type { ServerConfig } from "@/lib/config";
import { parseDecimal, formatUnits } from "@/lib/money";
import { isStellarAddress, validateBreBKey } from "@/lib/validation";
import type {
  CustomerInfo,
  OffRampProvider,
  OffRampQuote,
  OffRampWithdrawalLifecycle,
  ProviderTxStatus,
  WithdrawalTicket,
} from "../types";
import { ProviderUnavailableError } from "../types";
import { setAuthToken } from "./jwt-store";

export interface AnchorDiscovery {
  webAuthEndpoint: string;
  transferServer: string;
  kycServer: string | null;
  quoteServer: string | null;
  signingKey: string | null;
  /** Emisor de USDC del ambiente (del bloque CURRENCIES del toml). */
  usdcIssuer: string | null;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const DISCOVERY_TTL_MS = 60_000;
const g = globalThis as unknown as {
  __vankDiscovery?: Map<string, CacheEntry<AnchorDiscovery>>;
  __vankProbe?: Map<string, CacheEntry<{ reachable: boolean; error?: string }>>;
};

function discoveryCache(): Map<string, CacheEntry<AnchorDiscovery>> {
  if (!g.__vankDiscovery) g.__vankDiscovery = new Map();
  return g.__vankDiscovery;
}
function probeCache(): Map<string, CacheEntry<{ reachable: boolean; error?: string }>> {
  if (!g.__vankProbe) g.__vankProbe = new Map();
  return g.__vankProbe;
}

/** Solo para tests. */
export function resetVankCaches(): void {
  discoveryCache().clear();
  probeCache().clear();
}

function strOrUndefined(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

/**
 * Descarga y parsea el stellar.toml del anchor configurado, y extrae los
 * endpoints SEP y el emisor de USDC. Cachea 60 s. Lanza
 * ProviderUnavailableError si el toml no responde o está incompleto.
 */
export async function discoverAnchor(
  cfg: ServerConfig,
  opts: { timeoutMs?: number; force?: boolean } = {},
): Promise<AnchorDiscovery> {
  const url = cfg.vank.tomlUrl;
  const cache = discoveryCache();
  const hit = cache.get(url);
  if (!opts.force && hit && Date.now() < hit.expiresAt) return hit.value;

  let text: string;
  try {
    const res = await fetch(url, {
      headers: { accept: "text/plain, application/toml, */*" },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8_000),
      cache: "no-store",
    });
    if (!res.ok) {
      throw new ProviderUnavailableError(
        "vank-offramp",
        `El stellar.toml de VANK respondió ${res.status} (${url}).`,
      );
    }
    text = await res.text();
  } catch (err) {
    if (err instanceof ProviderUnavailableError) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    throw new ProviderUnavailableError(
      "vank-offramp",
      `No se pudo descargar el stellar.toml del anchor (${url}): ${msg.slice(0, 200)}`,
      "El sandbox de VANK puede estar caído (dev-stable-anchor.thisisvank.com no responde desde 2026-12-19). Verifica VANK_BASE_URL o usa APP_MODE=demo.",
    );
  }

  let toml: Record<string, unknown>;
  try {
    toml = parseToml(text) as Record<string, unknown>;
  } catch (err) {
    throw new ProviderUnavailableError(
      "vank-offramp",
      `stellar.toml inválido: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const webAuthEndpoint = strOrUndefined(toml.WEB_AUTH_ENDPOINT);
  const transferServer = strOrUndefined(toml.TRANSFER_SERVER);
  if (!webAuthEndpoint || !transferServer) {
    throw new ProviderUnavailableError(
      "vank-offramp",
      "El stellar.toml no declara WEB_AUTH_ENDPOINT o TRANSFER_SERVER.",
    );
  }

  // Emisor USDC: buscar en CURRENCIES el código USDC (con código exacto "USDC").
  let usdcIssuer: string | null =
    cfg.stellarNetwork === "testnet" ? cfg.stellarTestnetUsdcIssuer : null;
  const currencies = Array.isArray(toml.CURRENCIES) ? toml.CURRENCIES : [];
  for (const c of currencies) {
    if (c && typeof c === "object") {
      const rec = c as Record<string, unknown>;
      const code = strOrUndefined(rec.code) ?? strOrUndefined(rec.code_template);
      const issuer = strOrUndefined(rec.issuer);
      if (code === "USDC" && issuer && isStellarAddress(issuer)) {
        // Si hay emisor explícito por env en testnet, debe coincidir.
        if (cfg.stellarNetwork === "testnet" && cfg.stellarTestnetUsdcIssuer) {
          if (cfg.stellarTestnetUsdcIssuer !== issuer) {
            throw new ProviderUnavailableError(
              "vank-offramp",
              `Emisor USDC de testnet inconsistente: env=${cfg.stellarTestnetUsdcIssuer}, toml=${issuer}.`,
            );
          }
        }
        if (!usdcIssuer) usdcIssuer = issuer;
      }
    }
  }
  if (!usdcIssuer) {
    throw new ProviderUnavailableError(
      "vank-offramp",
      "No se pudo determinar el emisor USDC del ambiente (ni en stellar.toml ni en STELLAR_TESTNET_USDC_ISSUER).",
    );
  }

  const discovery: AnchorDiscovery = {
    webAuthEndpoint,
    transferServer: transferServer.replace(/\/$/, ""),
    kycServer: strOrUndefined(toml.KYC_SERVER)?.replace(/\/$/, "") ?? null,
    quoteServer: strOrUndefined(toml.ANCHOR_QUOTE_SERVER)?.replace(/\/$/, "") ?? null,
    signingKey: strOrUndefined(toml.SIGNING_KEY) ?? null,
    usdcIssuer,
  };
  cache.set(url, { value: discovery, expiresAt: Date.now() + DISCOVERY_TTL_MS });
  return discovery;
}

/** Sondea (solo lectura) si el anchor responde; cachea 60 s. */
export async function probeAnchorReachable(
  cfg: ServerConfig,
): Promise<{ reachable: boolean; error?: string }> {
  const url = cfg.vank.tomlUrl;
  const cache = probeCache();
  const hit = cache.get(url);
  if (hit && Date.now() < hit.expiresAt) return hit.value;
  try {
    await discoverAnchor(cfg, { timeoutMs: 6_000, force: true });
    const value = { reachable: true };
    cache.set(url, { value, expiresAt: Date.now() + DISCOVERY_TTL_MS });
    return value;
  } catch (err) {
    const value = {
      reachable: false,
      error: err instanceof Error ? err.message : String(err),
    };
    cache.set(url, { value, expiresAt: Date.now() + DISCOVERY_TTL_MS });
    return value;
  }
}

// ---------------------------------------------------------------------------
// SEP-10: autenticación con la billetera Stellar del usuario
// ---------------------------------------------------------------------------

export interface Sep10Challenge {
  transaction: string;
  networkPassphrase: string;
  webAuthEndpoint: string;
}

/** Pide el challenge SEP-10 (GET {WEB_AUTH_ENDPOINT}?account=G...). */
export async function requestSep10Challenge(
  cfg: ServerConfig,
  account: string,
): Promise<Sep10Challenge> {
  if (!isStellarAddress(account)) {
    throw new Error("Cuenta Stellar inválida para SEP-10");
  }
  const anchor = await discoverAnchor(cfg);
  const url = new URL(anchor.webAuthEndpoint);
  url.searchParams.set("account", account);
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
  } catch (err) {
    throw new ProviderUnavailableError(
      "vank-offramp",
      `No se pudo pedir el challenge SEP-10: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!res.ok) {
    throw new ProviderUnavailableError(
      "vank-offramp",
      `SEP-10 challenge respondió ${res.status}: ${(await res.text()).slice(0, 200)}`,
    );
  }
  const body = (await res.json()) as { transaction?: string; network_passphrase?: string };
  if (!body.transaction || !body.network_passphrase) {
    throw new ProviderUnavailableError(
      "vank-offramp",
      "Respuesta SEP-10 sin transaction o network_passphrase.",
    );
  }
  return {
    transaction: body.transaction,
    networkPassphrase: body.network_passphrase,
    webAuthEndpoint: anchor.webAuthEndpoint,
  };
}

/**
 * Envía el challenge firmado por la billetera (POST {WEB_AUTH_ENDPOINT}) y
 * guarda el JWT SOLO en el store de servidor atado a la cuenta. Devuelve
 * true si autenticó. El token nunca se devuelve al cliente.
 */
export async function submitSep10Challenge(
  cfg: ServerConfig,
  account: string,
  signedTransactionXdr: string,
): Promise<boolean> {
  const anchor = await discoverAnchor(cfg);
  let res: Response;
  try {
    res = await fetch(anchor.webAuthEndpoint, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ transaction: signedTransactionXdr }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
  } catch (err) {
    throw new ProviderUnavailableError(
      "vank-offramp",
      `No se pudo enviar el challenge SEP-10: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!res.ok) {
    throw new ProviderUnavailableError(
      "vank-offramp",
      `SEP-10 auth respondió ${res.status}: ${(await res.text()).slice(0, 200)}`,
    );
  }
  const body = (await res.json()) as { token?: string };
  if (!body.token) {
    throw new ProviderUnavailableError("vank-offramp", "SEP-10 no devolvió token.");
  }
  setAuthToken(account, body.token, 24 * 60 * 60 * 1000);
  return true;
}

// ---------------------------------------------------------------------------
// SEP-38 quote
// ---------------------------------------------------------------------------

function responseString(value: unknown): string | null {
  if (typeof value === "string" && /^-?\d+(?:\.\d+)?$/.test(value)) return value;
  return null;
}

export class VankOffRampProvider
  implements OffRampProvider, OffRampWithdrawalLifecycle
{
  readonly id = "vank-offramp";
  readonly simulated = false;

  constructor(private readonly cfg: ServerConfig) {}

  async quote(amountUsdcUnits: bigint, destinationBreBKey: string): Promise<OffRampQuote> {
    if (amountUsdcUnits <= 0n) {
      throw new Error("El monto de entrada debe ser mayor que cero");
    }
    const keyCheck = validateBreBKey(destinationBreBKey);
    if (!keyCheck.ok) throw new Error(keyCheck.error);

    const anchor = await discoverAnchor(this.cfg);
    if (!anchor.quoteServer) {
      throw new ProviderUnavailableError(
        this.id,
        "El stellar.toml de VANK no declara ANCHOR_QUOTE_SERVER (SEP-38).",
      );
    }
    const sellAsset = `stellar:USDC:${anchor.usdcIssuer}`;
    const buyAsset = `iso4217:COP`;
    const usdcDecimal = formatUnits(amountUsdcUnits, 7);

    const body = new URLSearchParams({
      sell_asset: sellAsset,
      buy_asset: buyAsset,
      sell_amount: usdcDecimal,
      sell_delivery_method: this.cfg.vank.sellDeliveryMethod,
      country_code: "CO",
      context: "sep6",
    });

    let res: Response;
    try {
      res = await fetch(`${anchor.quoteServer}/quote`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify(Object.fromEntries(body)),
        signal: AbortSignal.timeout(10_000),
        cache: "no-store",
      });
    } catch (err) {
      throw new ProviderUnavailableError(
        this.id,
        `No se pudo cotizar en VANK SEP-38: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    const text = await res.text();
    if (res.status === 401 || res.status === 403) {
      throw new ProviderUnavailableError(
        this.id,
        "VANK exige autenticación SEP-10 para cotizar (401/403).",
        "Primero completa SEP-10 con la billetera Stellar del usuario.",
      );
    }
    if (!res.ok) {
      throw new ProviderUnavailableError(
        this.id,
        `VANK /quote respondió ${res.status}: ${text.slice(0, 200)}`,
      );
    }

    let data: Record<string, unknown>;
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new ProviderUnavailableError(this.id, "Respuesta SEP-38 de VANK no es JSON válido.");
    }
    const sellAmountLit = responseString(data.sell_amount);
    const buyAmountLit = responseString(data.buy_amount);
    const expiresAtLit = typeof data.expires_at === "string" ? data.expires_at : null;
    if (data.sell_asset !== sellAsset || data.buy_asset !== buyAsset) {
      throw new ProviderUnavailableError(this.id, "Respuesta SEP-38 de VANK con activos distintos a los solicitados.");
    }
    if (!sellAmountLit || !buyAmountLit) {
      throw new ProviderUnavailableError(
        this.id,
        "Respuesta SEP-38 de VANK sin sell_amount/buy_amount legibles.",
      );
    }
    const sellUsdcUnits = parseDecimal(sellAmountLit, 7);
    const buyCopMinor = parseDecimal(buyAmountLit, 2);
    if (sellUsdcUnits !== amountUsdcUnits || buyCopMinor <= 0n) {
      throw new ProviderUnavailableError(this.id, "VANK cotizó cero.");
    }
    // SEP-38 reports the exact requested sell amount and COP received.
    const rateNum = buyCopMinor * 10n ** 5n;
    const rateDen = amountUsdcUnits;
    const feeObject = data.fee && typeof data.fee === "object" ? data.fee as Record<string, unknown> : null;
    const fee = feeObject ? responseString(feeObject.total) : null;
    const feeAsset = feeObject && typeof feeObject.asset === "string" ? feeObject.asset : null;
    let feeBps = 0;
    if (fee && feeAsset === "iso4217:COP") {
      try {
        const feeCop = parseDecimal(fee, 2);
        if (buyCopMinor > 0n) {
          feeBps = Number((feeCop * 10_000n) / buyCopMinor);
        }
      } catch {
        // tarifa no interpretable: se deja 0 (solo informativo)
      }
    }
    const expiresAt = expiresAtLit ? new Date(expiresAtLit).getTime() : Number.NaN;
    if (!Number.isFinite(expiresAt)) {
      throw new ProviderUnavailableError(this.id, "Respuesta SEP-38 de VANK sin expires_at válido.");
    }
    return {
      providerId: this.id,
      simulated: false,
      amountInUsdc: amountUsdcUnits.toString(),
      amountOutCop: buyCopMinor.toString(),
      feeBps,
      rateNum: rateNum.toString(),
      rateDen: rateDen.toString(),
      expiresAt,
      note: "Cotización real SEP-38 de VANK (pendiente de validar contra sandbox)",
    };
  }

  /** Password/desbloqueo del proveedor: crea el retiro SEP-6 (idempotente por quoteId). */
  async createWithdrawal(input: {
    account: string;
    amountUsdcUnits: bigint;
    breBKey: string;
    customer?: CustomerInfo;
    quoteId?: string;
  }): Promise<WithdrawalTicket> {
    const anchor = await discoverAnchor(this.cfg);
    const keyCheck = validateBreBKey(input.breBKey);
    if (!keyCheck.ok) throw new Error(keyCheck.error);
    // La llave completa solo vive en esta llamada; el llamador persiste la máscara.
    const params = new URLSearchParams({
      asset_code: "USDC",
      asset_issuer: anchor.usdcIssuer ?? "",
      account: input.account,
      amount: formatUnits(input.amountUsdcUnits, 7),
      type: "breb",
    });
    if (input.quoteId) {
      params.set("quote_id", input.quoteId);
    }
    const { getAuthToken } = await import("./jwt-store");
    const token = getAuthToken(input.account);
    const headers: Record<string, string> = { accept: "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;

    let res: Response;
    try {
      res = await fetch(`${anchor.transferServer}/withdraw?${params.toString()}`, {
        headers,
        signal: AbortSignal.timeout(15_000),
        cache: "no-store",
      });
    } catch (err) {
      throw new ProviderUnavailableError(
        this.id,
        `No se pudo crear el retiro SEP-6: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    const text = await res.text();
    if (!res.ok) {
      throw new ProviderUnavailableError(
        this.id,
        `SEP-6 /withdraw respondió ${res.status}: ${text.slice(0, 200)}`,
      );
    }
    const body = JSON.parse(text) as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : null;
    if (!id) {
      throw new ProviderUnavailableError(this.id, "SEP-6 /withdraw no devolvió id.");
    }
    // Observación: en VANK el beneficiario se valida al enviar el pago al
    // anchor; con id, la máquina consulta el estado y, si aplica, completa
    // SEP-12 (ver provideCustomerInfo).
    return {
      providerId: this.id,
      withdrawalId: id,
      status: typeof body.status === "string" ? body.status : "pending_user_transfer_start",
      simulated: false,
    };
  }

  async getWithdrawalStatus(withdrawalId: string): Promise<ProviderTxStatus> {
    const anchor = await discoverAnchor(this.cfg);
    let res: Response;
    try {
      res = await fetch(
        `${anchor.transferServer}/transaction?id=${encodeURIComponent(withdrawalId)}`,
        {
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(10_000),
          cache: "no-store",
        },
      );
    } catch (err) {
      throw new ProviderUnavailableError(
        this.id,
        `No se pudo consultar la transacción SEP-6: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    const text = await res.text();
    if (!res.ok) {
      throw new ProviderUnavailableError(
        this.id,
        `SEP-6 /transaction respondió ${res.status}: ${text.slice(0, 200)}`,
      );
    }
    const parsed = JSON.parse(text) as {
      transaction?: Record<string, unknown>;
    };
    const tx = parsed.transaction ?? {};
    const status = typeof tx.status === "string" ? tx.status : "unknown";
    return {
      providerId: this.id,
      withdrawalId,
      status,
      message: typeof tx.message === "string" ? tx.message : undefined,
      amountOutCop:
        typeof tx.amount_out === "string" ? tx.amount_out : undefined,
    };
  }

  /**
   * SEP-12: envía la información mínima del cliente (incluye la llave Bre-B
   * como bank_account_number). Solo debe llamarse cuando el estado es
   * `pending_customer_info_update` y únicamente en el servidor.
   */
  async provideCustomerInfo(input: {
    account: string;
    transactionId: string;
    customer: CustomerInfo;
    breBKey: string;
  }): Promise<void> {
    const anchor = await discoverAnchor(this.cfg);
    if (!anchor.kycServer) {
      throw new ProviderUnavailableError(
        this.id,
        "El stellar.toml de VANK no declara KYC_SERVER (SEP-12).",
      );
    }
    const keyCheck = validateBreBKey(input.breBKey);
    if (!keyCheck.ok) throw new Error(keyCheck.error);
    const c = input.customer;
    const body = new URLSearchParams({
      account: input.account,
      transaction_id: input.transactionId,
      type: "sep6-withdrawal",
      first_name: c.firstName,
      last_name: c.lastName,
      email_address: c.email,
      id_type: c.idType,
      id_number: c.idNumber,
      bank_account_number: keyCheck.key,
    });
    const { getAuthToken } = await import("./jwt-store");
    const token = getAuthToken(input.account);
    const headers: Record<string, string> = {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    let res: Response;
    try {
      res = await fetch(`${anchor.kycServer}/customer`, {
        method: "PUT",
        headers,
        body,
        signal: AbortSignal.timeout(10_000),
        cache: "no-store",
      });
    } catch (err) {
      throw new ProviderUnavailableError(
        this.id,
        `No se pudo enviar SEP-12: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    if (!res.ok) {
      throw new ProviderUnavailableError(
        this.id,
        `SEP-12 /customer respondió ${res.status}: ${(await res.text()).slice(0, 200)}`,
      );
    }
  }
}
