"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAccount, useConnect, useDisconnect } from "wagmi";
import type { PublicConfig } from "@/lib/config";
import { VANK } from "@/lib/chains";
import { formatUnits } from "@/lib/money";
import {
  isQuoteExpired,
  compareQuotes,
  type ComposedQuote,
} from "@/lib/quote";
import {
  type DemoScenario,
  type Order,
} from "@/lib/orders/machine";
import { setMockCancelNextSignature, MockStellarWallet, DEMO_CELO_ADDRESS } from "@/lib/providers/stellar/mock-stellar-wallet";
import { createClientStellarWallet } from "@/lib/providers/client";
import {
  WalletSignatureCancelledError,
  type StellarWallet,
} from "@/lib/providers/types";
import { validateBreBKey } from "@/lib/validation";
import { SimBanner } from "./SimBanner";
import { QuoteCard } from "./QuoteCard";
import { FlowTracker } from "./FlowTracker";
import { StellarCard } from "./StellarCard";
import { BreBCard } from "./BreBCard";
import { ReceiptCard } from "./ReceiptCard";
import { DemoPanel } from "./DemoPanel";
import { DiagnosticsPanel, type DiagnosticsData } from "./DiagnosticsPanel";

const STORAGE_KEY = "cso_order_v1";
const PASS = {
  testnet: "Test SDF Network ; September 2015",
  public: "Public Global Stellar Network ; September 2015",
} as const;

interface LegReport {
  ok: boolean;
  providerId: string;
  simulated: boolean | null;
  error?: string;
  hint?: string;
}

interface ApiError {
  error?: string;
  hint?: string;
  code?: string;
  legs?: Record<string, LegReport>;
}

async function api<T>(
  url: string,
  init?: RequestInit,
): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data: data as T };
}

function errorText(data: ApiError, fallback: string): string {
  if (!data || !data.error) return fallback;
  return data.hint ? `${data.error} ${data.hint}` : data.error;
}

