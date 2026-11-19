# Email: campañas, suscriptores y entregas

Revisión del código: **27 de octubre de 2026**.

Esta guía describe el sistema implementado y su operación. Las pruebas citadas
usan datos ficticios, proveedores simulados y emuladores. No certifica un
despliegue, la configuración de una cuenta de Resend, la ejecución del cron en
Vercel ni la recepción de mensajes reales. La validación en una preview aislada y
los pasos externos indicados al final siguen pendientes al redactar este cambio.

## 1. Centro de Email

El panel tiene una sección independiente **Email**, disponible para
administradores, con cuatro vistas:

| Vista | Función |
| --- | --- |
| Resumen | Suscriptores activos por idioma, campañas pendientes, aceptación y entrega observadas, estado del servicio |
| Campañas | Borradores ES/EN, vista previa, revisión explícita, envío o programación, pausa, cancelación y detalle de destinatarios |
| Suscriptores | Búsqueda por inicio del email, filtros de estado/idioma, fechas y baja manual con confirmación |
| Automáticos | Catálogo y vista previa de correos automáticos, configuración e historial de entregas existente |

Entrada: `/app/admin?s=email`. Las vistas utilizan los fragmentos `#campanas`,
`#suscriptores` y `#automaticos`. Los enlaces antiguos con `s=correos` se resuelven
a Email → Automáticos; los alias `anuncio`, `newsletter` y `suscriptores` siguen
resolviendo a la sección Email. La búsqueda del panel apunta al nuevo apartado.

Promociones conserva los códigos y sus resultados. Su antiguo envío de anuncios
se sustituye por un acceso a Email. `POST /api/admin/broadcast` está retirado:
devuelve 410 para un administrador y 403 para otros roles. Una interfaz antigua
en caché no puede seguir haciendo el envío masivo anterior. Los editores ya no
pueden lanzar campañas ni consultar la lista desde las APIs nuevas.

Guardar un borrador, abrir una vista previa, consultar una lista o abrir un
informe no envía mensajes. El envío requiere la acción explícita de confirmación.

Fuentes: [EmailWorkspace](../src/components/admin/email/EmailWorkspace.tsx),
[navegación](../src/lib/panelNav.ts),
[restauración de enlaces](../src/components/admin/usePanelNavigation.ts),
[endpoint retirado](../src/app/api/admin/broadcast/route.ts).

## 2. Arquitectura y persistencia

```mermaid
flowchart TD
  A["Solicitud o confirmación"] --> B["Suscriptor y tarea duradera"]
  B --> W["Worker de Email"]
  C["Campaña confirmada"] --> D["Destinatarios por campaña"]
  D --> W
  W --> E["Registro de entrega"]
  E --> P["Resend"]
  P --> F["Webhook o consulta de estado"]
  F --> E
  F --> G["Métricas y exclusiones"]
```

| Datos | Contenido y responsabilidad |
| --- | --- |
| `subscribers/{encodeURIComponent(email)}` | Estado actual, idioma, fechas, consentimiento y motivo de exclusión |
| `subscribers/{id}/consents/{confirmationId}` | Evidencia histórica de cada confirmación, creada junto a la activación |
| `newsletterConfirmations/{id}` | Referencia privada a una generación de confirmación, caducidad y consumo |
| `newsletterLifecycle/{kind-id}` | Tarea duradera de confirmación o bienvenida, plazo del próximo intento y arrendamiento |
| `emailCampaigns/{id}` | Contenido aprobado, idioma de audiencia, versión, estado, cursores y contadores |
| `emailCampaigns/{id}/recipients/{sha256(email)}` | Destinatario congelado, idioma y resultado individual de esa campaña |
| `emailDeliveries/{id}` | Mensaje persistido, identidad estable de envío, proveedor, intentos y eventos observados |
| `emailProviderEvents/{hash}` | Bandeja duradera de eventos firmados, incluso si llegan antes de que se guarde el identificador del proveedor |
| `newsletterUnsubscribeEvents/{hash}` | Baja atribuida a una campaña mediante firma; contiene hash del email, no el email |
| `emailSystem/worker`, `emailSystem/status` | Arrendamiento del worker, última ejecución y estado de la consulta al proveedor |
| `auditLog` | Autor y operación administrativa; las bajas manuales y acciones de campaña se registran en su transacción |

