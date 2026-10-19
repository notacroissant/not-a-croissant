# Entregas semanales con un pago único

En Pedido manual, activar «Repetir cada semana · un solo pago» y elegir entre
1 y 52 semanas (cuatro por defecto), incluida la primera entrega. Las fechas
se separan por siete días. Cada entrega repite productos, precio y envío.
No hay renovación automática. Registrar el pago recibido por Zelle o efectivo.

## Partir de un pedido existente

Abrir el pedido y usar «Agregar semanas a este pedido». La orden existente es
la primera: cinco semanas crean cuatro órdenes nuevas. Su estado, número, fecha
y comprobante se conservan; las nuevas empiezan pendientes de preparar.
Se conserva la fecha de un pago ya registrado. Desde cualquier entrega se puede
volver a «Pago y comprobante · primera orden».

Confirmar expresamente que el importe cubre todas las entregas sin propina.
Si la primera tenía propina, se muestra qué importe se reclasificará y se guardan
los datos de pago anteriores en el registro del paquete. No confirmar esta
conversión si la propina fue intencional. No se corrigen órdenes automáticamente.

Admite Zelle/efectivo sin factura Stripe, reembolsos, cancelación, regalos
promocionales ni pertenencia previa a otro paquete. Los cambios simultáneos
del pedido se rechazan. Editar productos o primera fecha antes de convertirlo.

## Pago y contabilidad

El comprobante se consulta desde la primera orden y se compara con todo el paquete.
Cada entrega registra solo su parte: cinco de $30 proyectan $150 en total,
no cinco cobros de $150. Se exige importe exacto; las diferencias se revisan.
Cada orden guarda tipCents=0 y chargedCents igual a su asignación.
Cambios y reembolsos posteriores se gestionan por orden, sin crear semanas
o reasignar importes automáticamente.

## Implementación y pruebas

prepaidPlan.ts valida semanas y fechas. El nombre histórico fourWeeklyDates
se conserva por compatibilidad y acepta la cantidad elegida.
prepaidPlanServer.ts guarda pedidos, stock y evidencia de pago en una transacción.
Al convertir solo descuenta stock de entregas nuevas. Una clave de reintento
vinculada al administrador devuelve los mismos pedidos; cambiar el contenido
de un intento completado devuelve 409. Dos conversiones diferentes no pueden
convertir la misma orden dos veces.

prepaidPlans/{id} conserva el pago y, en conversiones, sus datos anteriores.
No es otro ingreso. Solo escribe el servidor. Los paquetes anteriores de cuatro
entregas son compatibles sin migración.

Pruebas: fechas/DST, cantidades 1–52, importes exactos, selector y total,
creación atómica, reintentos, conversión conservando comprobante/estado/fecha,
stock de entregas nuevas, revisión Zelle y contabilidad sin duplicar ingresos.
