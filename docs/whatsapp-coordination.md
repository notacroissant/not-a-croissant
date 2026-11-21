# Coordinar un pedido por WhatsApp

En el resumen de un pedido, **Coordinar por WhatsApp** carga una vista previa.
El idioma sale de `order.locale` (en/es), con el consentimiento guardado como
respaldo para pedidos antiguos. Nunca se usa el idioma del administrador ni se
acepta texto o idioma arbitrario del navegador. Sin un idioma conocido, no envía.
El mensaje incluye nombre, número de pedido y recogida/delivery. No incluye la
dirección privada ni afirma que el pedido esté pagado o listo.

**Enviar por WhatsApp** es una acción manual de un administrador autenticado.
Requiere consentimiento vigente para ese teléfono/canal, pedido activo, ausencia
de baja y una plantilla UTILITY aprobada cuyo texto e idioma coincidan. No depende
de `TWILIO_WHATSAPP_ORDERS_ENABLED` ni activa avisos automáticos. Si el cliente ya
respondió dentro de las últimas 24 horas, dirige al chat para responder libremente.
Correo y llamada están disponibles como alternativas.

El envío queda en la bandeja compartida, asignado al administrador que lo inicia.
Se conserva un registro privado e idempotente en `whatsappCoordinationOperations`
y el último contacto por pedido en `whatsappCoordinations`. Ambas colecciones
quedan denegadas por defecto por las reglas de Firestore; sólo usa Admin SDK.
Las transacciones comparten el bloqueo `sendingId` con la bandeja y la automatización.
Un envío aceptado impide otro inicio del mismo pedido durante 24 horas; un envío
incierto conserva el bloqueo hasta que un callback firmado pruebe el resultado.
Los reintentos de la misma operación sólo consultan su resultado. No se reintenta
automáticamente una llamada al proveedor. Los estados en cola/enviado/entregado
se distinguen, y un timeout nunca se muestra como enviado.

## Plantillas

`src/lib/whatsappCoordinationTemplates.json` es la definición compartida de las
dos plantillas. `scripts/setup-whatsapp-coordination.mjs` se ejecuta en postbuild
sólo con `VERCEL_ENV=production` y `TWILIO_WHATSAPP_COORDINATION_SETUP=true`.
Usa las credenciales ya configuradas en producción para crear las definiciones
ausentes y solicitar aprobación UTILITY; no envía mensajes ni imprime secretos.
Rechaza nombres duplicados o contenidos distintos. Desactivar la variable de
setup después de la primera preparación. Si un timeout interrumpe setup, revisar
el estado existente antes de repetir el build; el script busca antes de crear.
La aprobación real se comprueba al preparar y enviar cada mensaje; una plantilla
pendiente, rechazada o reclasificada no habilita el botón.

Validación: tests de idioma y UI, pruebas Node del aprovisionamiento, emulador de
Firestore con el proveedor simulado (autorización, consentimiento, cambios de
pedido, concurrencia, bajas, timeouts y callbacks). No se envían pruebas a clientes.