Los documentos y subcolecciones de correo son accesibles únicamente desde el
servidor. Las reglas deniegan el acceso directo del SDK cliente, incluso a un
administrador: la API verifica el rol antes de devolver datos o aceptar cambios.
El documento `config/emails` conserva el acceso administrativo previsto para los
ajustes; no se confunde con la configuración pública de la tienda.

Fuentes: [newsletterServer](../src/lib/newsletterServer.ts),
[emailCampaignServer](../src/lib/emailCampaignServer.ts),
[emailDelivery](../src/lib/emailDelivery.ts), [reglas](../firestore.rules).

## 3. Altas, consentimiento y compatibilidad

### Alta nueva y doble confirmación

1. El formulario envía email, idioma y `NEWSLETTER_CONSENT_VERSION`.
2. La API comprueba BotID, formato y límites compartidos por IP y email. No
   recorta silenciosamente una dirección demasiado larga.
3. Una transacción guarda el estado `pending`, una generación de confirmación y
   su tarea en `newsletterLifecycle`. La lista todavía no es elegible para campañas.
4. El correo de confirmación utiliza el idioma guardado. Su token es opaco,
   firmado y válido durante 24 horas; no incluye el email en la URL.
5. GET muestra una página ES/EN con un botón. Solo el POST del botón activa la
   suscripción y guarda la evidencia de consentimiento, de forma atómica.
6. La misma transacción crea la tarea de bienvenida. Solicitudes o confirmaciones
   concurrentes reutilizan la generación y su identidad de entrega.

La respuesta del formulario confirma **que se recibió y guardó la solicitud**;
no afirma que Resend aceptó o entregó el correo. Después de guardar la tarea se
devuelve la misma respuesta genérica para una dirección nueva, ya activa o
excluida. Un fallo del proveedor no revela por su código HTTP si la dirección ya
estaba en la lista. Un fallo que impide guardar la solicitud sí devuelve error.

El sistema registra versión, origen, fecha de solicitud y confirmación. La
evidencia histórica de una confirmación no se sustituye al volver a suscribirse.
Las respuestas y logs operativos no imprimen el email, el token ni el cuerpo del
mensaje; los registros privados de negocio conservan lo necesario para operar.

### Suscriptores anteriores

No se ejecuta una migración masiva ni se envían solicitudes de confirmación a la
lista anterior por instalar este cambio. Un documento válido sin `status` sigue
siendo activo. Si no había idioma, conserva el comportamiento histórico español.
La UI lo identifica como alta anterior sin confirmación registrada: no inventa
prueba de consentimiento, `confirmedAt` ni una fecha original nueva.

Repetir el formulario no modifica la fecha original ni el idioma de un activo
existente. Comprar en la tienda sigue sin incorporar a nadie al newsletter.

### Estados

| Estado | Elegibilidad y operación |
| --- | --- |
| `active` | Puede recibir campañas; incluye los documentos legacy válidos sin estado |
| `pending` | Espera confirmación; solo puede recibir la confirmación vigente |
| `unsubscribed` | Baja conservada; una nueva solicitud necesita una confirmación nueva |
| `suppressed` | Excluido por rebote, queja u otro estado no válido; el formulario público no lo reactiva |

`suppressionReason` tiene prioridad sobre un estado activo. Una queja no se
degrada a un simple rebote si los eventos llegan en otro orden.

Fuentes: [tipos y reglas puras](../src/lib/newsletter.ts),
[alta pública](../src/app/api/newsletter/route.ts),
[confirmación](../src/app/api/newsletter/confirm/route.ts).

