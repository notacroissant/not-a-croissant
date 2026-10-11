# Códigos de promoción

El perfil ya no muestra el acceso a Collaboration. En Panel → Promociones se crean códigos
públicos para compartir, sin solicitar carnet: elegir «Cualquier cliente» y usar
«Partner o campaña» como etiqueta interna. No se crea ni activa ningún descuento
por defecto. Se mantienen los grupos restringidos existentes para no cambiar
silenciosamente las condiciones de cupones anteriores.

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
- Resumen global del período; búsqueda solo filtra la tabla y su CSV.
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
