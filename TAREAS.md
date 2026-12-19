# TAREAS — estado y próximos pasos

> Actualizado: 2026-12-19 (checkpoint WIP). Este archivo describe qué está hecho,
> qué falta y los bloqueos externos. Al terminar, se reemplaza por el README final.

## Nota de seguimiento

Las casillas de este documento son el plan original, no el resultado de una ejecución reciente. Los adaptadores, las rutas y el flujo de la demo ya existen; consulte la matriz del [README](README.md#qué-está-disponible) para distinguir implementación de verificación con proveedores.

## 1. Estado actual (hecho)

### Investigación verificada (2026-12-19)

| Dato | Valor | Fuente / verificación |
| --- | --- | --- |
| COPm (Mento, ex cCOP) en Celo | `0x8a567e2ae79ca692bd748ab832081c45de4041ea`, 18 dec | docs.mento.org "Addresses" (StableTokenCOP) + lectura on-chain: `symbol()="COPm"`, `decimals()=18` |
| USDT en Celo | `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e`, 6 dec | docs.celo.org "Fee currency contracts" |
| Uniswap v4 Celo | PoolManager `0x288dc841A52FCA2707c6947B3A777c5E56cd87BC`, V4Quoter `0x28566da1093609182dff2cb2a91cfd72e61d66cd`, UniversalRouter `0xcb695bc5d3aa22cad1e6df07801b061a05a0233a`, Permit2 `0x000000000022D473030F116dDEE9F6B43aC78BA3` | developers.uniswap.org v4 Deployments + docs.celo.org |
| Pool v4 COPm/USDT en Celo | fee `100` (0.01%), tickSpacing `1`, hooks `0x0`; 1000 COPm → 0.2975 USDT | `node scripts/verify-celo-pool.mjs` (V4Quoter, solo lectura) |
| USDC Circle en Stellar mainnet | emisor `GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN`, 7 dec | stellar.toml de VANK + Circle |
| VANK producción | `https://anchor.thisisvank.com` (endpoints en su stellar.toml: `/auth`, `/sep6`, `/sep24`, `/sep12`, `/sep38`) | stellar.toml descargado 2026-12-19; SIGNING_KEY `GAAR4YCPM4MURBTMPFK3ITM2DTIFO6NNOSK6NJRL5SJFYPPA6CUZIQB4` |
| VANK sandbox | `https://dev-stable-anchor.thisisvank.com` — **NO RESPONDE** (DNS resuelve 54.21.33.77, timeout de conexión) | probado con curl 2026-12-19 |
| Datos de prueba sandbox VANK | Bre-B `@alphamunKey01`, identidad `Tester Sandbox` CC `1000000001`, mínimo 1 USDC, 1.11 USDC → devolución | vank.co/en/anchor-stellar |
| Layerswap v2 | `https://api.layerswap.io/api/v2`, `GET /quote` + header `X-LS-APIKEY`; sin clave → sin cotización real | docs.layerswap.io/api-reference/swaps/get-quote |
| Stellar Wallets Kit | paquete actual `@creit.tech/stellar-wallets-kit@2.8.0` (Varial + WalletConnect + otros); `@stellar/wallets` ya no existe | npm |
| SDK SEP/anchor | `@stellar/typescript-wallet-sdk@6.0.0` (el de la guía VANK; requiere `@stellar/stellar-sdk@17.4.0` exacto) | npm + guía VANK |

### Andamio

- Next.js 16.5.3 (App Router, Turbopack, Tailwind 4, `cacheComponents: true`), React 19.3.1, TypeScript estricto (`target: ES2022` para BigInt).
- Dependencias instaladas con lockfile: `@creit.tech/stellar-wallets-kit@2.8.0`, `@stellar/stellar-sdk@17.4.0`, `@stellar/typescript-wallet-sdk@6.0.0`, `@tanstack/react-query@5.108.9`, `viem@2.58.14`, `wagmi@3.7.12`, `vitest@5.1.2`, `@playwright/test@1.66.1`.
- Scripts npm: `dev`, `build`, `start`, `lint`, `typecheck`, `test`, `test:watch`, `test:e2e`.
- `README.md` original (stub de 2 líneas) preservado en `docs/README.original.md`.
- Nota AGENTS.md/Next 16: con `cacheComponents` los segmentos `dynamic`/`revalidate`/`fetchCache` ya no existen en páginas; los Route Handlers que leen estado de runtime son dinámicos (si el build se queja, usar `await connection()` de `next/server`).

### Código escrito (base)

- `lib/chains.ts` — constantes verificadas (arriba), VANK production/sandbox, Layerswap defaults.
- `lib/config.ts` — config de servidor por env, guarda de ejecución mainnet (bloqueada por defecto: `ALLOW_MAINNET_EXECUTION=true` es obligatorio), detección de configuración mixta mainnet/testnet (lanza `ConfigError`), `toPublicConfig()` sin secretos.
- `lib/money.ts` — aritmética exacta con `bigint` en unidades mínimas, redondeo floor/ceil explícito, bps, tasas racionales, formato es-CO. Nada de `Number` para calcular.
- `lib/validation.ts` — EVM/Stellar address, llave Bre-B (validar + enmascarar `@alp***01`), `redactForLog`.
- `lib/providers/types.ts` — interfaces `SwapProvider`, `BridgeProvider`, `OffRampProvider` (+ `OffRampWithdrawalLifecycle`), `StellarWallet`, `ProviderUnavailableError`, `WalletSignatureCancelledError`.
- Mocks: `lib/providers/swap/mock-swap.ts`, `bridge/mock-bridge.ts`, `offramp/mock-offramp.ts` (todo `simulated: true`, tasas ficticias etiquetadas).
- Integración: `lib/providers/swap/uniswap-v4-swap.ts` (V4Quoter real + verificación on-chain de symbol/decimals), `lib/providers/bridge/layerswap-bridge.ts` (GET /quote real, parseo de literales decimales sin `Number`), `lib/providers/offramp/jwt-store.ts` (JWT solo en memoria del servidor, nunca al cliente).
- `scripts/verify-celo-pool.mjs` — sonda de solo lectura del pool v4 (reproducible).
- Clave demo Stellar (simulación, sin fondos): pública `GCGE2IAC24HEBUTFUFEQ6KMKSAD7FTBKT3UYXCKLPYYG4U32FFIWNTXC`.

## 2. Próximos pasos (en orden)

### A. Completar proveedores y lógica de negocio

- [ ] Añadir dependencia `smol-toml` (parser TOML para descubrir endpoints/emisor desde el `stellar.toml` de VANK en runtime).
- [ ] `lib/providers/offramp/vank-offramp.ts`:
  - [ ] `discover()`: fetch + parseo del `stellar.toml` (WEB_AUTH_ENDPOINT, TRANSFER_SERVER, KYC_SERVER, ANCHOR_QUOTE_SERVER, SIGNING_KEY, CURRENCIES[USDC].issuer). Fuente de verdad en runtime; nunca hardcodear endpoints del ambiente.
  - [ ] `probeReachable()`: fetch del toml con timeout (~6 s), caché 60 s → se expone en `/api/config` (`flags.vankSandboxReachable`).
  - [ ] `quote()`: `POST {ANCHOR_QUOTE_SERVER}/quote` (SEP-38) `sell_asset=stellar:USDC:<issuer>`, `buy_asset=iso4217:COP`, `sell_amount`, `sell_delivery_method=breb` (configurable), `country_code=CO`, `context=sep6`. Si 401/403 → `ProviderUnavailableError` explicando que requiere SEP-10. Parsear `buy_amount`/`price`/`fee.total`/`expires_at` como strings exactos.
  - [ ] Ciclo de retiro SEP-6/12 (según guía VANK): `GET {WEB_AUTH_ENDPOINT}?account=G...` → challenge; el cliente lo firma con la billetera Stellar (`signAuthEntry`); `POST {WEB_AUTH_ENDPOINT}` → JWT (guardar en `jwt-store` por orderId, nunca en el cliente ni en logs); `GET {TRANSFER_SERVER}/withdraw?asset_code=USDC&account=...&amount=...&type=breb` (o `withdraw-exchange` con `quote_id`) → `id`; poll `GET {TRANSFER_SERVER}/transaction?id=`; si `pending_customer_info_update` → `PUT {KYC_SERVER}/customer` con `bank_account_number=<llave Bre-B>`, `type=sep6-withdrawal`, identidad del usuario; hasta `pending_user_transfer_start` → devolver `withdraw_anchor_account`, `withdraw_memo` (memo_type `id`), `amount_out` (COP neto) y `message` (beneficiario resuelto, mostrar antes de firmar). Estados: `completed` → abonado; `error` → devolución automática (refund).
- [ ] `lib/stellar/service.ts` (servidor, `Horizon.Server`):
  - [ ] `loadAccount`, `hasUsdcTrustline(account, issuer)`.
  - [ ] `verifyUsdcReceipt`: buscar pagos recientes y exigir asset_code=USDC, asset_issuer=emisor esperado, to=destino, amount ≥ mínimo. **Nunca** marcar recibido solo porque el puente diga "completed".
  - [ ] `buildWithdrawalPaymentXdr`: Payment USDC + Memo (`id`/`text`/`hash`) a `withdraw_anchor_account`; devolver XDR sin firmar (la firma es en la billetera).
  - [ ] `submitSignedTransaction` con guarda mainnet (`assertExecutionAllowed`).
- [ ] `lib/providers/stellar/mock-stellar-wallet.ts` (cliente): billetera simulada con la clave pública demo; `signAuthEntry`/`signTransaction` devuelven marcadores `SIM-…` (nunca hashes con forma real); soporte para "cancelar firma".
- [ ] `lib/providers/stellar/walletskit-stellar-wallet.ts` (cliente, integración): import dinámico de `@creit.tech/stellar-wallets-kit`; `VarialModule` + `WalletConnectModule` (solo si `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` está definido); `signAuthEntry`/`signTransaction`/`disconnect`.
- [ ] `lib/providers/server.ts` (selector mock vs real según `ServerConfig`) y `lib/providers/client.ts` (selector de billetera Stellar).
- [ ] `lib/quote.ts`: compositor puro y testeable — encadena piernas (consistencia exacta `bridge.amountInUsdt == swap.amountOutUsdt`, etc.), calcula `netCopOut`, `minReceiveCop` (buffer de slippage 50 bps), vencimiento = mín(vencimientos), avisos ("no es atómico", "estimado, no garantizado"), `isQuoteExpired`, `quotesWorsened` (re-cotizar y pedir confirmación explícita si empeora).
- [ ] `lib/orders/machine.ts`: estados `quoted → swap_pending → swap_confirmed → bridge_pending → stellar_received → breb_pending → paid` + `failed`, `refund_pending`; etiquetas es; transiciones válidas y guardas:
  - `stellar_received` exige verificación en Stellar (red, emisor, destino, monto).
  - `paid` exige estado `completed` del proveedor (no basta el pago en Stellar).
  - idempotencia: claves de paso (`stepsDone`), nunca dos retiros para la misma orden; reintento devuelve el mismo resultado.
  - escenarios demo: `wrong-issuer`, `no-receipt`, `refund`, firma cancelada.
- [ ] `lib/orders/store.ts`: store en memoria (globalThis) por orderId; persiste solo llaves Bre-B enmascaradas; nunca JWT; permite rehidratar desde snapshot del cliente si el servidor se reinició (demo).

### B. API Route Handlers (App Router, runtime Node.js)

- [ ] `GET /api/config` — `PublicConfig` + probe VANK sandbox (sin secretos).
- [ ] `POST /api/quote` — valida monto (string decimal, 18 dec), arma las 3 piernas (mock en demo; reales en integración), compone y devuelve la cotización. En integración, si una pierna falla: 422 con errores por pierna (nunca fallback silencioso a mock).
- [ ] `POST /api/orders` — crea orden (idempotente por `orderId` uuid del cliente) con snapshot de cotización validado y direcciones; `GET` lista (demo).
- [ ] `GET /api/orders/[id]` — estado para reanudar tras recarga (recordar: en Next 16 `params` es Promise).
- [ ] `POST /api/orders/[id]/action` — acciones: `confirm-swap`, `signature-result` (signed/cancelled), `advance`, `stellar-verify`, `submit-breB`, `demo-scenario`, `cancel`. Todas pasan por las guardas de la máquina y la guarda de ejecución mainnet.
- [ ] `GET /api/diagnostics` — estado por pierna en integración (Celo RPC/Uniswap v4, Layerswap key, VANK sandbox, Stellar Horizon) para el panel de "consultas reales de solo lectura".

### C. UI web móvil en español (un solo flujo)

- [ ] `app/layout.tsx` (`lang="es"`, metadata), `app/providers.tsx` (TanStack Query + WagmiProvider; config wagmi con Celo 42220 + injected).
- [ ] `app/page.tsx` → componente cliente `<FlowApp/>`.
- [ ] Componentes:
  - [ ] `SimBanner` persistente en demo: **«Simulación: no se mueven fondos»**.
  - [ ] `WalletPanel`: demo = conectar billeteras simuladas (EVM Celo + Stellar); integración = wagmi injected (EVM) + botones Stellar (Varial / WalletConnect) con import dinámico.
  - [ ] `AmountForm`: monto COPm (input string; validar con `parseDecimal`).
  - [ ] `QuoteCard`: desglose por pierna, costos, **neto en pesos**, **mínimo a recibir**, **vencimiento** con cuenta atrás, aviso "estimado, no garantizado"; estados: cotización vencida (re-cotizar) y empeoramiento (diálogo de confirmación explícita).
  - [ ] `FlowTracker`: línea de estados con etiquetas es y marca de simulado; refs `SIM-…` en demo.
  - [ ] `StellarCard`: verificación de recepción (red/emisor/destino/monto) y autorización del retiro firmando con la misma billetera Stellar; muestra fallos con motivo.
  - [ ] `BreBCard`: ingreso de llave Bre-B (validación + máscara), hint de clave de prueba en demo, ticket del retiro (destino/memo/neto/beneficiario).
  - [ ] `ReceiptCard`: comprobante final; nunca hashes con apariencia real en demo.
  - [ ] `DemoPanel` (solo demo): forzar vencimiento, cancelar firma, escenarios (`wrong-issuer`, `no-receipt`, `refund`), reiniciar.
  - [ ] `DiagnosticsPanel` (solo integración): estado real por pierna y bloqueos.
- [ ] Reanudación: persistir orden en `localStorage` + reconciliar con `GET /api/orders/[id]` (si el server olvidó la orden, rehidratar desde el snapshot).

### D. Pruebas y verificación

- [ ] `vitest.config.ts` + tests:
  - [ ] `tests/money.test.ts`: parse/format, redondeos, bps, tasas, rechazos (decimales de más, negativos, texto).
  - [ ] `tests/validation.test.ts`: llave Bre-B, máscara, direcciones.
  - [ ] `tests/machine.test.ts`: transiciones válidas/ilegales; `stellar_received` sin verificación → rechazado; `paid` sin `completed` del proveedor → rechazado; idempotencia (doble submit no crea segundo retiro); firma cancelada → `failed`; escenario `refund`.
  - [ ] `tests/quote.test.ts`: composición, consistencia de piernas, vencimiento, empeoramiento exige reconfirmación.
  - [ ] `tests/config.test.ts`: mainnet bloqueado por defecto; config mixta lanza `ConfigError`; `toPublicConfig` no filtra secretos.
- [ ] `playwright.config.ts` + `e2e/flow.spec.ts` (viewport móvil, chromium):
  - [ ] Flujo demo completo hasta comprobante; banner de simulación visible siempre.
  - [ ] Caso "ticker correcto con emisor incorrecto" → no marca USDC recibido.
  - [ ] Cotización vencida → aviso + re-cotización.
  - [ ] Puente "completed" sin confirmación en Stellar → no marca recibido.
  - [ ] Recarga con retiro pendiente → la orden se reanuda.
  - [ ] Firma cancelada.
- [ ] Ejecutar y dejar en verde: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`. (Instalar chromium de Playwright: `npx playwright install chromium --with-deps`.)

### E. Documentación

- [ ] `.env.example` (sin secretos; todas las variables comentadas: `APP_MODE`, `ALLOW_MAINNET_EXECUTION=false`, `STELLAR_NETWORK`, `CELO_RPC_URL`, `HORIZON_URL`, `LAYERSWAP_API_KEY`, `LAYERSWAP_SOURCE_NETWORK=42220`, `LAYERSWAP_DEST_NETWORK`, `LAYERSWAP_DEST_TOKEN`, `VANK_BASE_URL`, `STELLAR_TESTNET_USDC_ISSUER`, `UNISWAP_V4_POOL_FEE=100`, `UNISWAP_V4_POOL_TICK_SPACING=1`, `UNISWAP_V4_POOL_HOOK`, `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID`).
- [ ] `README.md` final: arquitectura, comandos, modos demo/integración, matriz implementado/probado/pendiente, fuentes verificadas con fecha, seguridad, bloqueos. Incluir el contenido del README original.
- [ ] Reemplazar/retirar este `TAREAS.md` cuando el README final esté listo.

## 3. Bloqueos externos (reportar, no simular en silencio)

| Bloqueo | Estado | Efecto | Qué lo desbloquea |
| --- | --- | --- | --- |
| VANK sandbox `dev-stable-anchor.thisisvank.com` no responde (timeout TCP) | Verificado 2026-12-19 | La pierna de retiro real (SEP-10/38/6/12) no se puede probar contra sandbox; el adaptador queda listo y apuntable con `VANK_BASE_URL`. La demo sigue funcional. | Que el sandbox vuelva a responder (o VPN/red con acceso) |
| `LAYERSWAP_API_KEY` ausente | Sin clave en el entorno | No hay cotizaciones reales del puente; en integración se reporta el faltante. | Clave del Partner Dashboard (solo servidor) |
| `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` ausente | Sin project id | La opción WalletConnect (`WalletConnectModule`) se oculta/deshabilita; Varial (extensión) queda disponible sin config. | Project ID de Reown/WalletConnect |
| VANK producción: certificación y acuerdo | No solicitado | No se ejecuta nada en mainnet (además bloqueado por defecto). | Certificación sandbox + contacto@vank.co + `client_domain` con stellar.toml propio |
| Nombres de red/token de Layerswap (`STELLAR_MAINNET`, token USDC Stellar) | Sin confirmar contra API con clave | Si no coinciden, `GET /quote` devolverá `ROUTE_NOT_FOUND_ERROR`; ajustar por env. | Verificar con `GET /networks` / `GET /connections` usando la clave |
| Aprobación de proveedor para ejecución real | Pendiente | Todo lo que mueve fondos reales permanece bloqueado (`ALLOW_MAINNET_EXECUTION=false`). | Aprobación expresa + auditoría del flujo |

## 4. Cómo continuar

```bash
# Desde la raíz del repositorio, con Node.js 22
npm ci
npm run dev          # http://localhost:3000
npm run typecheck && npm run lint && npm test && npm run build
```

Para ejecutar las pruebas del navegador, consulte el README.

## 5. Notas de seguridad vigentes

- No hay frases semilla ni llaves privadas de usuarias en el repo; la clave demo Stellar es pública y solo de simulación.
- La llave Bre-B completa solo vive en memoria durante la llamada al proveedor (SEP-12); se persiste y muestra enmascarada (`@alp***01`). Los documentos/identidad no se persisten.
- Los JWT de SEP-10 viven solo en memoria del servidor, nunca en respuestas HTTP ni en logs.
- `LAYERSWAP_API_KEY` y demás credenciales solo se leen en servidor (`getServerConfig`), nunca se exponen en `/api/config`.
- Mainnet bloqueado por defecto también en backend (`assertExecutionAllowed`).
- En demo no se generan hashes con forma de transacción real: las referencias llevan prefijo `SIM-`.
