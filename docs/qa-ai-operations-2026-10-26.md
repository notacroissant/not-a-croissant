# IA operativa: resumen diario y borrador de WhatsApp

## Alcance

- Reutiliza la conexión `OPENAI_API_KEY` existente, autorizada por el propietario. No se copiaron, revelaron ni modificaron secretos o entornos.
- Hoy: resumen solicitado con un botón; hechos calculados por servidor, fecha de Nueva York, enlaces a las áreas operativas y advertencias de lectura parcial/antigüedad. Excluye cancelados, reembolsados, entregados y QA según la proyección de cocina existente. No incluye cobros pendientes de pedidos entregados: se indica revisar Cobros.
- WhatsApp: interpreta solo un texto entrante seleccionado y el catálogo actual; no adjuntos ni historial completo. Contacto procede del hilo y no se incluye como ficha en la solicitud al modelo. El texto original sí puede contener datos que haya escrito el cliente.
- Productos inexistentes, evidencias inventadas y fechas inválidas se rechazan. Cantidades incompatibles se señalan sin redondearlas. Fecha/modalidad ausentes quedan vacías para revisión. Dirección se completa manualmente. Precios y envío siguen calculándose con la lógica existente del pedido manual.
- Formulario editable con mensaje original y confirmación explícita. Pedido siempre pendiente de pago, sin plan prepagado. No se envían respuestas al cliente ni se crean pedidos al generar el borrador.
- Confirmación transaccional por hilo/mensaje: doble clic, concurrencia y reintento devuelven el mismo pedido; no se reactiva un cancelado. Se impide sobrescribir el pedido vinculado o una asignación a otro agente.
- Endpoints solo admin; idempotencia y límites compartidos de 100 llamadas/día y 5 consultas/minuto/administrador. Responses API con esquema estricto y `store:false`, sin herramientas del modelo. Auditoría interna conserva la salida y el borrador.

## Verificación local

- Lint y TypeScript: superados.
- Suite: 2099 pruebas superadas, 683 omitidas que requieren otros entornos; tooling 16/16.
- Firestore aislado: 11/11 pruebas de pedidos manuales, incluyendo tres casos nuevos de confirmación de IA (concurrencia/reintento/cancelación, revisión/permisos/fecha/pago y vínculo/asignación).
- Pruebas específicas del proveedor simulado: solicitud limitada al mensaje, fecha de origen en Nueva York, idempotencia, cuota, acceso denegado, errores sin filtración y ninguna creación automática.
- Interfaz con DOM: revisión obligatoria, fuente visible, campos ausentes sin valores inventados, conservación ante error y resumen bajo demanda con enlaces/fecha.
- Build: una primera ejecución encontró caché local de Turbopack ilegible; se apartó `.next` y se repitió desde cero. Ver checks del commit para el resultado final.

## Límites de verificación y comprobación del propietario

No se hicieron llamadas reales de OpenAI, pedidos, pagos ni mensajes de clientes como QA. La clave existente está solo en Production; Preview no puede probar generación real. Tampoco hay sesión administrativa disponible para una revisión visual autenticada en escritorio/320–390 px. Las pruebas de DOM no sustituyen esa revisión visual.

Tras publicar, el propietario debe abrir Hoy → Resumir mi día con IA y comprobar una respuesta real; en WhatsApp, elegir un mensaje autorizado de prueba, revisar el borrador y cerrarlo sin crear un pedido si no se desea registrarlo. Confirmar foco, scroll y botones en Safari móvil y escritorio. La clave configurada y una compilación correcta no demuestran cuota, permisos del proveedor ni calidad de todas las interpretaciones.

La publicación sigue `docs/development.md`: PR, checks del último SHA, preview, checks del SHA de main y promoción manual. El estado final de los checks y la publicación se documenta en la PR.