## 4. Bajas y exclusión en reintentos

Los enlaces antiguos `/api/unsubscribe?e=...&t=...` siguen validándose. Se mantiene
la firma anterior y se admite la clave de proveedor usada antes de configurar un
secreto dedicado. Una rotación posterior de secretos debe planificarse: esta
compatibilidad no conserva un historial ilimitado de claves antiguas.

GET presenta un formulario y no modifica preferencias. POST procesa tanto el
formulario como la baja con un clic del cliente de correo. La respuesta de éxito
solo se devuelve después de guardar el cambio. Si falla Firestore, se responde
503; no se oculta el error ni se anuncia una baja que no se confirmó.

La baja conserva el documento y anula la generación pendiente. El despachador
consulta el estado real antes de cada intento, incluidos los mensajes antiguos
que llevan `List-Unsubscribe` pero no tenían los metadatos nuevos. La bienvenida
exige además la generación exacta que la originó; una nueva alta no recupera una
bienvenida vieja. Las bajas de marketing no desactivan mensajes de cuenta o pedido.

Las campañas incluyen su identificador en una firma específica. Alterarlo o
añadirlo a un enlace legacy invalida esa firma. La baja y su evento de atribución
se guardan juntos; repetir el enlace no suma otra baja. Una baja manual requiere
admin y guarda auditoría en la misma transacción.

Un mensaje que el proveedor ya aceptó o que está completando un intento no puede
retirarse. Pausar o cancelar detiene los siguientes intentos; no se ofrece una
promesa de recuperación de mensajes ya enviados.

Fuentes: [firmas](../src/lib/unsubscribe.ts),
[ruta de baja](../src/app/api/unsubscribe/route.ts),
[elegibilidad y bajas persistentes](../src/lib/newsletterServer.ts).

## 5. Tareas duraderas de confirmación y bienvenida

Guardar una suscripción y luego llamar a un proveedor deja una ventana de fallo:
el proceso podría terminar entre ambas operaciones. `newsletterLifecycle` cierra
esa ventana creando la tarea en la misma transacción que el cambio de estado.

`recoverNewsletterLifecycle(limit, dispatch)` selecciona tareas vencidas por
`dueAt`, obtiene un arrendamiento, vuelve a comprobar estado/generación y ejecuta
un callback. El callback devuelve `true` cuando existe la fila identificada de
`emailDeliveries`, aunque esté en cola, fallida o desactivada. Desde ese momento,
los reintentos pertenecen al despachador común, no a dos colas independientes.

El worker central recupera un lote pequeño antes de procesar campañas. Si el
proceso cae después de crear una entrega pero antes de reconocerla, la siguiente
pasada encuentra la misma identidad; no crea otra copia. Los errores aplazan la
tarea para permitir que progresen otras. Los enlaces vencidos, bajas, quejas y
generaciones sustituidas cancelan la tarea pendiente sin llamar al proveedor.

Contrato del callback:

```ts
{
  id: string;
  kind: "confirmation" | "welcome";
  email: string;
  locale: "es" | "en";
  confirmationId: string;
  dedupeKey: string;
  confirmationUrl?: string;
}
```

No debe marcarse una tarea como transferida solo porque se intentó llamar a
`sendEmail`; debe existir su entrega persistida. Tampoco debe confundirse
`enqueued` en esta colección con aceptación o entrega de un correo.

## 6. Campañas y procesamiento por lotes

Cada borrador tiene un UUID estable y una versión. Guardar o actuar con una
versión anterior devuelve conflicto para impedir sobrescribir cambios de otro
administrador. El contenido y la audiencia dejan de ser editables al confirmar
el envío o su programación.

La audiencia puede ser ES, EN o ambos. Para ambos se requieren las dos versiones;
cada destinatario recibe la suya. El cuerpo es texto escapado y el botón se limita
a enlaces HTTPS públicos de la web de NOT o Instagram, sin credenciales ni
fragmentos privados. La vista previa usa la misma plantilla y no hace envíos.

