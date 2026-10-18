# Paquete manual de cuatro entregas prepagadas

## Uso

En **Pedido manual**, elegir cliente, productos por entrega, forma de entrega y
primera fecha. Activar **Cuatro entregas semanales · un solo pago**. Revisar las
cuatro fechas, escribir el importe recibido y la fecha/hora del cobro en Nueva
York. Elegir Zelle o efectivo y confirmar que se recibió el dinero antes de crear.

Se crean exactamente cuatro pedidos separados, con siete días entre ellos. No
se añade una quinta semana por ser un mes largo ni se renueva automáticamente.
La dirección, productos, franja y lista de precios son comunes al paquete. El
envío, cuando corresponda, se incluye en cada entrega. Como en otros pedidos
manuales, el equipo acuerda las fechas; las excepciones de delivery quedan marcadas.

Cada pedido conserva su fecha, preparación, pago y cancelación propios. Al abrir
uno, el resumen del paquete permite ver y abrir las otras entregas en el mismo
panel. Los estados se leen de los pedidos, no de una copia del estado inicial.

## Pago y comprobante

Ejemplo: cuatro pedidos de $30 y un pago de $120. Cada pedido registra $30 como
importe cobrado, cero propina y la misma fecha real de cobro. La contabilidad
proyecta cuatro asignaciones que suman $120, no cuatro cobros de $120. El documento
del paquete es evidencia de reparto, no una segunda fuente de ingresos.

Esta opción registra dinero ya recibido; no cobra una tarjeta ni crea una
suscripción Stripe. Un pago parcial, importe superior o inferior al total se
rechaza para revisión: no genera crédito utilizable ni convierte la diferencia
en propina. El precio se recalcula en el servidor; si cambió desde que se abrió
el formulario, actualizar el pedido y revisar la diferencia antes de continuar.

El comprobante adjuntado durante la creación se guarda en el primer pedido. Su
importe se compara con el total del paquete, no con la primera entrega. El OCR
no asigna propinas ni confirma un ingreso bancario. Los demás pedidos se pueden
abrir desde el resumen; no es necesario subir cuatro veces la misma transferencia.

No modifica pedidos o propinas anteriores. Para corregir un cobro histórico,
revisar primero los pedidos y la transferencia: crear otro paquete podría duplicarlos.

## Implementación y garantías

- `src/lib/prepaidPlan.ts`: fechas y validación monetaria compartidas.
- `src/lib/prepaidPlanServer.ts`: reparto, transacción e idempotencia.
- `src/app/api/admin/manual-order/route.ts`: autenticación, catálogo y datos comunes.
- `PrepaidPlanFields.tsx`: selección y revisión antes de crear.
- `PrepaidPlanSummary.tsx`: estados vivos y navegación entre entregas.
- `zelleProofServer.ts`, `zelleReview.ts`, `ComprobanteZelle.tsx`: comprobante del paquete.

Cada pedido guarda `prepaidPlan` con la asignación inicial y las referencias de
sus cuatro entregas. `prepaidPlans/{id}` conserva el intento y el pago inicial.
La colección no tiene acceso de cliente: las reglas actuales deniegan colecciones
no declaradas. Solo el endpoint autenticado usa Admin SDK. Las copias de negocio
incluyen la colección porque recorren las colecciones no transitorias.

El ID del intento se vincula al administrador y a una huella de los datos. Los
reintentos idénticos devuelven los mismos pedidos; cambiar los datos de un intento
ya completado devuelve 409. Las cuatro órdenes, el registro del pago inicial,
los beneficios de primera compra y el stock se escriben en una transacción.
No se altera la suscripción semanal existente ni el alta de un pedido individual.

Editar fechas o productos después no reasigna automáticamente el pago inicial.
Los importes cobrados se conservan y se usan los mecanismos existentes de saldo
pendiente o reembolso de cada pedido. Cancelar una entrega no crea otra semana ni
reembolsa automáticamente a las otras tres. La ficha muestra los estados actuales
y distingue el pago inicial de esos cambios posteriores.

## Pruebas

`prepaidPlan.test.ts`, `prepaidPlanUI.test.tsx`, `prepaidPlan.emulator.test.ts` y los
casos de paquete en `zelleAutomation.emulator.test.ts` cubren cuatro semanas exactas,
DST/cambio de año, importes, permisos, reintentos concurrentes, rollback de la
transacción, stock, proyección contable y ausencia de propinas automáticas.
Ejecutar además las suites existentes de pedido manual, Zelle y primera compra.
No crear pedidos reales ni enviar mensajes como prueba técnica.