export function FlowApp() {
  const { address: evmAddress, isConnected: evmConnected } = useAccount();
  const { connect: connectEvm, connectors } = useConnect();
  const { disconnect: disconnectEvm } = useDisconnect();

  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(true);

  const [stellarKey, setStellarKey] = useState<string | null>(null);
  const [walletKind, setWalletKind] = useState<"mock" | "varial" | "walletconnect">("mock");
  const walletRef = useRef<StellarWallet | null>(null);

  const [amount, setAmount] = useState("");
  const [brebKey, setBrebKey] = useState("");
  const [quote, setQuote] = useState<ComposedQuote | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [legs, setLegs] = useState<Record<string, LegReport> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    quote: ComposedQuote;
    reasons: string[];
  } | null>(null);
  const [scenario, setScenario] = useState<DemoScenario>("none");
  const [cancelArmed, setCancelArmed] = useState(false);
  const [now, setNow] = useState(0);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsData | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagError, setDiagError] = useState<string | null>(null);

  const activeQuote = order ? order.quote : quote;

  // Configuración pública del servidor.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await api<PublicConfig & ApiError>("/api/config");
        if (cancelled) return;
        if (!r.ok) {
          setConfigError(errorText(r.data, "No se pudo cargar la configuración."));
          return;
        }
        setConfig(r.data);
      } catch (e) {
        if (!cancelled) {
          setConfigError(e instanceof Error ? e.message : "No se pudo cargar la configuración.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Reloj para la cuenta atrás de vigencia.
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const t0 = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(t0);
      clearInterval(timer);
    };
  }, []);

  // Reanudar orden guardada en localStorage (reconciliando con el servidor).
  useEffect(() => {
    if (!config) return;
    let cancelled = false;
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch {
      raw = null;
    }
    if (!raw) {
      const t = setTimeout(() => {
        if (!cancelled) setRestoring(false);
      }, 0);
      return () => {
        cancelled = true;
        clearTimeout(t);
      };
    }
    let parsed: { orderId?: string; snapshot?: Order } | null = null;
    try {
      parsed = JSON.parse(raw) as { orderId?: string; snapshot?: Order };
    } catch {
      parsed = null;
    }
    if (!parsed?.orderId || !parsed.snapshot || parsed.snapshot.mode !== config.mode) {
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch {
        /* ignora */
      }
      const t = setTimeout(() => {
        if (!cancelled) setRestoring(false);
      }, 0);
      return () => {
        cancelled = true;
        clearTimeout(t);
      };
    }
    const saved = parsed;
    (async () => {
      let restored: Order | null = null;
      try {
        const r = await api<{ order?: Order } & ApiError>(`/api/orders/${saved.orderId}`);
        if (r.ok && r.data.order) {
          restored = r.data.order;
        } else if (r.status === 404) {
          const put = await api<{ order?: Order } & ApiError>(`/api/orders/${saved.orderId}`, {
            method: "PUT",
            body: JSON.stringify({ snapshot: saved.snapshot }),
          });
          if (put.ok && put.data.order) restored = put.data.order;
        }
      } catch {
        restored = null;
      }
      if (cancelled) return;
      if (restored) {
        setOrder(restored);
        setQuote(restored.quote);
        setAmount(formatUnits(BigInt(restored.amountInCopm), 18));
        setStellarKey(restored.stellarAddress);
        if (restored.scenario) setScenario(restored.scenario);
        if (config.mode === "demo" && restored.stellarAddress) {
          const w = new MockStellarWallet(restored.stellarAddress);
          try {
            await w.connect();
            walletRef.current = w;
            setWalletKind("mock");
          } catch {
            /* no bloquea la reanudación */
          }
        }
        setNotice("Orden reanudada. Puedes continuar donde quedó.");
      } else {
        try {
          window.localStorage.removeItem(STORAGE_KEY);
        } catch {
          /* ignora */
        }
      }
      if (!cancelled) setRestoring(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [config]);

  // Persistir snapshot de la orden para reanudar tras recargar.
  useEffect(() => {
    if (!order) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ orderId: order.id, snapshot: order }),
      );
    } catch {
      /* almacenamiento no disponible */
    }
  }, [order]);

  const ensureMockWallet = useCallback(async (address: string): Promise<StellarWallet> => {
    if (walletRef.current) return walletRef.current;
    const w = new MockStellarWallet(address);
    await w.connect();
    walletRef.current = w;
    setWalletKind("mock");
    return w;
  }, []);

  const connectDemo = useCallback(async () => {
    setError(null);
    try {
      const w = new MockStellarWallet();
      const conn = await w.connect();
      walletRef.current = w;
      setStellarKey(conn.publicKey);
      setWalletKind("mock");
      setNotice("Billeteras simuladas conectadas (sin fondos reales).");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo conectar la billetera simulada.");
    }
  }, []);

  const connectStellarKit = useCallback(
    async (kind: "varial" | "walletconnect") => {
      if (!config) return;
      setError(null);
      if (kind === "walletconnect" && !config.walletConnectProjectId) {
        setError(
          "WalletConnect móvil no está configurado: falta NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID. Varial sigue disponible.",
        );
        return;
      }
      try {
        const w = createClientStellarWallet(kind, {
          mode: config.mode,
          network: config.stellarNetwork,
          networkPassphrase: PASS[config.stellarNetwork],
          walletConnectProjectId: config.walletConnectProjectId ?? undefined,
        });
        const conn = await w.connect();
        walletRef.current = w;
        setStellarKey(conn.publicKey);
        setWalletKind(kind);
      } catch (e) {
        if (e instanceof WalletSignatureCancelledError) {
          setError("Conexión cancelada en la billetera Stellar.");
        } else {
          setError(e instanceof Error ? e.message : "No se pudo conectar la billetera Stellar.");
        }
      }
    },
    [config],
  );

  const acceptQuote = useCallback(
    async (q: ComposedQuote): Promise<boolean> => {
      if (order && order.state === "quoted") {
        const r = await api<{ order?: Order } & ApiError>(`/api/orders/${order.id}/action`, {
          method: "POST",
          body: JSON.stringify({ action: "update-quote", quote: q }),
        });
        if (!r.ok || !r.data.order) {
          setError(errorText(r.data, "No se pudo actualizar la cotización."));
          return false;
        }
        setOrder(r.data.order);
        setQuote(r.data.order.quote);
        setAmount(formatUnits(BigInt(r.data.order.amountInCopm), 18));
      } else {
        setQuote(q);
        if (!order) setAmount(formatUnits(BigInt(q.amountInCopm), 18));
      }
      setLegs(null);
      setError(null);
      setNotice("Cotización lista.");
      return true;
    },
    [order],
  );

  const handleQuoteRequest = useCallback(async () => {
    setError(null);
    setNotice(null);
    setLegs(null);
    if (!config) return;
    if (!stellarKey) {
      setError("Conecta primero tu billetera Stellar para cotizar.");
      return;
    }
    const trimmed = amount.trim();
    if (!trimmed) {
      setError("Ingresa el monto en COPm.");
      return;
    }
    const keyCheck = validateBreBKey(brebKey);
    if (!keyCheck.ok) {
      setError(keyCheck.error);
      return;
    }
    setBusy("quote");
    try {
      const r = await api<{ quote?: ComposedQuote } & ApiError>("/api/quote", {
        method: "POST",
        body: JSON.stringify({
          amountCopm: trimmed,
          stellarAddress: stellarKey,
          breBKey: brebKey,
        }),
      });
      if (!r.ok || !r.data.quote) {
        if (r.data.legs) setLegs(r.data.legs);
        setError(errorText(r.data, "No se pudo obtener la cotización."));
        return;
      }
      const nextQuote = r.data.quote;
      const prev = activeQuote;
      if (prev) {
        const cmp = compareQuotes(prev, nextQuote);
        if (cmp.worsened) {
          setPendingConfirm({ quote: nextQuote, reasons: cmp.reasons });
          return;
        }
      }
      await acceptQuote(nextQuote);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error de red al cotizar.");
    } finally {
      setBusy(null);
    }
  }, [acceptQuote, activeQuote, amount, brebKey, config, stellarKey]);

  const handleConfirmSwap = useCallback(async () => {
    setError(null);
    setNotice(null);
    const q = activeQuote;
    if (!q || !config || !stellarKey) return;
    if (isQuoteExpired(q, Date.now())) {
      setError("La cotización venció. Re-cotiza antes de confirmar.");
      return;
    }
    if (config.mode === "integration" && !evmConnected) {
      setError("Conecta tu billetera Celo (EVM) antes de confirmar.");
      return;
    }
    setBusy("confirm");
    try {
      // Firma simulada en demo: permite probar la cancelación de firma.
      if (config.mode === "demo") {
        const w = await ensureMockWallet(stellarKey);
        try {
          await w.signTransaction(
            `SIM-SWAP-TX-${order?.id ?? "nueva"}`,
            PASS[config.stellarNetwork],
          );
        } catch (e) {
          if (e instanceof WalletSignatureCancelledError) {
            setCancelArmed(false);
            setError("Firma cancelada en la billetera (simulado). No se confirmó el swap.");
            return;
          }
          throw e;
        }
      }
      let current = order;
      if (!current) {
        const id =
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        const created = await api<{ order?: Order } & ApiError>("/api/orders", {
          method: "POST",
          body: JSON.stringify({
            id,
            quoteId: q.quoteId,
            quote: q,
            celoAddress: config.mode === "demo" ? DEMO_CELO_ADDRESS : evmAddress ?? null,
            stellarAddress: stellarKey,
            scenario: config.mode === "demo" ? scenario : undefined,
          }),
        });
        if (!created.ok || !created.data.order) {
          if (created.data.code === "QUOTE_EXPIRED") {
            setQuote({ ...q, expiresAt: Date.now() - 1 });
            if (order) setOrder({ ...order, quote: { ...order.quote, expiresAt: Date.now() - 1 } });
          }
          setError(errorText(created.data, "No se pudo crear la orden."));
          return;
        }
        current = created.data.order;
        setOrder(current);
      }
      const r = await api<{ order?: Order } & ApiError>(`/api/orders/${current.id}/action`, {
        method: "POST",
        body: JSON.stringify({ action: "confirm-swap" }),
      });
      if (!r.ok || !r.data.order) {
        if (r.data.code === "QUOTE_EXPIRED") {
          setQuote({ ...q, expiresAt: Date.now() - 1 });
          setOrder({ ...current, quote: { ...current.quote, expiresAt: Date.now() - 1 } });
        }
        setError(errorText(r.data, "No se pudo confirmar el swap."));
        return;
      }
      setOrder(r.data.order);
      setQuote(r.data.order.quote);
      setNotice("Swap confirmado. Siguiente paso: el puente hacia Stellar.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al confirmar el swap.");
    } finally {
      setBusy(null);
    }
  }, [activeQuote, config, ensureMockWallet, evmAddress, evmConnected, order, scenario, stellarKey]);

  const callAction = useCallback(
    async (
      action: string,
      extra: Record<string, unknown> = {},
      busyKey?: string,
    ): Promise<{ ok: boolean; data?: Record<string, unknown> }> => {
      if (!order) return { ok: false };
      setError(null);
      if (busyKey) setBusy(busyKey);
      try {
        const r = await api<Record<string, unknown> & ApiError>(
          `/api/orders/${order.id}/action`,
          { method: "POST", body: JSON.stringify({ action, ...extra }) },
        );
        if (!r.ok) {
          setError(errorText(r.data, "No se pudo completar la acción."));
          return { ok: false };
        }
        if (r.data.order) {
          const updated = r.data.order as Order;
          setOrder(updated);
          setQuote(updated.quote);
        }
        return { ok: true, data: r.data };
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error de red.");
        return { ok: false };
      } finally {
        if (busyKey) setBusy(null);
      }
    },
    [order],
  );

  const handleBridgeComplete = useCallback(async () => {
    setNotice(null);
    const res = await callAction("bridge-complete", {}, "bridge");
    if (res.ok) {
      setNotice("Puente reportado completado por el proveedor (simulado). Falta verificar el USDC en Stellar.");
    }
  }, [callAction]);

  const handleStellarVerify = useCallback(async () => {
    setNotice(null);
    const res = await callAction("stellar-verify", {}, "verify");
    if (res.ok && res.data?.order) {
      const o = res.data.order as Order;
      if (o.state === "stellar_received") {
        setNotice("USDC verificado en Stellar (emisor, destino y monto correctos).");
      } else if (o.state === "refund_pending") {
        setNotice("El proveedor informó rechazo: devolución pendiente.");
      } else if (o.error) {
        setError(o.error);
      }
    }
  }, [callAction]);

  const handleAuthorizeWithdrawal = useCallback(async () => {
    setError(null);
    setNotice(null);
    if (!order || !config) return;
    const keyCheck = validateBreBKey(brebKey);
    if (!keyCheck.ok) {
      setError("Ingresa una llave Bre-B válida para crear el retiro.");
      return;
    }
    setBusy("authorize");
    try {
      if (!order.stepsDone["sep10"]) {
        const ch = await api<{ challenge?: { transaction: string; networkPassphrase: string } } & ApiError>(
          `/api/orders/${order.id}/action`,
          { method: "POST", body: JSON.stringify({ action: "sep10-challenge" }) },
        );
        if (!ch.ok || !ch.data.challenge) {
          setError(errorText(ch.data, "No se pudo obtener el challenge SEP-10."));
          return;
        }
        let w: StellarWallet | null = walletRef.current;
        if (!w) {
          if (config.mode === "demo" && stellarKey) {
            w = await ensureMockWallet(stellarKey);
          } else {
            setError("Vuelve a conectar tu billetera Stellar para firmar el retiro.");
            return;
          }
        }
        let signed: string;
        try {
          signed = await w.signAuthEntry(ch.data.challenge.transaction, ch.data.challenge.networkPassphrase);
        } catch (e) {
          if (e instanceof WalletSignatureCancelledError) {
            setCancelArmed(false);
            setError("Firma cancelada en la billetera. No se creó el retiro.");
            return;
          }
          throw e;
        }
        const sub = await api<{ order?: Order } & ApiError>(`/api/orders/${order.id}/action`, {
          method: "POST",
          body: JSON.stringify({ action: "sep10-submit", signedTransaction: signed }),
        });
        if (!sub.ok || !sub.data.order) {
          setError(errorText(sub.data, "No se pudo completar la autenticación SEP-10."));
          return;
        }
        setOrder(sub.data.order);
        setQuote(sub.data.order.quote);
      }
      const created = await api<{ order?: Order } & ApiError>(`/api/orders/${order.id}/action`, {
        method: "POST",
        body: JSON.stringify({ action: "create-withdrawal", breBKey: keyCheck.key }),
      });
      if (!created.ok || !created.data.order) {
        setError(errorText(created.data, "No se pudo crear el retiro."));
        return;
      }
      setOrder(created.data.order);
      setQuote(created.data.order.quote);
      setBrebKey(""); // la llave completa no queda en el estado del cliente
      setNotice("Retiro creado. El pago por Bre-B está pendiente de confirmación del proveedor.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al autorizar el retiro.");
    } finally {
      setBusy(null);
    }
  }, [brebKey, config, ensureMockWallet, order, stellarKey]);

  const handleCheckProviderStatus = useCallback(async () => {
    setNotice(null);
    const res = await callAction("provider-status", {}, "status");
    if (res.ok && res.data?.order) {
      const o = res.data.order as Order;
      if (o.state === "paid") setNotice("Pago Bre-B confirmado por el proveedor.");
      else if (o.state === "refund_pending") setNotice("El proveedor informó un pago rechazado; devolución pendiente.");
    }
  }, [callAction]);

  const handleScenarioChange = useCallback(
    async (next: DemoScenario) => {
      setScenario(next);
      if (order && order.state === "quoted") {
        await callAction("demo-scenario", { scenario: next });
      }
    },
    [callAction, order],
  );

  const handleForceExpire = useCallback(async () => {
    setError(null);
    setNotice(null);
    if (order && order.state === "quoted") {
      const res = await callAction("demo-expire-quote", {});
      if (res.ok && res.data?.order) setQuote((res.data.order as Order).quote);
    } else if (quote) {
      setQuote({ ...quote, expiresAt: Date.now() - 1 });
    }
  }, [callAction, order, quote]);

  const handleArmCancel = useCallback(() => {
    setCancelArmed((prev) => {
      const next = !prev;
      setMockCancelNextSignature(next);
      return next;
    });
  }, []);

  const handleNewOperation = useCallback(() => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignora */
    }
    setOrder(null);
    setQuote(null);
    setAmount("");
    setBrebKey("");
    setLegs(null);
    setError(null);
    setNotice(null);
    setPendingConfirm(null);
    setScenario("none");
    setCancelArmed(false);
    setMockCancelNextSignature(false);
    setDiagnostics(null);
    setDiagError(null);
  }, []);

  const loadDiagnostics = useCallback(async () => {
    setDiagLoading(true);
    setDiagError(null);
    try {
      const r = await api<DiagnosticsData & ApiError>("/api/diagnostics");
      if (!r.ok) {
        setDiagError(errorText(r.data, "No se pudo consultar el diagnóstico."));
        return;
      }
      setDiagnostics(r.data);
    } catch (e) {
      setDiagError(e instanceof Error ? e.message : "Error de red.");
    } finally {
      setDiagLoading(false);
    }
  }, []);

  const expired = activeQuote ? isQuoteExpired(activeQuote, now) : false;

  const demo = config?.mode === "demo";
  const canConfirm = Boolean(
    activeQuote &&
      stellarKey &&
      !expired &&
      busy === null &&
      (demo || evmConnected),
  );
  const showQuoteCard = Boolean(activeQuote && (!order || order.state === "quoted"));
  const scenarioLocked = Boolean(order && order.state !== "quoted");
  const plan = config?.mode === "integration" ? config : null;
  const step = order ? `5.${order.state}` : activeQuote ? "3" : stellarKey ? "2" : "1";

  return (
    <main className="mx-auto min-h-screen w-full max-w-md px-4 pb-16 pt-4">
      <header className="mb-2">
        <p className="text-[11px] font-semibold uppercase tracking-widest text-emerald-700">
          Stellar × Celo · MVP
        </p>
        <h1 className="mt-0.5 text-xl font-extrabold leading-tight text-slate-900">
          De COPm en Celo a pesos por Bre-B
        </h1>
        <p className="mt-1 text-xs text-slate-500">
          COPm → USDT (Uniswap v4) → USDC nativo en Stellar (Layerswap) → COP por Bre-B (VANK).
        </p>
      </header>

      {config && (
        <SimBanner
          mode={config.mode}
          executionEnabled={config.executionEnabled}
          warnings={config.warnings}
        />
      )}

      {configError && (
        <div
          data-testid="config-error"
          role="alert"
          className="mb-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
        >
          {configError}
        </div>
      )}
      {!config && !configError && (
        <p className="py-6 text-center text-sm text-slate-500">Cargando configuración…</p>
      )}

      {config && (
        <div className="space-y-4">
          {restoring && (
            <p data-testid="restoring" className="text-center text-xs text-slate-400">
              Buscando una operación en curso…
            </p>
          )}
          {error && (
            <div
              data-testid="flow-error"
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
            >
              {error}
            </div>
          )}
          {notice && (
            <div
              data-testid="flow-notice"
              role="status"
              className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"
            >
              {notice}
            </div>
          )}
          {legs && (
            <div
              data-testid="leg-errors"
              className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950"
            >
              <p className="mb-1 font-bold">Detalle por pierna (no se reemplazó por simulación)</p>
              <ul className="space-y-1">
                {(Object.keys(legs) as Array<keyof typeof legs>).map((k) => {
                  const l = legs[k];
                  return (
                    <li key={k}>
                      <span className="font-semibold uppercase">{k}</span> · {l.providerId}:{" "}
                      {l.ok ? "OK" : l.error ?? "sin detalle"}
                      {l.hint ? ` — ${l.hint}` : ""}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* 1. Billeteras */}
          <section
            data-testid="wallet-panel"
            className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-base font-bold">1. Conecta tus billeteras</h2>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                {demo ? "Demo simulada" : "Integración"}
              </span>
            </div>

            {demo ? (
              <>
                <p className="text-xs text-slate-500">
                  Se usarán cuentas simuladas de Celo y Stellar (sin fondos reales y sin firma real).
                </p>
                {!stellarKey ? (
                  <button
                    type="button"
                    data-testid="btn-connect-demo"
                    onClick={connectDemo}
                    disabled={busy !== null}
                    className="mt-3 w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
                  >
                    Conectar billeteras (simuladas)
                  </button>
                ) : (
                  <div data-testid="wallets-connected" className="mt-3 space-y-2 text-xs">
                    <div className="rounded-xl bg-slate-50 p-2.5">
                      <p className="font-semibold text-slate-500">Celo (simulada)</p>
                      <p className="break-all font-mono text-slate-800">{DEMO_CELO_ADDRESS}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-2.5">
                      <p className="font-semibold text-slate-500">Stellar (simulada)</p>
                      <p className="break-all font-mono text-slate-800">{stellarKey}</p>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="rounded-xl bg-slate-50 p-2.5 text-xs">
                  <p className="font-semibold text-slate-500">Celo (EVM · chain 42220)</p>
                  {evmConnected && evmAddress ? (
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <p className="break-all font-mono text-slate-800">{evmAddress}</p>
                      <button
                        type="button"
                        onClick={() => disconnectEvm()}
                        className="flex-none text-[11px] font-semibold text-slate-500 underline"
                      >
                        Desconectar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-testid="btn-connect-evm"
                      onClick={() => connectEvm({ connector: connectors[0] })}
                      className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
                    >
                      Conectar billetera EVM (injected)
                    </button>
                  )}
                </div>

                <div className="mt-2 rounded-xl bg-slate-50 p-2.5 text-xs">
                  <p className="font-semibold text-slate-500">Stellar ({config.stellarNetwork})</p>
                  {stellarKey ? (
                    <p className="mt-1 break-all font-mono text-slate-800">
                      {stellarKey}{" "}
                      <span className="text-[10px] text-slate-400">({walletKind})</span>
                    </p>
                  ) : (
                    <div className="mt-2 flex flex-col gap-2">
                      <button
                        type="button"
                        data-testid="btn-connect-varial"
                        onClick={() => connectStellarKit("varial")}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
                      >
                        Conectar Varial (extensión)
                      </button>
                      <button
                        type="button"
                        data-testid="btn-connect-walletconnect"
                        onClick={() => connectStellarKit("walletconnect")}
                        disabled={!config.walletConnectProjectId}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
                      >
                        {config.walletConnectProjectId
                          ? "Conectar WalletConnect (móvil)"
                          : "WalletConnect móvil (sin project ID)"}
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </section>

          {/* 2. Monto y Bre-B */}
          {(!order || order.state === "quoted") && (
            <section
              data-testid="amount-form"
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <h2 className="text-base font-bold">2. Monto y llave Bre-B</h2>
              <label htmlFor="amount" className="mt-3 block text-sm font-medium text-slate-700">
                Entregas (COPm)
              </label>
              <input
                id="amount"
                data-testid="input-amount"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  if (!order) {
                    setQuote(null);
                    setLegs(null);
                    setError(null);
                  }
                }}
                disabled={Boolean(order)}
                inputMode="decimal"
                autoComplete="off"
                placeholder="100000"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-base tabular-nums outline-none focus:border-emerald-600 disabled:bg-slate-100"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Sin puntos ni comas. Ej.: 100000 = 100.000 COPm.
                {order ? " Para cambiar el monto, re-cotiza." : ""}
              </p>

              <label htmlFor="breb" className="mt-3 block text-sm font-medium text-slate-700">
                Llave Bre-B para recibir los pesos
              </label>
              <input
                id="breb"
                data-testid="input-breb"
                value={brebKey}
                onChange={(e) => setBrebKey(e.target.value)}
                autoComplete="off"
                placeholder="@tuLlave"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-base outline-none focus:border-emerald-600"
              />
              {demo && (
                <button
                  type="button"
                  data-testid="btn-fill-breb"
                  onClick={() => setBrebKey(VANK.testBreBKey)}
                  className="mt-1 text-xs font-semibold text-emerald-700 underline"
                >
                  Usar llave de prueba {VANK.testBreBKey} (sandbox, simulada)
                </button>
              )}
              <p className="mt-1 text-[11px] text-slate-400">
                Se muestra enmascarada al crear la orden; no se guarda completa.
              </p>

              <button
                type="button"
                data-testid="btn-quote"
                onClick={handleQuoteRequest}
                disabled={busy !== null || !stellarKey || Boolean(order)}
                className="mt-4 w-full rounded-xl bg-emerald-700 px-4 py-3 text-base font-bold text-white disabled:opacity-50"
              >
                {busy === "quote" ? "Cotizando…" : "Cotizar"}
              </button>
              {!stellarKey && (
                <p className="mt-2 text-center text-[11px] text-slate-400">
                  Conecta tus billeteras para cotizar.
                </p>
              )}
            </section>
          )}

          {/* 3. Cotización */}
          {showQuoteCard && activeQuote && (
            <QuoteCard
              quote={activeQuote}
              now={now || activeQuote.createdAt}
              expired={expired}
              busy={busy}
              canConfirm={canConfirm}
              onRequote={handleQuoteRequest}
              onConfirm={handleConfirmSwap}
            />
          )}

          {/* 4. Seguimiento */}
          {order && <FlowTracker order={order} />}

          {/* Acción del puente (demo) */}
          {order && order.state === "swap_confirmed" && (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <h2 className="text-base font-bold">Puente hacia Stellar</h2>
              {demo ? (
                <>
                  <p className="mt-1 text-xs text-slate-500">
                    El swap quedó confirmado (simulado). Continúa simulando que Layerswap reporta el
                    puente completado; luego se verificará el USDC en Stellar.
                  </p>
                  <button
                    type="button"
                    data-testid="btn-bridge-complete"
                    onClick={handleBridgeComplete}
                    disabled={busy !== null}
                    className="mt-3 w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
                  >
                    {busy === "bridge" ? "Procesando…" : "Continuar: puente completado (simulado)"}
                  </button>
                </>
              ) : (
                <p className="mt-1 text-xs text-slate-500">
                  En integración el puente Layerswap real solo se ejecuta con aprobación y
                  ALLOW_MAINNET_EXECUTION=true; las cotizaciones son de solo lectura.
                </p>
              )}
            </section>
          )}

          {/* 5. Verificación Stellar */}
          {order && order.state !== "quoted" && order.state !== "swap_confirmed" && (
            <StellarCard order={order} busy={busy} onVerify={handleStellarVerify} />
          )}

          {/* 6. Retiro Bre-B */}
          {order && (
            <BreBCard
              order={order}
              brebKey={brebKey}
              setBrebKey={setBrebKey}
              onAuthorize={handleAuthorizeWithdrawal}
              onCheckStatus={handleCheckProviderStatus}
              busy={busy}
              isDemo={demo}
            />
          )}

          {/* 7. Comprobante / cierre */}
          {order && <ReceiptCard order={order} onNew={handleNewOperation} />}

          {/* Panel de simulación (solo demo) */}
          {demo && (
            <DemoPanel
              scenario={scenario}
              scenarioLocked={scenarioLocked}
              onScenarioChange={handleScenarioChange}
              onForceExpire={handleForceExpire}
              expireDisabled={!activeQuote || scenarioLocked || busy !== null}
              onArmCancel={handleArmCancel}
              cancelArmed={cancelArmed}
              onReset={handleNewOperation}
            />
          )}

          {/* Diagnóstico real (solo integración) */}
          {plan && (
            <DiagnosticsPanel
              data={diagnostics}
              loading={diagLoading}
              error={diagError}
              onRefresh={loadDiagnostics}
            />
          )}

          <footer className="pt-2 text-center text-[11px] text-slate-400">
            Flujo no atómico · cotización estimada, no garantizada · paso actual: {step}
          </footer>
        </div>
      )}

      {/* Modal de confirmación cuando la cotización empeora */}
      {pendingConfirm && (
        <div
          data-testid="worse-modal"
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-4 sm:items-center"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-4 shadow-xl">
            <h2 className="text-base font-bold text-slate-900">Las condiciones empeoraron</h2>
            <p className="mt-1 text-xs text-slate-500">
              La nueva cotización es peor que la anterior. Si aceptas, se usará la nueva; también
              puedes descartarla y mantener la anterior.
            </p>
            <ul data-testid="worse-reasons" className="mt-2 list-disc space-y-1 pl-5 text-sm text-rose-800">
              {pendingConfirm.reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                data-testid="btn-accept-worse"
                onClick={async () => {
                  const q = pendingConfirm.quote;
                  setPendingConfirm(null);
                  setBusy("quote");
                  try {
                    await acceptQuote(q);
                  } finally {
                    setBusy(null);
                  }
                }}
                className="w-full rounded-xl bg-amber-600 px-4 py-3 text-sm font-bold text-white"
              >
                Aceptar nuevas condiciones
              </button>
              <button
                type="button"
                data-testid="btn-discard-worse"
                onClick={() => {
                  setPendingConfirm(null);
                  setNotice("Se descartó la nueva cotización; se mantiene la anterior.");
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700"
              >
                Descartar y mantener la anterior
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
