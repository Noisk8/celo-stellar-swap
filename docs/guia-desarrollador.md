# Guía para desarrolladores

## Requisitos

- **Node.js 22** y **npm**.
- Chromium de Playwright (solo si vas a ejecutar pruebas E2E): `npx playwright install chromium`.

## Puesta en marcha local

```sh
npm ci
npm run dev
```

Abre `http://localhost:3000`. Sin variables de entorno adicionales, la aplicación arranca en modo `demo` con `ALLOW_MAINNET_EXECUTION=false`.

## Estructura del proyecto

| Ruta | Responsabilidad |
| --- | --- |
| `app/` | Páginas Next.js App Router y endpoints API (`/api/config`, `/api/diagnostics`, `/api/quote`, `/api/orders`, `/api/orders/[id]`, `/api/orders/[id]/action`). |
| `components/flow/` | UI del flujo móvil (`FlowApp`, `QuoteCard`, `FlowTracker`, `StellarCard`, `BreBCard`, `ReceiptCard`, `DemoPanel`, `SimBanner`). |
| `lib/config.ts` | Configuración validada desde variables de entorno (`APP_MODE`, `ALLOW_MAINNET_EXECUTION`, endpoints de proveedores). |
| `lib/money.ts`, `lib/quote.ts` | Aritmética exacta con `BigInt` y composición de cotizaciones. |
| `lib/orders/` | Máquina de estados de la orden (`machine.ts`), validación (`validate.ts`) y almacenamiento en memoria (`store.ts`). |
| `lib/providers/` | Adaptadores externos y simulados para swap (`uniswap-v4`), bridge (`layerswap`) y offramp (`vank`, `jwt-store.ts`). |
| `lib/stellar/` | Utilidades de verificación/envío en Stellar con guarda de política de ejecución. |
| `tests/` | Pruebas unitarias con Vitest. |
| `e2e/` | Pruebas móviles E2E con Playwright y `global-setup.ts` para pre-calentar rutas. |

## Variables de entorno

Copia `.env.example` como referencia antes de probar `APP_MODE=integration`:

- Mantén `ALLOW_MAINNET_EXECUTION=false` mientras no exista certificación de proveedores y aprobación expresa.
- `LAYERSWAP_API_KEY`: clave de servidor para cotizaciones reales del puente (opcional en demo).
- `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID`: ID de proyecto para habilitar WalletConnect (opcional).
- `VANK_BASE_URL`: URL base del anchor SEP-10/38/6/12 (por defecto sandbox).

## Comandos de verificación

```sh
npm run lint       # ESLint
npm run typecheck  # TypeScript (tsc --noEmit)
npm test           # Pruebas unitarias (Vitest)
npm run build      # Build de producción (Next.js / Turbopack)
npm run test:e2e   # Pruebas móviles en Chromium (Playwright)
```

## Convenciones de commits

- Usar mensajes **Conventional Commits** (`feat(...)`, `fix(...)`, `test(...)`, `docs`).
- Mantener commits atómicos en la rama `main`, con cambios reales de código/pruebas o documentación clara.
- No incluir archivos locales ni artefactos generados (`.atl/`, `odd/`, `test-results/`).