Los destinatarios se preparan con un cursor persistente, en páginas de 150:

- Se incluyen activos elegibles al inicio del procesamiento de la campaña.
- Se excluyen pendientes, bajas, direcciones bloqueadas y altas posteriores al
  corte temporal de la campaña.
- Cada email tiene una sola fila mediante hash; repetir una página no duplica
  destinatarios ni contadores.
- No empieza el envío hasta que termina la preparación de la audiencia.
- El total provisional se marca como incompleto mientras se construye la lista.
- No existe el antiguo corte silencioso de 1.000 destinatarios del broadcast.

En una campaña programada, el corte corresponde al comienzo de su procesamiento,
no al momento de crear el borrador o programarla. Después de prepararla se vuelve
a comprobar la suscripción antes de enviar cada correo.

El worker conserva un arrendamiento global, un presupuesto de ejecución y el
cursor de cada campaña. Procesa lotes pequeños, con pausas entre llamadas al
proveedor. Si se interrumpe, continúa desde los registros persistidos. Pausa,
reanudación y cancelación conservan el contenido aprobado y el historial.

| Estado de campaña | Significado |
| --- | --- |
| `draft` | Borrador editable, sin envío autorizado |
| `scheduled` | Confirmada para empezar a partir de una fecha futura |
| `preparing` | Preparando destinatarios por páginas |
| `sending` | Procesando la cola |
| `paused` | Detenidos los siguientes intentos |
| `completed` / «Procesada» | Terminó el procesamiento; no significa que todos hayan leído o recibido el mensaje |
| `attention` | Hay fallos o incertidumbre que requieren revisión |
| `cancelled` | Cancelados los próximos intentos; se mantiene lo ya procesado |

La UI interpreta y muestra fechas en `America/New_York`. La entrada de hora local
rechaza horas inexistentes o repetidas por cambio de horario en lugar de elegir
una de ellas silenciosamente. El cliente manda el instante resultante en
milisegundos. La API también valida el calendario y exige zona explícita si recibe
una fecha como texto ISO. La programación es «a partir de» esa hora, condicionada a la pasada
del worker y a la disponibilidad del proveedor.

Fuentes: [contratos de campaña](../src/lib/emailCampaign.ts),
[servidor](../src/lib/emailCampaignServer.ts),
[política de reintentos](../src/lib/emailDeliveryPolicy.ts),
[fechas](../src/components/admin/email/emailDates.ts).

## 7. Idempotencia y estados de entrega

Una campaña usa la misma `dedupeKey` para la combinación campaña/destinatario.
Confirmación y bienvenida usan una identidad por generación. `emailDeliveries`
crea el mensaje una sola vez, conserva el contenido original y reutiliza la misma
clave de idempotencia del proveedor en reintentos del mismo evento.

La política local bloquea reintentos inciertos transcurridas **23 horas** desde
el primer intento. No genera una identidad nueva para «solucionar» ese bloqueo.
El caso queda visible para revisión, evitando presentar un envío desconocido
como fallo seguro. Los límites temporales del proveedor deben verificarse al
cambiar de servicio o actualizar esa política.

| Estado de entrega | Lo que sabemos |
| --- | --- |
| `queued` | Existe el mensaje persistido; falta procesarlo |
| `sending` | Un intento tiene un arrendamiento vigente |
| `sent` | El proveedor aceptó la solicitud y devolvió identificador |
| `delivered` | Se observó una confirmación de entrega o una señal posterior compatible |
| `unknown` | No sabemos si el proveedor aceptó el intento; no equivale a «no enviado» |
| `failed` | Rechazo o fallo observado; no todos los fallos permiten reintento |
| `disabled` | El correo automático estaba desactivado |
| `suppressed` | Se excluyó antes de enviar porque la suscripción ya no lo permite |

