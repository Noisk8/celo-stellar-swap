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
