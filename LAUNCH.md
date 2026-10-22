# Checklist operativo — Not a Croissant

Revisado el **22 de octubre de 2026**. Esta lista recoge comprobaciones, no certifica
el estado de las cuentas externas. Las instrucciones técnicas están en
[Desarrollo y publicación](docs/development.md) y las reglas en
[Arquitectura](docs/architecture.md).

## Antes de publicar

- [ ] `npm run release:check -- <SHA-completo>` pasa para el `main` actual; el despliegue Production `READY` de `not-a-croissant-app` corresponde a ese SHA.
- [ ] La asignación automática de dominios está desactivada; promover solo después de CI e integración, y comprobar los alias y esa configuración al terminar.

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

## 2a. Publicación de reglas de Firebase

Se conserva el identificador **2a** porque los errores del workflow
`.github/workflows/firebase-rules.yml` remiten a esta sección. Vercel no publica
estas reglas: el workflow de Firebase selecciona el alcance según los archivos
modificados en `main`; también permite una ejecución manual con alcance explícito.

En GitHub → Settings → Secrets and variables → Actions, el workflow espera:

| Secreto | Contenido |
| --- | --- |
| `FIREBASE_SERVICE_ACCOUNT` | JSON completo de la cuenta de servicio autorizada para ese proyecto |
| `FIREBASE_PROJECT_ID` | ID del proyecto Firebase al que se publicará |

El propietario configura los valores directamente en GitHub. No guardar el JSON
en el repositorio ni en esta documentación. Estos secretos son distintos de las
variables `FIREBASE_ADMIN_*` del servidor en Vercel.

La cuenta usada por el workflow necesita permisos para el alcance publicado.
Los roles que utiliza este procedimiento son:

| Rol | Operación |
| --- | --- |
| `roles/firebaserules.admin` | Publicar reglas |
| `roles/datastore.indexAdmin` | Gestionar índices de Firestore |
| `roles/serviceusage.serviceUsageConsumer` | Consultar los servicios utilizados por la CLI |
| `roles/firebasestorage.admin` | Acceder a la configuración del bucket de Firebase Storage |

Un `403` debe investigarse en la cuenta y el permiso indicados por el paso que
falla. No ampliar las reglas de acceso de clientes para resolver un permiso del
despliegue. Firestore, Storage e índices se publican en pasos separados: comprobar
cada resultado; un fallo posterior no revierte un paso anterior completado.

Para una publicación manual autorizada, seleccionar el proyecto y alcance
correctos y seguir el workflow. Los cambios de índices que impliquen eliminar
configuración remota requieren revisión explícita; el workflow no fuerza su borrado.
Después, comprobar las reglas activas y usar fixtures en el entorno de pruebas
para verificar las lecturas, escrituras y subidas de archivos afectadas.
