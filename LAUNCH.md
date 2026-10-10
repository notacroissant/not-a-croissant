# 🚀 Checklist de lanzamiento — Not a Croissant

Guía para pasar de pruebas a **producción real** (cobrar de verdad). Casi todo se hace desde el
móvil, en las consolas web de Firebase, Stripe, Vercel y Resend. Marcá cada punto cuando lo tengas.

> Regla de oro: **primero probá todo el flujo en modo test**, y recién cuando funcione, cambiá a las
> claves *live*. El día que pongas Stripe en live, ya estás cobrando dinero real.

---

## 1. Stripe — pagos con tarjeta

- [ ] Activá tu cuenta de Stripe (datos del negocio, cuenta bancaria para los payouts).
- [ ] En **Developers → API keys**, copiá las claves **live** (empiezan con `pk_live_` y `sk_live_`).
- [ ] En Vercel actualizá:
  - `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` = `pk_live_...`
  - `STRIPE_SECRET_KEY` = `sk_live_...`
- [ ] Configurá el **webhook** en **Developers → Webhooks → Add endpoint**:
  - URL: `https://TU-DOMINIO/api/stripe-webhook`
  - Eventos de pago: `payment_intent.succeeded` y `payment_intent.payment_failed`.
  - Eventos de **factura** (para cobrar a mayoristas desde el panel):
    `invoice.paid`, `invoice.payment_failed`, `invoice.finalized`, `invoice.sent`,
    `invoice.voided`, `invoice.marked_uncollectible`.
    Sin estos la factura sale igual, pero el pedido no se marcaría pagado solo:
    tendrías que entrar a Stripe a mirar quién pagó, que es justo lo que el
    botón de facturar viene a quitarte.
  - Copiá el **Signing secret** (`whsec_...`) → Vercel `STRIPE_WEBHOOK_SECRET`.
- [ ] **Facturas** (sólo si le vas a facturar a mayoristas): en
  **Settings → Billing → Invoices**, revisá qué **métodos de pago** aceptás.
  Lo que pongas ahí es lo que verá el cliente — la aplicación no los fija, usa
  los tuyos. Para facturas grandes, la transferencia bancaria (ACH) te sale
  mucho más barata que la tarjeta: en una de $500, ~$4 contra ~$14.80.
  El **plazo de pago** se pone en el panel: Catálogo → Ajustes del negocio.
- [ ] Hacé una compra real de prueba (un pickup barato) con una tarjeta tuya y verificá que:
  - El pago aparece en Stripe.
  - El pedido pasa a **pagado** en el panel de admin.

## 2. Firebase — reglas de seguridad (¡importante!)

Las reglas viven en este repo (`firestore.rules` y `storage.rules`), pero **un archivo escrito y no
publicado no protege nada**. Hay dos formas de publicarlas; con la automática te olvidás para siempre.

### 2a. Automático (recomendado, se configura una sola vez)
Hay un workflow (`.github/workflows/firebase-rules.yml`) que publica las reglas y los índices en cada
push a `main` que las toque. Necesita dos secretos en GitHub:

- [ ] En **Firebase → ⚙️ Configuración del proyecto → Cuentas de servicio → Generar nueva clave
      privada**: se baja un archivo `.json`.
- [ ] En **GitHub → Settings → Secrets and variables → Actions → New repository secret**:
  - `FIREBASE_SERVICE_ACCOUNT` = **todo el contenido** del `.json` (abrilo con un editor de texto y
    pegá tal cual, con las llaves incluidas).
  - `FIREBASE_PROJECT_ID` = el ID del proyecto (está en la misma pantalla de configuración).
- [ ] **Los tres roles.** La cuenta de servicio que genera Firebase sirve para leer y escribir datos,
      pero **no trae permiso para publicar reglas**. Sin esto el workflow falla con un `403 — The
      caller does not have permission`, que no es un error de los archivos de reglas sino de la
      cuenta. Se arregla una vez en **Google Cloud Console → IAM y administración → IAM**: buscá
      `firebase-adminsdk-…@…gserviceaccount.com`, tocá el lápiz de editar, y con **Agregar otro rol**
      cargá estos cuatro:
  - **Administrador de reglas de Firebase** (`roles/firebaserules.admin`) — publicar las reglas.
  - **Administrador de índices de Cloud Datastore** (`roles/datastore.indexAdmin`) — publicar los
    índices de Firestore.
  - **Consumidor de Uso de Servicios** (`roles/serviceusage.serviceUsageConsumer`) — antes de subir
    las reglas de Storage, `firebase-tools` pregunta si esa API está encendida, y hasta para
    preguntar hace falta permiso.
  - **Administrador de Firebase Storage** (`roles/firebasestorage.admin`) — encontrar el bucket de
    Storage y publicarle las reglas. Sin este el despliegue muere en
    `Permission 'firebasestorage.defaultBucket.get' denied`.

  > Son tres roles concretos y no **Firebase Admin**, que los cubriría todos de una: esta llave vive
  > en GitHub, y una llave guardada fuera del proyecto tiene que poder hacer exactamente su trabajo y
  > nada más. Con Firebase Admin, quien la consiguiera se llevaría el proyecto entero.