Los errores temporales tienen espera progresiva y una cantidad acotada de
intentos. Rechazos permanentes, límites mensuales, rebotes y quejas no se reenvían
automáticamente. Se respetan aplazamientos del proveedor cuando el servicio los
devuelve. Las filas antiguas de errores transaccionales no se incorporan de
forma masiva al reintento automático del nuevo newsletter.

El historial general existente muestra los 60 correos más recientes; no es el
informe completo de una campaña. El detalle paginado de campaña y sus contadores
son la referencia para revisar todo su recorrido.

## 8. Métricas, eventos y límites de observación

Los contadores y la fila de cada destinatario se actualizan en una transacción.
Repetir un evento o recibir uno más antiguo no incrementa otra vez el contador ni
borra una entrega, apertura, clic o exclusión ya observados.

- **Aceptados** incluye los entregados: no se suman ambas cifras.
- **Aperturas y clics** cuentan destinatarios con al menos una señal registrada;
  no el número de veces que una persona leyó o pulsó. Pueden incluir actividad
  automática de clientes de correo. Cero significa ausencia de eventos observados.
- **Bajas de campaña** provienen del enlace firmado de esa campaña. Una baja
  manual sin ese contexto no se atribuye a una campaña por suposición.
- **Progreso** usa los destinatarios que quedan en cola, no la suma de estados
  históricos que pueden solaparse tras un rebote posterior.
- Los enlaces a la tienda incluyen `utm_source=email`, `utm_medium=email`, un
  `utm_campaign` opaco e idioma. Analítica web conserva sus controles de
  consentimiento. El centro Email no inventa ventas ni conversiones por apertura.

### Webhook firmado

`POST /api/email/webhook` valida el cuerpo original mediante firma Svix/HMAC,
identificador y timestamp; admite una tolerancia de cinco minutos y un cuerpo
acotado. Solo procesa tipos y metadatos reconocidos. La asociación se hace por
`providerId` guardado; no se confía en un email incluido en el payload para elegir
el destinatario a modificar.

El evento se guarda antes de procesarlo. Si llega antes de que la respuesta de
envío haya guardado `providerId`, la bandeja lo conserva y reintenta asociarlo.
Los eventos sin asociación no bloquean indefinidamente a los siguientes. La
bandeja tiene limpieza de registros vencidos; no es un archivo permanente de
cada payload del proveedor.

`RESEND_WEBHOOK_SECRET` es una variable nueva: es opcional para enviar, pero
obligatoria para que este endpoint acepte eventos. Si falta, responde 503. **La
configuración del webhook en Resend y su secreto de producción no se han realizado
como parte de estas pruebas; quedan como paso externo pendiente.**

### Consulta del último estado

El polling utiliza la consulta de Resend por identificador y lee `last_event`.
Requiere una clave con permiso de lectura; una clave que solo permita enviar
puede devolver 401/403. Esa condición se presenta en el estado del servicio.

**Consultar el último evento no reconstruye un historial completo.** Si entre dos
consultas hubo apertura y clic y solo se devuelve el clic, no se inventa la
apertura perdida. Los timestamps del polling representan la observación local
cuando no se recibe un timestamp de evento; no acreditan la hora exacta de
actividad de una persona. El webhook permite conservar eventos adicionales a
medida que llegan, condicionado a su configuración externa y al seguimiento que
el proveedor tenga activado.

El worker consulta una cantidad limitada de entregas por pasada y deja de
consultar registros antiguos tras siete días. «Comprobar entregas» también tiene
un lote acotado; una pulsación no acredita que se hayan revisado todos los
destinatarios de una campaña extensa.

Fuentes: [eventos firmados](../src/lib/emailProviderWebhook.ts),
[endpoint](../src/app/api/email/webhook/route.ts),
[métricas](../src/lib/emailCampaignMetrics.ts),
[consulta de estados](../src/lib/emailDelivery.ts).

