# Checklist operativo — Not a Croissant

Revisado el **16 de octubre de 2026**. Esta lista recoge comprobaciones, no certifica
el estado de las cuentas externas. Las instrucciones técnicas están en
[Desarrollo y publicación](docs/development.md) y las reglas en
[Arquitectura](docs/architecture.md).

## Antes de publicar

- [ ] La PR identifica su alcance y el último commit tiene CI correcto.
- [ ] Los cambios de pedidos, pagos o permisos tienen pruebas del caso afectado.
- [ ] Los flujos ES/EN y móvil afectados se probaron con datos ficticios.
- [ ] El entorno de pruebas tiene Firebase separado, Stripe test y mensajería controlada.
- [ ] Los cambios de variables, reglas o índices están identificados y verificados.

## Compra y atención

- [ ] Se puede navegar por `/app` y comprar como invitado.
- [ ] Los precios visibles coinciden con el cálculo del servidor y con el catálogo configurado.
- [ ] Fechas, capacidad, cierres y mínimo de 24 horas funcionan en America/New_York.
- [ ] Un delivery pendiente de confirmación no solicita pago.
- [ ] Un reintento de la misma compra no duplica pedidos.
- [ ] La confirmación, el acceso del invitado y el seguimiento muestran el pedido correcto.
- [ ] Mi cuenta muestra herramientas de trabajo a cada rol y opciones de compra a clientes.
- [ ] WhatsApp recibe conversaciones nuevas y existentes; la ficha usa el pedido vinculado
  y los datos disponibles, y los errores de recepción no quedan ocultos.
- [ ] En móvil se puede leer, desplazar el chat, abrir la ficha y alcanzar el botón de enviar.
- [ ] Las respuestas rápidas usan el idioma adecuado y permiten revisión antes del envío.

## Pagos

- [ ] Stripe usa claves del entorno correcto y el webhook tiene su signing secret.
- [ ] Los eventos del handler `src/app/api/stripe-webhook/route.ts` están configurados,
  incluidos los de invoices si se utiliza facturación.
- [ ] En pruebas, el pago confirmado actualiza el pedido aunque el comprador no vuelva
  a la página; eventos repetidos no duplican efectos.
- [ ] Zelle muestra el destinatario y titular correctos del negocio.
- [ ] Subir un comprobante deja distinguible la confirmación del pedido y la verificación
  bancaria; un archivo no se trata automáticamente como dinero cobrado.
- [ ] Descuentos de primera compra se consumen según pago y reglas del beneficio.
- [ ] La suscripción explica el pago manual, permite pausa/omisión y evita generar
  otra semana si el pedido semanal anterior sigue impagado.

## Integraciones

- [ ] Firebase Auth tiene proveedores y dominios necesarios configurados.
- [ ] Reglas de Firestore/Storage e índices están publicados y sus checks son correctos.
- [ ] Resend tiene dominio/remitente configurados; los logs distinguen envío aceptado,
  entrega confirmada y error.
- [ ] El remitente WhatsApp, webhooks de entrada/estado y plantillas están configurados
  según [la guía del canal](docs/whatsapp-order-notifications.md).
- [ ] SMS se activa solo con registro/configuración y consentimiento correspondientes.
- [ ] Los enlaces de producción usan el dominio correcto.
- [ ] Los cron de `vercel.json` tienen autorización y se revisa su ejecución.
- [ ] El panel de copias muestra resultados recientes para documentos, identidades y archivos.
- [ ] Si se usan mapas, calendario, push u OCR, se ha probado esa integración con el
  entorno y los permisos previstos.

## Después del despliegue

- [ ] Vercel muestra `READY` para el SHA esperado y los alias públicos correctos.
- [ ] Cargan portada, tienda y acceso al panel.
- [ ] No aparecen errores nuevos de compilación o ejecución en las rutas afectadas.
- [ ] Se ha comprobado el flujo modificado con el alcance de prueba autorizado.
- [ ] Quedan anotados PR, SHA, pruebas y cualquier validación pendiente.

Las pruebas técnicas no deben enviar mensajes a clientes ni crear cobros o pedidos
reales. Si hace falta una prueba comercial en producción, el propietario coordina
previamente la cuenta, el destinatario y el importe.