- [ ] Listo. Para probarlo sin esperar un cambio: **Actions → Publicar reglas de Firebase → Run
      workflow**. Si falta alguno de los dos secretos, el workflow **falla en rojo** y te dice cuál.
      Antes avisaba y terminaba en verde, y así estuvo semanas figurando como si publicara sin
      publicar nada: un despliegue de seguridad que no ocurrió no puede parecerse a uno que sí.
- [ ] Firestore y Storage se publican en pasos separados, y Firestore va primero, a propósito: si
      Storage falla por lo del permiso, las reglas que protegen pedidos, clientes y cuentas ya
      quedaron publicadas igual. Un rojo en ese job puede significar "faltó Storage", no "no se
      publicó nada" — el mensaje del error te dice cuál de las dos cosas fue.

> La clave de servicio es una llave del proyecto: no la mandes por WhatsApp ni la subas al repo.
> Si se te escapa, borrala desde esa misma pantalla de Firebase y generá otra.

### 2b. A mano (si no querés configurar lo de arriba)
- [ ] **Firestore → Rules**: pegá el contenido de `firestore.rules` y **Publicá**.
- [ ] **Storage → Rules**: pegá el contenido de `storage.rules` y **Publicá**.

### Y en los dos casos
- [ ] Confirmá que **Storage está habilitado** (necesario para los comprobantes de Zelle y las fotos
      de productos).
- [ ] Apenas publiques, **subí una foto de producto desde el panel**. Es la prueba de que la regla que
      mira el rol funciona; si algo está mal, se nota ahí y no un mes después.
- [ ] En **Authentication → Settings → Authorized domains**, agregá tu dominio de producción
      (`notacroissant.com` y el de Vercel).
- [ ] Verificá los métodos de login que uses (Email, Google, Apple) estén habilitados.

## 2c. Que la dirección de un delivery sea la de verdad

Cuando alguien pide a domicilio, la dirección se comprueba **contra Google desde el
servidor** antes de guardar el pedido. Lo que se guarda es lo que contesta Google —la
calle, la ciudad, el código postal y las coordenadas—, no lo que venía escrito en la
petición.

Y se exige que sea **exacta**, no sólo encontrada: Google casi siempre devuelve algo, y
una calle sin número resuelve al centro de la cuadra. Si no llega a un portal concreto,
el pedido se rechaza con el motivo (falta el número, falta el código postal, la
encontró sólo parecida…) para que el cliente lo arregle antes de pagar.

- [ ] En **Google Cloud → APIs y servicios → Credenciales → Crear clave de API**, crea
      una clave **nueva**, distinta de la del mapa.
- [ ] Restríngela **por API** a *Geocoding API* (no por dominio: esta se usa desde el
      servidor, donde no hay dominio que valga).
- [ ] Habilita la **Geocoding API** en ese proyecto si no lo está.
- [ ] En Vercel, añade `GOOGLE_MAPS_SERVER_KEY` con esa clave.

> Sin la clave, la comprobación queda **apagada** y todo sigue funcionando como antes:
> se guarda la dirección tal como la escriba el cliente. Es a propósito — una tienda no
> puede dejar de vender porque se acabe una cuota de Google.

En los **pedidos manuales** la dirección también se normaliza, pero ahí **no se rechaza
nada**: tú cargas pedidos con datos que Google no tiene (un edificio sin número, un
local por su nombre), y ahí sabes más que el mapa. Lo que sí ganan es coordenadas —
hasta ahora los pedidos manuales se guardaban sin ellas y el repartidor no tenía punto
en el mapa para ninguno.

## 3. Zelle

- [ ] En el panel de admin → **Config del negocio**, cargá el **destinatario de Zelle** (email o
      teléfono) y el **nombre** que verá el cliente.
