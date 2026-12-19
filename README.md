# Celo → Stellar → Bre-B

Esta aplicación muestra cómo cotizar una ruta de COPm en Celo a pesos colombianos: primero se cotiza el cambio a USDT, luego el puente a USDC en Stellar y finalmente el retiro por Bre-B. **Empiece en modo demo:** sus cotizaciones y estados son simulados; un comprobante de la demo no acredita un pago real.

## Ejecutar la demo

Desde la raíz del repositorio, con Node.js 22 y npm:

```sh
npm ci
npm run dev
```

Abra [localhost:3000](http://localhost:3000). Sin configurar variables, la aplicación selecciona el modo demo. No se necesitan credenciales de proveedores para ese modo.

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

[TAREAS.md](TAREAS.md) conserva la investigación, los bloqueos externos registrados y el plan original. Sus casillas reflejan un checkpoint anterior: contraste cada pendiente con el código y las pruebas. El [README original](docs/README.original.md) se conserva como referencia.

## Qué está disponible

| Parte de la ruta | Implementación | Límite de la verificación |
| --- | --- | --- |
| Demo de extremo a extremo | Billeteras simuladas, cotización, seguimiento y comprobante | Los importes y referencias de la demo no son transacciones reales. |
| Cotización Celo → Stellar → COP | Adaptadores de Uniswap v4, Layerswap y VANK | Las pruebas locales no confirman liquidez ni disponibilidad del proveedor. Layerswap requiere una clave de servidor. |
| Retiro real | Adaptadores para autenticación, consulta y retiro; utilidades para preparar pagos | El flujo de ejecución en producción no está habilitado de extremo a extremo. No basta con activar una variable. |
| Reanudación de la demo | Instantánea local en el navegador y estado en memoria del servidor | No es un historial duradero de pagos ni un registro contable. |

### Reproducir las pruebas

Con las dependencias instaladas, ejecute `npm test` para las pruebas unitarias. El comando previsto para el navegador móvil es `npm run test:e2e`, con Chromium de Playwright (`npx playwright install chromium`). No considere comprobado el flujo móvil hasta que la suite termine correctamente. El modo demo no requiere billeteras con fondos.

### Referencias de integración

La [especificación SEP-38](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0038.md) define la petición de cotización y su respuesta. El método de entrega por Bre-B y la ruta específica de Layerswap requieren confirmación con los proveedores antes de usar la integración. Véanse las [notas de investigación y los bloqueos](TAREAS.md#3-bloqueos-externos-reportar-no-simular-en-silencio) para el contexto del checkpoint.

Descripción original del proyecto: `celo-stellar-swap` — “app web to swap”.
