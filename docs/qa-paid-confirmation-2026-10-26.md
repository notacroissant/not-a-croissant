# Confirmación pagada y recibos Stripe — 26 octubre 2026

- Nueva tarjeta de confirmación únicamente después de `confirmationState(order) === "paid"`.
- Identidad NOT, resumen del importe y número de pedido, fecha preferida/confirmada y seguimiento principal; acceso de invitado debajo.
- No modifica reconciliación, permisos, consumo del carrito, estados pendientes/Zelle ni datos persistidos.
- Se omite `receipt_email` al crear PaymentIntents en checkout y recuperación de pago. Se conserva el correo transaccional propio (`dispatchOrderEmail`).
- Para detener todos los recibos automáticos también hay que apagar **Successful payments** en Stripe > Settings > Business > Customer emails. El conector no expone ese ajuste. Este cambio no elimina `receipt_email` de intents ya existentes ni cambia facturas.
- Pruebas añadidas: confirmación pagada bilingüe conserva una fecha preferida sin presentarla como confirmada; ambas rutas de creación no fuerzan el recibo Stripe.
- La revisión visual de 320–390 px y el envío real del correo propio están pendientes; las pruebas de DOM no sustituyen esa revisión.
- No se han simulado pagos en live para esta modificación.
