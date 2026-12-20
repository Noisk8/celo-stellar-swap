# Celo → Stellar → Bre-B

Esta aplicación muestra cómo cotizar una ruta de COPm en Celo a pesos colombianos: primero se cotiza el cambio a USDT, luego el puente a USDC en Stellar y finalmente el retiro por Bre-B. **Empiece en modo demo:** sus cotizaciones y estados son simulados; un comprobante de la demo no acredita un pago real.

## Ejecutar la demo

Desde la raíz del repositorio, con Node.js 22 y npm:

```sh
npm ci
npm run dev
```

Abra [localhost:3000](http://localhost:3000). Sin configurar variables, la aplicación selecciona el modo demo. No se necesitan credenciales de proveedores para ese modo.

## Documentación

- [Guía de uso (Tutorial)](docs/guia-usuario.md): cómo usar la app paso a paso en modo demo y probar escenarios de error.
- [Guía para desarrolladores](docs/guia-desarrollador.md): estructura del proyecto, variables de entorno, comandos de verificación y convenciones de commits.
- [README original](docs/README.original.md): documento inicial conservado como referencia.

## Dónde continuar el desarrollo

| Para trabajar en… | Empiece por… |
| --- | --- |
| Pantallas de cotización, seguimiento y comprobante | `components/flow/FlowApp.tsx` |
| Composición de cotizaciones y cálculo de importes | `lib/quote.ts`, `lib/money.ts` |
| Estados de una orden y sus transiciones | `lib/orders/machine.ts` |
| Operaciones del servidor y adaptadores externos | `app/api/`, `lib/providers/` |

Para comprobar cambios locales, ejecute `npm run typecheck`, `npm run lint`, `npm test` y `npm run build`. Las pruebas unitarias en `tests/` no sustituyen una prueba de integración con proveedores.

## Integración y estado

Consulte [.env.example](.env.example) antes de usar `APP_MODE=integration`. Para consultas de integración, mantenga `ALLOW_MAINNET_EXECUTION=false`. No use fondos reales para probar la aplicación.

El [README original](docs/README.original.md) se conserva como referencia. La investigación y el plan de trabajo previos quedan en el historial de Git; este README describe el estado actual del repositorio.

## Qué está disponible

| Parte de la ruta | Implementación | Límite de la verificación |
| --- | --- | --- |
| Demo de extremo a extremo | Billeteras simuladas, cotización, seguimiento y comprobante | Los importes y referencias de la demo no son transacciones reales. |
| Cotización Celo → Stellar → COP | Adaptadores de Uniswap v4, Layerswap y VANK | Las pruebas locales no confirman liquidez ni disponibilidad del proveedor. Layerswap requiere una clave de servidor. |
| Retiro real | Adaptadores para autenticación, consulta y retiro; utilidades para preparar pagos | El flujo de ejecución en producción no está habilitado de extremo a extremo. No basta con activar una variable. |
| Reanudación de la demo | Instantánea local en el navegador y estado en memoria del servidor | No es un historial duradero de pagos ni un registro contable. |

### Reproducir las pruebas

Con las dependencias instaladas, ejecute `npm test` para las pruebas unitarias (8 archivos, 40 pruebas en verde), `npm run build` para el build de producción (verificado con Next.js 16.5.3 / Turbopack). Para las pruebas del navegador móvil, use `npm run test:e2e` con Chromium de Playwright (`npx playwright install chromium`); la suite incluye pre-calentamiento de rutas (`e2e/global-setup.ts`). El modo demo no requiere billeteras con fondos.

### Referencias de integración

La [especificación SEP-38](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0038.md) define la petición de cotización y su respuesta. El método de entrega por Bre-B y la ruta específica de Layerswap requieren confirmación con los proveedores antes de usar la integración.

## Brechas conocidas y bloqueos externos

Estos puntos dependen de acceso o confirmación fuera del repositorio. No implican soporte de fondos reales ni ejecución en mainnet.

| Bloqueo | Estado observado | Efecto | Qué lo desbloquea |
| --- | --- | --- | --- |
| Sandbox de VANK (`dev-stable-anchor.thisisvank.com`) sin respuesta TCP | Verificado el 2026-12-19 | El retiro real (SEP-10/38/6/12) no se pudo probar contra sandbox; el adaptador queda configurable con `VANK_BASE_URL`. La demo sigue funcional. | Que el sandbox responda o que haya acceso de red al ambiente |
| `LAYERSWAP_API_KEY` ausente | Sin clave en el entorno | No hay cotizaciones reales del puente; en integración se reporta el faltante. | Clave del panel de Layerswap (solo servidor) |
| `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` ausente | Sin identificador de proyecto | La opción WalletConnect se oculta; la extensión del navegador sigue disponible sin esa configuración. | Identificador de proyecto de Reown/WalletConnect |
| Certificación y acuerdo con VANK para producción | No solicitado | No se ejecuta nada en mainnet; la ejecución real permanece bloqueada por configuración. | Certificación en sandbox, contacto con VANK y `client_domain` propio |
| Nombres de red/token de Layerswap para Stellar | Sin confirmar contra la API con clave | Si no coinciden, la cotización puede devolver `ROUTE_NOT_FOUND_ERROR`; se ajustan por variables de entorno. | Verificar con `GET /networks` y `GET /connections` usando la clave |
| Aprobación de proveedor para ejecución real | Pendiente | Toda acción que mueva fondos reales permanece bloqueada (`ALLOW_MAINNET_EXECUTION=false`). | Aprobación expresa y revisión del flujo |

Descripción original del proyecto: `celo-stellar-swap` — “app web to swap”.