## 9. Contrato de suscriptores y límites de lectura

```http
GET /api/admin/email/subscribers
  ?status=all|active|pending|unsubscribed|suppressed
  &locale=all|es|en
  &q=<inicio de email>
  &limit=25
  &cursor=<opaco>
```

`q` es un prefijo, no una búsqueda por cualquier parte de la dirección. El cliente
espera brevemente al escribir, reinicia la paginación al cambiar filtros y cancela
lecturas anteriores. `limit` admite entre 1 y 50. El cursor está cifrado,
autenticado, ligado a filtros y vence en una hora.

La respuesta contiene `rows`, `nextCursor`, `total`, `counts`, `activeByLocale`,
`countsComplete` y `scanned`. `total` y `counts` son globales, no el tamaño del
resultado filtrado. Para audiencia activa por idioma se usa `activeByLocale`;
`counts.es/en` incluye todos los estados.

Cada petición examina como máximo 1.000 documentos para filtrar sin excluir los
registros legacy. Puede devolver una página vacía y `nextCursor` cuando quedan
documentos por examinar; el cliente debe permitir continuar. No debe interpretar
esa página como prueba de que no existe ninguna coincidencia en la lista.

Los recuentos por estado/idioma son completos hasta 10.000 documentos. Si se supera
ese límite, `countsComplete=false`: los números son mínimos observados y se
muestran como parciales. `total` sigue usando un contador agregado. La revisión
de envío de la UI bloquea la confirmación si no dispone de un recuento completo;
para escalar por encima de ese umbral hace falta ampliar la estrategia de
recuentos, no etiquetar las cifras parciales como exactas.

```http
POST /api/admin/email/subscribers
{"action":"unsubscribe","id":"<subscriberId>"}
```

Esta es la única mutación administrativa de esa ruta. No admite crear, importar,
activar ni reactivar direcciones arbitrarias. La API es solo admin, aplica límites
de solicitudes, valida entradas y devuelve `private, no-store`.

## 10. Operación y comprobaciones externas pendientes

| Configuración | Uso y alcance |
| --- | --- |
| `RESEND_API_KEY` | Envío; la lectura de estados necesita permisos compatibles |
| `RESEND_FROM` | Remitente del dominio configurado; la marca visible se conserva en la plantilla |
| `RESEND_REPLY_TO` | Respuesta a comunicaciones sin pedido; los mensajes de pedido conservan su soporte específico |
| `UNSUBSCRIBE_SECRET` | Secreto recomendado para firmas; existe compatibilidad con la clave de proveedor anterior |
| `RESEND_WEBHOOK_SECRET` | Verifica el webhook nuevo; debe corresponder al endpoint configurado en Resend |
| `CRON_SECRET` | Autoriza `/api/cron/email-campaigns` |
| `NEXT_PUBLIC_SITE_URL` | Base canónica para enlaces de confirmación y baja |

`vercel.json` declara `/api/cron/email-campaigns` cada cinco minutos. El endpoint
exige `Authorization: Bearer <CRON_SECRET>`. Ese horario necesita un plan de
Vercel compatible; la presencia del archivo y del secreto no acredita que el
proveedor lo haya aceptado o que esté ejecutándose. `lastRunAt` muestra la última
ejecución observada del worker, que también puede venir de una acción manual.

`providerConfigured`, `webhookConfigured` y `cronConfigured` indican presencia de
configuración, no verificaciones externas. Antes de operar producción faltan las
comprobaciones correspondientes de dominio/remitente, permisos de lectura,
webhook, plan/horario, reglas desplegadas y ejecución de una preview aislada.
Configurar una preview con credenciales reales podría enviar correos: las
pruebas de desarrollo deben seguir usando proyectos y proveedores ficticios.

