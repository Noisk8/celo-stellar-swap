# Guía de uso (Tutorial)

Esta aplicación permite recorrer el flujo **COPm en Celo → USDT → USDC nativo en Stellar → COP por Bre-B** en **modo demo** (simulación sin fondos reales).

## 1. Abrir la aplicación

1. Ejecuta la app localmente con `npm run dev` y abre `http://localhost:3000`.
2. Verifica que en la parte superior aparezca el banner amarillo: **«Simulación: no se mueven fondos»**.

## 2. Conectar billeteras simuladas

1. Pulsa el botón de conectar billeteras demo.
2. Verás una dirección de Celo simulada (`0x…`) y una cuenta de Stellar simulada (`G…`). No se requieren billeteras reales ni fondos.

## 3. Cotizar un monto

1. En **«Entregas (COPm)»**, escribe un monto sin puntos ni comas (ejemplo: `100000`).
2. Pulsa el botón para usar la llave Bre-B de prueba (`@alphamunKey01`) o escribe una de ejemplo.
3. En el **Panel de simulación**, deja seleccionado el escenario **«Normal (flujo completo simulado)»**.
4. Pulsa **«Cotizar»**.

## 4. Revisar la cotización

La tarjeta de cotización muestra tres tramos encadenados (flujo no atómico):

1. **Swap en Celo (Uniswap v4):** COPm → USDT.
2. **Puente (Layerswap):** USDT → USDC nativo en Stellar.
3. **Retiro por Bre-B (VANK):** USDC → COP.

También verás el **neto estimado en pesos**, el **mínimo a recibir** y el contador de **vigencia**.

## 5. Completar el flujo paso a paso

1. Pulsa **Confirmar swap** para iniciar la operación simulada.
2. Cuando aparezca la opción del puente, pulsa **completar puente**.
3. Pulsa **verificar en Stellar** para validar emisor USDC, cuenta destino y monto mínimo.
4. En la tarjeta **Retiro por Bre-B**, ingresa nuevamente la llave de prueba y pulsa **Autorizar con mi billetera Stellar y crear retiro**.
5. Pulsa **Consultar estado del retiro** hasta ver el comprobante final con estado **Abonado (SIMULADO)**.

## 6. Probar escenarios de error (opcional)

Desde el **Panel de simulación** puedes probar casos difíciles sin riesgo:

- **USDC con emisor incorrecto:** verifica que no se acredita como recibido en Stellar.
- **Puente completado sin pago en Stellar:** mantiene la orden en «Puente en curso».
- **Forzar vencimiento de la cotización:** muestra la alerta de vencida y permite **Re-cotizar**.
- **Simular cancelación de la próxima firma:** cancela la firma sin confirmar el swap.
- **Retiro rechazado → devolución pendiente:** muestra el estado de devolución pendiente.

> **Nota:** Todas las referencias (`SIM-…`), tasas y comprobantes del modo demo son ficticios.
