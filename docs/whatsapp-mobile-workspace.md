# Atención desde WhatsApp: móvil y tareas del cliente

## Corrección de scroll

En móvil, la lista de conversaciones tenía `overflow:auto` y `overscroll-behavior:contain`, pero crecía con todo su contenido. No tenía desplazamiento propio y bloqueaba que los gestos llegasen al contenedor del panel. Se reprodujo con 30 conversaciones: el gesto dejaba ambos contenedores en `scrollTop=0`.

La lista móvil ahora participa en el desplazamiento del panel. Permanece montada detrás del chat para conservar filtros y posición. Solo la conversación se abre en el portal. El seguimiento del último mensaje mueve exclusivamente el historial, sin `scrollIntoView` sobre los contenedores de administración.

Los paneles comparten un bloqueo de documento con liberación por referencia, compatible con abrir el pedido desde el chat. Restauran la posición y los estilos al terminar. La altura del pedido sigue `visualViewport`, igual que la conversación. El selector de respuestas usa una consulta al tamaño del panel para liberar los controles fijos cuando el teclado deja poca altura; cambiar de búsqueda, categoría o tarea restablece el scroll del panel.

## Recorrido revisado

| Tarea | Acceso desde la conversación |
| --- | --- |
| Ver datos, pedidos activos, historial y saldo | Ficha del cliente |
| Editar nombre, email, teléfono guardado, nota interna y etiquetas existentes | Ficha → Editar datos, nota y etiquetas |
| Cambiar el pedido vinculado | Pedido → Cambiar pedido vinculado |
| Cambiar productos, cantidades o descuento | Pedido → Editar pedido |
| Revisar pago, comprobante y saldo | Pedido → Pago y saldo |
| Estado, fecha/franja, notas y avisos del pedido | Pedido → Gestionar pedido |
| Volver a responder | Volver a la conversación, sin navegar ni recargar |
| Respuesta rápida | Selector → borrador editable; nunca se envía al seleccionarla |

La edición de ficha usa el endpoint administrativo existente `customer-meta`, su autorización y auditoría. Solo manda campos modificados; no modifica la identidad del WhatsApp, el login ni los pedidos históricos. Los borradores de ficha se mantienen en memoria por cliente mientras la bandeja siga montada. Las fichas de pedidos sin identidad fiable y las cuentas eliminadas no ofrecen este editor.

Al cerrar la gestión del pedido se vuelve a consultar el contexto para mostrar sus importes y estado actualizados. El formulario original conserva validación, confirmaciones y permisos para operaciones de pedido y pago.

## Límites que siguen pendientes

- Los adjuntos de WhatsApp todavía muestran un aviso para consultarlos en Twilio. Su lectura dentro de NOT requiere una ruta administrativa autenticada que recupere los medios; el webhook actual guarda el número de adjuntos, no los archivos.
- Las respuestas fuera de la ventana permitida siguen requiriendo una plantilla aprobada. El selector de respuestas rápidas no convierte los textos en plantillas.
- Crear etiquetas nuevas sigue perteneciendo a Clientes; desde la conversación se pueden cambiar las predefinidas y conservar o quitar las ya asignadas.
- La automatización de avisos de pedidos continúa desactivada; esta mejora no la activa.

## Verificación

- Gestos táctiles reales en Chromium aislado a 320 y 390 px, y recorrido en escritorio a 1280 px; API y clientes sintéticos.
- Lista larga, subida al historial, panel de respuestas, búsqueda con viewport visible de 320 px, ficha editable y borrador al cerrar/reabrir.
- Apertura del pedido, formulario con teclado, desplazamiento hasta el final, vuelta al chat y a la lista; sin perder posición ni borrador.
- Los únicos POST de esas pruebas fueron a la API simulada de metadatos del cliente. No se enviaron mensajes reales.
- Regresiones automatizadas para guardar/reintentar la ficha, aislamiento de identidad, preservación de la lista, edición/pago directos y regreso del pedido sin navegación.
- La prueba de teclado reduce el viewport visible de forma sintética; no equivale a una prueba en un iPhone físico.