- [ ] Probá el flujo: hacé un pedido con Zelle, subí un comprobante y verificá que llega a la cola de
      **Pagos** del admin para aprobarlo.

## 4. Resend — emails

- [ ] Verificá tu **dominio** en Resend (Domains → Add domain → cargá los registros DNS).
- [ ] En Vercel poné `RESEND_FROM` con un remitente de tu dominio verificado, p. ej.
      `Not a Croissant <hola@notacroissant.com>`.
  - Para pruebas rápidas podés usar `onboarding@resend.dev`, pero **no** para producción.
- [ ] `RESEND_API_KEY` cargada en Vercel.
- [ ] Hacé un pedido de prueba y confirmá que llegan: email al cliente + email al obrador.

### Que no caigan en Spam ni en la pestaña "Promociones"

El nombre del remitente ya no depende de la variable: el código siempre manda
**Not a Croissant**, use lo que use `RESEND_FROM` (por eso antes salía otro nombre).
Cada mail lleva además su versión en texto plano y un `Reply-To` de verdad, y los
anuncios llevan el "cancelar suscripción" de un clic que Gmail premia.

**Lo que falta es DNS, y sin eso lo demás no alcanza.** En Resend → *Domains* →
`notacroissant.com` te da tres registros para cargar donde tengas el dominio:

- [ ] **SPF** (un `TXT` en la raíz) — dice qué servidores pueden mandar como vos.
- [ ] **DKIM** (un `TXT`, a veces `CNAME`) — firma cada mail para que no se pueda falsificar.
- [ ] **DMARC** — un `TXT` en `_dmarc.notacroissant.com` con
      `v=DMARC1; p=none; rua=mailto:hola@notacroissant.com`. Arrancá en `p=none`
      (solo observa); cuando veas que todo pasa, subilo a `p=quarantine`.
- [ ] Esperá a que Resend los marque **Verified** (suele ser menos de una hora).
- [ ] `RESEND_REPLY_TO` (opcional) — a dónde contestan los clientes. Si no la
      ponés se usa el primer email de `ADMIN_EMAILS`.

Después de eso: mandate un pedido de prueba **a un Gmail** y fijate que caiga en
*Principal*. Si sigue cayendo en *Promociones*, abrí el mail → los tres puntitos →
"Mostrar original" y mirá que `SPF`, `DKIM` y `DMARC` digan **PASS**.

> Ojo: el **anuncio** a suscriptores *sí* corresponde que vaya a Promociones — es
> publicidad. Lo que tiene que llegar a Principal son los mails de pedido.

## 5. Notificaciones push (opcional pero recomendado)

- [ ] En Firebase **Project Settings → Cloud Messaging**, generá/copiá la **Web Push certificate
      (VAPID key)** → Vercel `NEXT_PUBLIC_FIREBASE_VAPID_KEY`.
- [ ] Desde el móvil, **instalá la web como PWA** (Compartir → Añadir a inicio) — en iPhone las push
      solo funcionan con la app agregada a la pantalla de inicio.
- [ ] Activá las notificaciones en el panel de admin y hacé un pedido de prueba para ver que llega.

## 6. Variables de entorno en Vercel (repaso)

Confirmá que estén todas en **Production**:

```
NEXT_PUBLIC_SITE_URL                     (tu dominio, ej. notacroissant.com)
NEXT_PUBLIC_FIREBASE_*                    (config del proyecto Firebase)
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN          (notacroissant.com si usás el proxy de auth)
FIREBASE_ADMIN_PROJECT_ID / _CLIENT_EMAIL / _PRIVATE_KEY
ADMIN_EMAILS                             (tu email de admin, separados por coma)
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY / STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET
RESEND_API_KEY / RESEND_FROM
NEXT_PUBLIC_ZELLE_RECIPIENT / NEXT_PUBLIC_ZELLE_NAME
NEXT_PUBLIC_FIREBASE_VAPID_KEY            (si usás push)
NEXT_PUBLIC_LIVE_TRACKING=false          (mapa en vivo oculto por ahora)
CRON_SECRET                              (texto largo al azar; habilita la limpieza diaria de pedidos abandonados)
```

> **Limpieza automática:** con `CRON_SECRET` seteada, Vercel corre una vez al día
> `/api/cron/cleanup-orders` (definido en `vercel.json`) y cancela los pedidos de **pickup** sin pagar y
> abandonados hace más de 48h (no toca pagados, delivery, ni los que subieron comprobante). Sin
> `CRON_SECRET`, la limpieza no corre (queda deshabilitada de forma segura).

## 7. Config del negocio (panel de admin)

