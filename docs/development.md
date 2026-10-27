# Desarrollo, pruebas y publicación

## Requisitos y entorno local

- Node.js **24.x**, según `package.json` y CI.
- npm y el `package-lock.json` del repositorio.
- Java 21 para las pruebas con emuladores de Firebase.
- Un proyecto Firebase de desarrollo y credenciales Stripe de prueba si se va a
  recorrer una compra completa.

```bash
git clone https://github.com/notacroissant/not-a-croissant.git
cd not-a-croissant
npm ci
cp .env.local.example .env.local
npm run dev
```

Editar `.env.local` antes de probar funcionalidades que usan servicios. No subirlo
a Git. No usar un proyecto Firebase de producción como base de datos de desarrollo.
Las pruebas automatizadas usan mocks o emuladores; el navegador de la aplicación
no se conecta automáticamente a esos emuladores con la configuración actual.
Para probar la UI integrada, configurar un proyecto de desarrollo separado.

`npm run seed` inicializa el contador de pedidos si no existe; **no** siembra
productos ni es necesario ejecutarlo en cada instalación. Antes de usarlo, verificar
el proyecto destino. El catálogo base está en `src/lib/catalog.ts`.

## Configuración por servicio

El ejemplo contiene nombres y valores de prueba. Los valores reales y los permisos
de cada integración se gestionan en su consola.