No se han enviado mensajes reales de prueba. Una verificación posterior de buzón
requiere un destinatario de prueba explícitamente autorizado y no debe hacerse
usando la lista de clientes. Ninguna verificación de DNS o aceptación del
proveedor garantiza una carpeta concreta del buzón.

La caducidad de confirmaciones se aplica en código. `deleteAfter` permite una
política TTL opcional en `newsletterConfirmations`; esa política externa no se
crea al añadir el campo. No borrar documentos de bajas para limpiar la lista:
su estado persistente protege los reintentos y preferencias de la persona.

## 11. Pruebas y escenarios cubiertos

| Suite | Escenarios |
| --- | --- |
| `newsletter.test.ts` | Legacy, estados, normalización, firmas antiguas/campaña, tokens, cursores privados, HTML escapado |
| `newsletterRoutes.test.ts` | GET sin mutación, POST explícito, fallo real de baja, respuesta genérica de alta persistida, permiso admin, rechazo de activación/importación |
| `newsletter.emulator.test.ts` | Altas/confirmaciones concurrentes, consentimiento único, conservación de fechas, caducidad, bajas persistentes, quejas, recuperación tras caída, arrendamientos y paginación dispersa |
| `emailCampaign.test.ts` | Validación de contenido, enlaces, estados e identidades |
| `emailCampaign.emulator.test.ts` | Más de 1.000 destinatarios, continuación de preparación, versiones, idiomas, corte de audiencia, bajas posteriores, pausa, cancelación, reintentos y permisos |
| `emailWebhook.test.ts` | Firma sobre cuerpo original, timestamp, formato y falsificaciones |
| `emailProviderEvents.emulator.test.ts` | Evento anterior al `providerId`, replay, concurrencia, observaciones antiguas, exclusión persistente y limpieza de bandeja |
| `emailFirestoreRules.emulator.test.ts` | Denegación del acceso directo a destinatarios, tokens, cuerpos y estado interno para distintos roles |
| `emailDates.test.ts` | Zona de Nueva York, fechas imposibles y horas omitidas/repetidas por cambio de horario |
| `emailWorkspaceUI.test.tsx` | Borradores ES/EN, vista previa aislada, revisión final, conteos no disponibles, recuperación de respuestas inciertas, paginación y confirmación de baja |

Los tests de newsletter verificaron también que una caída después de persistir la
entrega y antes de reconocer el outbox no crea una segunda entrega al recuperarse.
Los tests de integración requieren emulador; aparecer como omitidos sin él no
significa haber superado esa verificación.

Ejemplo de ejecución local con un emulador de Firestore ya iniciado y un proyecto
`demo-*`, sin credenciales de producción:

```bash
npx vitest run src/lib/__tests__/newsletter.test.ts src/lib/__tests__/newsletterRoutes.test.ts src/lib/__tests__/emailDates.test.ts
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx vitest run --testTimeout=20000 src/lib/__tests__/newsletter.emulator.test.ts src/lib/__tests__/emailCampaign.emulator.test.ts
npm run typecheck
npm run lint
```

Consultar también [Desarrollo y publicación](development.md) para aislamiento,
emuladores y validación de previews. Las pruebas de reglas utilizan su propio
proyecto y configuración; no apuntarlas a la base de producción.

## Motivo de cancelación

Al cancelar manualmente desde el panel, el administrador debe escribir un motivo
para el cliente (1–500 caracteres). Puede partir de una sugerencia en el idioma
del pedido y editarla antes de confirmar. Este texto es distinto de las notas
internas: se guarda como `cancellationReason`, se muestra en el historial del
pedido y se incluye, escapado como texto, en el email de cancelación ES/EN.

En pedidos pagados, el motivo se reserva con la operación de reembolso y se
conserva en los reintentos. El motivo definitivo, la cancelación y la devolución
de inventario se guardan juntos. Los pedidos sin email muestran un aviso para
contactar al cliente por otro medio; las cancelaciones históricas sin motivo y
los avisos de caducidad automática conservan su comportamiento.