- [ ] **Puntos de retiro** (pickup) cargados.
- [ ] **Capacidad diaria** (`maxDozensPerDay`) fijada si querés limitar cuántas docenas por día.
- [ ] **Catálogo**: precios y disponibilidad de cada producto revisados.
- [ ] **Pre-pedidos abiertos** en el estado que quieras para el día del lanzamiento.

## 8. Legales

- [ ] Revisá **Términos** (`/terms`), **Privacidad** (`/privacy`) y **Reembolsos** (`/refunds`).
- [ ] Ajustá el email de contacto (`hola@notacroissant.com`) al que uses de verdad.
- [ ] Idealmente, que un profesional revise los textos antes de considerarlos definitivos.

## 8.5 Analytics, backups y monitoreo (automáticos, casi sin config)

- [ ] **Analytics**: en Vercel → tu proyecto → pestaña **Analytics** → **Enable**. Con eso empezás a
      ver visitas y páginas más vistas (el código ya está integrado).
- [ ] **Backups**: corren todas las noches junto con la limpieza. Guardan documentos del negocio y
      sus subcolecciones en Storage → `backups/`, con retención de 30 días. Requieren `CRON_SECRET`
      y acceso al bucket configurado. El servidor vuelve a descargar el archivo y comprueba su
      formato y SHA-256 antes de registrar el éxito. Revisa la fecha, el número de documentos y el
      estado en **Negocio → Copias de seguridad**; que exista un archivo no demuestra que sea válido.
      Las cuentas de Firebase Auth y los archivos de imágenes necesitan respaldos propios. El
      formato excluye datos transitorios (`rateLimits`, `adminPushTokens`, `systemHealth`, `socioEvidence`)
      y admite hasta 25.000 documentos / 50 MiB; superar un límite hace fallar la copia.
      Para comprobar además que los documentos se pueden recuperar, usa el
      [ensayo de restauración aislado](scripts/README-backup-verification.md). El panel registra qué
      copia superó ese ensayo; las copias posteriores no heredan esa comprobación.
- [ ] **Avisos de error**: si algo crítico falla en el servidor (ej. un pago que no se pudo registrar),
      te llega un email automático a `ADMIN_EMAILS` (máx. 5 por hora). No hay nada que configurar.
- [ ] **Suscripción semanal y referidos**: ya activos, sin config. Los lunes se crean los pedidos de
      los suscriptos (con `CRON_SECRET`); los códigos de referidos aparecen en "Mi cuenta" de cada cliente.

## 9. Prueba de humo final (end-to-end)

Hacé estos dos pedidos reales de punta a punta antes de anunciar:

1. **Pickup con tarjeta:** ordenar → pagar → ver pagado en admin → avanzar estados → completado.
2. **Delivery con Zelle:** reservar (sin cobro) → confirmar fecha desde admin → llega email con el
   link de pago → pagar/subir comprobante → aprobar en admin → completar.

- [ ] Los números de pedido se ven aleatorios y únicos (`NAC-XXXXXX`).
- [ ] Los emails llegan en cada paso.
- [ ] El login funciona en iPhone (popup) y en escritorio.

---

Cuando todo esto esté marcado, **estás listo para vender de verdad**. 🥐

## Leer el monto de los comprobantes de Zelle (opcional)

Al adjuntar la captura de un Zelle, la aplicación puede leer el monto y avisar
si no coincide con el pedido. **Avisa, no decide**: nunca marca nada como
pagado, porque una captura se edita en treinta segundos y lo único que confirma
un Zelle sigue siendo la cuenta de Zelle.

No hace falta ninguna llave nueva: usa la misma cuenta de servicio con la que la
aplicación ya habla con Firebase. Sólo hay que activar la API, una vez:

1. Consola de Google Cloud → el proyecto de la tienda → **APIs y servicios** →
   **Habilitar APIs** → busca **Cloud Vision API** → Habilitar.
2. Ya está. El primer comprobante que adjuntes lo leerá.

Cuesta 0 hasta 1000 imágenes al mes; por encima, unos $1.50 por cada 1000.

Si NO la activas, no se rompe nada: el comprobante se guarda igual y el pedido
queda con el aviso "sin revisar". En el registro del servidor aparece un
`[vision]` con el motivo (la primera vez, casi siempre un 403 = API sin activar).

Para apagarlo del todo, en Vercel: `VISION_OCR=off`.

## Las entregas en tu Google Calendar (opcional)