| Grupo | Variables / configuración | Necesario para |
| --- | --- | --- |
| Firebase cliente | `NEXT_PUBLIC_FIREBASE_*` | Sesión y lecturas del navegador |
| Firebase servidor | `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY` | APIs y transacciones |
| Storage | Bucket del proyecto y reglas; override servidor `FIREBASE_STORAGE_BUCKET` si se usa | Comprobantes y fotos |
| Roles iniciales | `ADMIN_EMAILS`, `DRIVER_EMAILS` | Bootstrap de roles al iniciar sesión; equipo en el panel |
| Stripe | `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET` | Tarjeta, facturas y webhook |
| Zelle | Configuración del negocio; defaults `NEXT_PUBLIC_ZELLE_RECIPIENT`, `NEXT_PUBLIC_ZELLE_NAME` | Instrucciones de transferencia |
| Email | `RESEND_API_KEY`, `RESEND_FROM`, `RESEND_REPLY_TO`, `UNSUBSCRIBE_SECRET`, `RESEND_WEBHOOK_SECRET` | Correos, bajas y eventos firmados del proveedor |
| Twilio común | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | APIs y validación de firmas |
| WhatsApp | `TWILIO_WHATSAPP_FROM`, `TWILIO_WHATSAPP_ENABLED` | Bandeja y respuesta |
| Avisos WhatsApp | `TWILIO_WHATSAPP_ORDERS_ENABLED`, `TWILIO_WHATSAPP_ORDERS_ACTIVATED_AT` y plantillas configuradas | Automatización de pedidos |
| SMS | `TWILIO_SMS_ENABLED`, `TWILIO_MESSAGING_SERVICE_SID`, `TWILIO_BRAND_REGISTRATION_SID` | Avisos SMS autorizados |
| Push | `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`; FCM `NEXT_PUBLIC_FIREBASE_VAPID_KEY` | Notificaciones al equipo |
| Mapas | `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, `GOOGLE_MAPS_SERVER_KEY` | Autocompletado y comprobación de direcciones |
| Calendario | `GOOGLE_CALENDAR_ID` y acceso de la cuenta de servicio | Sincronización de calendario |
| Programación y copias | `CRON_SECRET`, opcional `FIREBASE_BACKUP_BUCKET` | Cron y almacenamiento privado de copias |
| URL canónica | `NEXT_PUBLIC_SITE_URL` | Enlaces, callbacks y documentos públicos |

`NEXT_PUBLIC_*` se incluye en el código del navegador; nunca colocar una clave
privada bajo ese prefijo. Reiniciar el servidor después de cambiar variables.
Los avisos automáticos tienen sus propias condiciones de entorno y consentimiento.
Una preview con credenciales reales puede acceder a datos y servicios reales:
configurar valores de prueba por entorno, sin copiar Production indiscriminadamente.

Para inventariar variables al incorporar una integración:

```bash
rg 'process\.env\.' src scripts
```

Para WhatsApp/SMS, lectura de facturas, push y recuperación, consultar también los
documentos específicos enlazados en [HANDOFF](../HANDOFF.md). Tener una variable
rellena no demuestra aprobación, permisos ni entrega por parte del proveedor.

### Firebase y autenticación

Habilitar Auth y Storage en el proyecto de desarrollo, configurar los proveedores
de inicio de sesión utilizados y sus dominios autorizados. Las reglas locales no
se publican al desplegar Next.js. Los secretos, permisos y errores del workflow de
reglas están documentados en [LAUNCH, sección 2a](../LAUNCH.md#2a-publicación-de-reglas-de-firebase).
Verificar el proyecto destino antes de cualquier publicación.

### Correo

Configurar el dominio y los registros DNS que indique Resend para ese dominio,
un `RESEND_FROM` verificado y un `RESEND_REPLY_TO` atendido por el negocio. No
copiar registros DNS de ejemplo como si fueran los de la cuenta. La aprobación
del dominio y la entrega de un mensaje son comprobaciones diferentes; ni una
respuesta de envío aceptado ni la configuración DNS garantizan una pestaña
concreta de la bandeja del destinatario.

La guía de [Email: campañas, suscriptores y entregas](email-system.md) describe
las confirmaciones, bajas, colas, métricas y comprobaciones pendientes de cada
entorno. `RESEND_WEBHOOK_SECRET` es opcional para enviar, pero necesario para
aceptar eventos firmados en `/api/email/webhook`; el webhook y su secreto deben
configurarse en Resend y en el entorno correspondiente.

### Calendario, mapas y lectura de comprobantes

- Calendario: habilitar el servicio necesario y compartir el calendario de entregas
  con la cuenta de servicio indicada por `FIREBASE_ADMIN_CLIENT_EMAIL`, con permiso
  para editar eventos. `GOOGLE_CALENDAR_ID` es el ID, no el nombre visible. Si la
  organización restringe ese acceso, solicitarlo al administrador. Un `404` puede
  deberse a un ID incorrecto o a falta de acceso. El botón de prueba del panel crea
  un evento real: usar un calendario de pruebas o coordinar su ejecución y borrado.
- Mapas: separar la clave de navegador de `GOOGLE_MAPS_SERVER_KEY`, utilizada por el
  servidor para Geocoding. Configurar las APIs y restricciones correspondientes
  en el proyecto; comprobar direcciones con fixtures y revisar `src/lib/direccionServer.ts`
  antes de cambiar el comportamiento ante errores del proveedor.
- Comprobantes Zelle: la lectura opcional usa Cloud Vision y la cuenta de servicio
  del servidor. Comprobar API y permisos en el proyecto. `VISION_OCR=off` desactiva
  la lectura; la subida y la revisión del comprobante son pasos separados. La
  extracción del importe no confirma por sí sola que el dinero haya llegado.

## Pruebas

### Comprobaciones habituales

```bash
npm run lint
npm run typecheck
npm test
npm run build
# O todas las comprobaciones anteriores: npm run verify
```

`npm run test:watch` ejecuta Vitest en modo interactivo. Para un área concreta:

```bash
npx vitest run src/lib/__tests__/checkoutPrefill.test.tsx
npx vitest run src/lib/__tests__/panelInteraction.test.ts
```

El proyecto no configura actualmente una tarea independiente de ESLint.
La comprobación estática disponible es `npm run typecheck`; no sustituye
una revisión de accesibilidad, efectos o comportamiento.

### Integración con emuladores

Estos comandos reproducen el job `reservation-integration` de CI, sin credenciales
de producción. El wrapper proporciona las variables de conexión a cada emulador.

```bash
npx --yes firebase-tools@13.35.1 emulators:exec --only firestore --project demo-nac-ci --config firebase.test.json "npx vitest run --testTimeout=20000 .emulator.test.ts"
npx --yes firebase-tools@13.35.1 emulators:exec --only storage --project demo-nac-storage --config firebase.storage-test.json "npx vitest run --testTimeout=20000 src/lib/__tests__/zelleStorage.emulator.test.ts"
```

Un test de emulador omitido al ejecutar `npm test` sin emulador **no es una prueba
de integración superada**. Revisar ambos jobs de CI. El workflow adicional de envases
es `.github/workflows/packaging-tests.yml`.

### Validación manual según el cambio

- Compra: ES/EN, invitado/sesión, cantidades, fecha, delivery pendiente, tarjeta test,
  Zelle con archivos ficticios, error y reintento.
- Panel: rol afectado, permisos, navegación, edición, cierre/reapertura de hojas y
  conservación de datos del formulario.
- Móvil: 320–390 px, escritorio, scroll, teclado, foco y controles alcanzables.
- WhatsApp: hilo nuevo y existente, contacto/pedido, ventana de respuesta, borrador,
  estados y errores con fixtures o destinatarios de prueba autorizados.
- Suscripción: pausa, omitir/restaurar, pedido previo impagado y generación duplicada,
  mediante emulador.

No usar clientes reales ni enviar mensajes, generar pedidos o ejecutar cobros
reales como comprobación técnica rutinaria. Una prueba comercial real requiere
coordinación del propietario y un destinatario explícito.

## Stripe local

En un entorno de desarrollo con claves test:

```bash
stripe listen --forward-to localhost:3000/api/stripe-webhook
```

Guardar el signing secret que proporciona la CLI en la configuración local.
La lista de eventos admitidos está en el switch de
`src/app/api/stripe-webhook/route.ts`: incluye PaymentIntent y los eventos de
invoice. Verificar el importe, moneda y vínculo del pedido; una vuelta del navegador
a confirmación no es por sí sola evidencia de pago.

## Publicar un cambio

1. Crear una rama desde `main` actualizado y mantener el cambio acotado.
2. Abrir una PR que explique problema, comportamiento resultante y validación.
3. Esperar CI del **último commit**: auditoría, lint, tipos, tests, build e integración.
   Revisar errores, no aceptar checks de un commit anterior.
4. Comprobar la preview y el flujo afectado con datos de prueba cuando aplique.
5. Revisar permisos y variables del entorno. Si cambian reglas o índices, revisar
   también `.github/workflows/firebase-rules.yml` y sus verificaciones.
6. Integrar la PR en `main`. La integración Git de Vercel prepara una versión de
   producción, **sin asignarle automáticamente los dominios**. Mantener
   `autoAssignCustomDomains: false` en `not-a-croissant-app`.
7. Esperar de nuevo CI y Packaging integration del SHA de `main` resultante.
   Con GitHub CLI autenticada: `npm run release:check -- <SHA-completo>`.
   El comando es de lectura: rechaza runs antiguos, incompletos, fallidos,
   cancelados, de PR/otra rama, jobs omitidos y cambios de `main` durante la lectura.
8. Comprobar que el despliegue **Production**, `READY`, de
   `not-a-croissant-app` corresponde exactamente a ese SHA. Probar su URL de staging
   sin generar cobros, pedidos ni comunicaciones reales. Promover expresamente
   ese despliegue mediante el panel o conector de Vercel cuando todo pase.
9. Verificar los alias `notacroissant.com` y `www.notacroissant.com`, las rutas
   afectadas y los logs. Confirmar que la asignación automática de dominios sigue
   desactivada; algunas operaciones de promoción pueden volver a activarla.
10. Registrar PR, SHA, resultado de checks y límites de lo probado en la entrega.

La promoción sigue siendo manual: este repositorio privado no dispone de protección
de rama en su plan actual. El control de Vercel evita que un push publique antes de
las pruebas, pero no es una política de acceso contra un administrador que cambie
la configuración. Si se habilitan checks nativos de despliegue o protección de
rama, exigir los mismos trabajos y conservar la comprobación del SHA.

Un despliegue de Vercel no publica reglas o índices de Firebase. El workflow
correspondiente los gestiona por separado y necesita los accesos configurados.
No cambiar reglas para resolver un fallo visual.

## Si hay que revertir

Identificar primero el commit y despliegue anterior que funcionaba. Preferir una
reversión mediante PR si el fallo permite seguir el flujo normal. Para una
incidencia urgente, usar el mecanismo de rollback del proyecto y comprobar después
los aliases y que la asignación automática de dominios continúa desactivada.

Revertir frontend/servidor no revierte documentos, cobros, mensajes ni cambios de
reglas. No restaurar una copia de datos para deshacer una corrección de UI.
Para recuperación de datos, seguir [el procedimiento específico](operational-recovery.md).

## Comprobación de entrega a otro desarrollador

El relevo está preparado cuando puede instalar desde cero, entender las reglas,
encontrar el módulo de una función, ejecutar las pruebas, probar en un entorno
aislado y explicar cómo publicar o revertir sin afectar datos ajenos.

## Lint y transporte de copias

`npm run lint` usa ESLint 10 con plugins compatibles de TypeScript, Hooks y Next.js.
Falla ante errores o avisos. Comprueba las reglas de hooks y sus dependencias; la
aplicación no utiliza React Compiler y este cambio no activa sus reglas de migración.
Los mocks parciales de SDK en tests admiten `any`; el código de aplicación no.
Las excepciones locales explican el caso concreto (por ejemplo, rechazar caracteres
de control en entradas del usuario o no conservar causas con datos privados).

`npm ci` aplica `patches/teeny-request+11.0.1.patch` mediante un script Node sin
dependencias adicionales. Comprueba versión y SHA-256 antes y después: una versión
o fuente distinta detiene la instalación para exigir revisión.
La corrección evita dos pipelines superpuestos sobre el mismo stream de descarga de
Cloud Storage. Conserva cancelación, propagación de errores y CRC32C, sin elevar el
límite de listeners ni ocultar avisos. Referencia upstream:
https://github.com/googleapis/google-cloud-node/issues/9185.

`npm run test:storage-transport` prueba el SDK real con archivos sintéticos de más de
2 MB y HTTP local: concurrencia cuatro, integridad, HTTP 503, respuesta truncada,
cancelación antes/después de cabeceras y fallo de conexión. `npm test` lo incluye,
además de las regresiones del control de publicación. Al actualizar el transporte,
revisar el parche y retirarlo solo cuando esas pruebas pasen con la corrección oficial.
Los workflows de recuperación instalan dependencias antes de recibir credenciales;
no cambiar ese orden.

El plugin de Next solo usa `fast-glob.globSync` para resolver directorios raíz.
El override acotado a ese plugin lo sustituye por `tinyglobby@0.2.17`, con la misma
API necesaria, para evitar `braces` (GHSA-vfj7-8cjw-p6xm, sin versión corregida).
Una prueba usa el resolver real de Next con varios directorios y un archivo que
debe quedar excluido. El parche de Storage se aplica con Node para no incorporar
`patch-package`, que también arrastraba esa dependencia. Vitest 4.1.12 incorpora
las correcciones GHSA-qxg6-89mg-rqv8 y GHSA-xp26-3454-mjgp.
