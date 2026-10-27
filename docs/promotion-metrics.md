# Códigos de promoción

Panel → Promociones reúne dos vistas: **Códigos** y **Resultados**.
Los códigos se muestran en tarjetas con vigencia, usos/reservas y cobros del
período elegido. Hay filtros por campaña y estado, búsqueda y orden por ingresos,
usos o fecha. Resultados compara códigos, permite abrir sus pedidos y exportar
el CSV; su resumen siempre incluye todos los códigos del período.

El editor se abre en un diálogo, con vista previa y simulación mediante la misma
función de descuento del checkout. Las plantillas de Instagram, colaboración y
delivery solo rellenan un borrador editable: no guardan ni activan nada por sí
solas. Duplicar requiere un código nuevo y comienza en pausa. Editar conserva
el código y el contador de disponibilidad que protege el servidor. Los códigos
con pedidos asociados conservan su historial y se pueden pausar.

Los anuncios a suscriptores se gestionan en **Email → Campañas**, con borrador,
vista previa y confirmación antes de enviar o programar. Consulta su
[funcionamiento, seguridad y límites](email-system.md).
Promociones no envía correos ni crea campañas de email automáticamente.
Los SMS registrados son avisos de pedidos, no mensajes promocionales.

Los códigos se comparten sin solicitar carnet. «Campaña (interno)» es una
etiqueta de gestión y no una verificación de membresía. No se crea ni activa
ningún descuento por defecto.

## Gestión

Descuento fijo, porcentaje o delivery; compra mínima; fecha inicial/final en
Nueva York; límite global; pausar/habilitar; duplicar en pausa; copiar código.
Un solo cupón por pedido. El contador de disponibilidad existente incluye usos
y reservas, no equivale a cobros. La regla de primera compra no cambia: los
pedidos sin pago no consumen el beneficio. Los códigos con pedidos asociados no
pueden borrarse aunque se haya liberado su último uso: se pausan para conservar
el historial e impedir reutilizar la misma identidad con otra campaña.

## Informe

- Período de creación de pedidos, inclusivo en Nueva York (hasta un año).
- Estado actual del cobro, no flujo de caja por fecha de pago.
- Por código: pedidos, pedidos con cobro, pendientes, cobrado menos reembolsos,
  descuentos registrados en pedidos con cobro, ticket medio y porcentaje cobrado.
- Clientes con cobro deduplicados por correo normalizado, con UID como respaldo.
- Resumen global del período; búsqueda/campaña filtran tabla, comparación y CSV.
- Detalle de pedidos por código y exportaciones CSV con centavos preservados y
  protección contra fórmulas en texto.
- Cobrado usa chargedCents cuando existe (importe real antes de ediciones).
  Incluye cargos de tarjeta/delivery, excluye propinas. Neto no es beneficio.
- Reembolsos parciales/totales restan del cobrado original. Un pedido pagado y
  luego cancelado conserva el cobro hasta que conste el reembolso.
- Importes cero, capturas Zelle sin verificar y pedidos pendientes no son ingreso.
- El descuento mostrado es el registrado actualmente en cada pedido; una edición
  manual puede haberlo cambiado. No se reconstruye una atribución histórica falsa.
- Los códigos sin pedidos no aparecen en el informe, pero sí en gestión.

Endpoint solo admin, sin caché. Consulta paginada con proyección de campos y sin
índice compuesto adicional. No devuelve identidades de clientes. Más de 10.000
pedidos devuelve un error explícito para reducir el período, nunca cifras parciales.
La lista de gestión ya no corta silenciosamente al llegar a 200 códigos.

Pruebas: aritmética, estados, deduplicación, CSV, permisos, fechas, paginación con
más de 500 fechas iguales, bloqueo de borrado e interfaz de detalle/error/reintento.