Cada pedido **a domicilio** aparece como un evento en tu calendario, con la
dirección, el teléfono, lo que lleva y si hay que cobrar al entregar. Si mueves
la fecha, el evento se mueve; si cancelas el pedido, el evento desaparece.

Sólo las entregas a domicilio: un pedido de retiro no es una cita, y meterlo
llenaría el calendario de eventos que no obligan a nada.

**Los eventos son de día completo**, porque un pedido tiene fecha pero no hora
— no existe en ningún sitio de la aplicación. Inventar un "9:00" pondría en el
calendario una hora que nadie acordó.

Sin llave nueva: escribe con la misma cuenta de servicio que ya usas. Se hace
una vez:

0. **Elige en qué calendario.** No tiene por qué ser el principal, y de hecho
   conviene que no lo sea: las entregas son del negocio y en un calendario
   aparte se pueden apagar, compartir con quien reparte o borrar enteras sin
   tocar nada tuyo. Si todavía no existe, en Google Calendar → *Otros
   calendarios* → **+** → *Crear un calendario nuevo*.
1. **Comparte ESE calendario con la cuenta de servicio.** En Google Calendar,
   en la lista de la izquierda, los tres puntos **del calendario que elegiste**
   → *Configuración y uso compartido* → *Compartir con determinadas personas* →
   **Añadir**. Pega el email de la cuenta de servicio (el mismo de
   `FIREBASE_ADMIN_CLIENT_EMAIL`, algo como `...@....iam.gserviceaccount.com`)
   y dale **"Hacer cambios en los eventos"**.
2. **En Vercel**, añade la variable `GOOGLE_CALENDAR_ID` con el ID del
   calendario. Está en esa misma pantalla, más abajo, en *Integrar el
   calendario* → *ID del calendario*. Cómo se ve según cuál sea:
   - Un calendario **aparte**: una cadena larga que acaba en
     `@group.calendar.google.com`. Cópiala entera, tal cual.
   - Tu calendario **principal**: es tu propio email.

   El nombre que le pusiste al calendario NO sirve: hay que copiar el ID.

### Si tu correo es de Google Workspace

Con un dominio propio (`@notacroissant.com`), Google trata a la cuenta de servicio como
**alguien de fuera de la organización**, y el Admin decide hasta dónde puede llegar
alguien de fuera. El síntoma es claro: en la pantalla de compartir el calendario, las
tres opciones de **«Realizar cambios…»** salen **en gris** y no se pueden elegir.

Y aquí está la trampa: **los dos ajustes están en páginas distintas**, y el que hace
falta no es el que se encuentra primero.

- **Calendarios principales** → *Calendar → **Configuración de uso compartido***. Esta
  es la que sale al buscar, y su propio subtítulo lo dice: «políticas de uso compartido
  globales para los calendarios **principales** de los usuarios».
- **Calendarios secundarios** → *Calendar → **Configuración general*** → «Opciones de
  uso compartido externo para calendarios secundarios».

Un calendario aparte —que es el que conviene usar para las entregas— es **secundario**,
así que el que hay que cambiar es el de *Configuración general*. Ponlo en *«Compartir
toda la información y permitir que los usuarios externos cambien los calendarios»*.

Si el Admin se resiste, hay una salida: usar un calendario de una cuenta **personal** de
Gmail en vez de una del dominio. Ahí no hay política de organización que valga y basta
con compartirlo.

Google dice que tarda «unos minutos»; en la práctica puede tardar bastante más. El botón
de probar (abajo) sirve para saber cuándo ya está.

**Para saber si quedó bien**, no hace falta hacer un pedido de prueba: en el panel,
**Ajustes → Negocio → Calendario de entregas → «Probar el calendario»**. Escribe un
evento de verdad en el día de hoy y te dice en castellano qué pasó — y si falló, si
fue el identificador, el permiso o Google. El evento se queda puesto a propósito
(para poder verlo con los propios ojos) y se quita con el botón de al lado.

Ojo con el fallo que más despista: cuando el calendario **no está compartido** con la
cuenta de servicio, Google responde **404 — no encontrado**, exactamente igual que si
el identificador estuviera mal. No distingue entre "no existe" y "no lo puedes ver",
así que ante un 404 hay que comprobar las dos cosas.

Si no lo configuras, no se rompe nada: sin `GOOGLE_CALENDAR_ID` la función está
apagada y los pedidos funcionan igual. Si algo falla, en el registro del
servidor aparece un `[gcal]` con el motivo — y el pedido se crea igual: un
pedido nunca se cae porque el calendario falle.
