# Arquitectura y reglas del negocio

Revisión: 22 de octubre de 2026. Leer junto al código y a [HANDOFF](../HANDOFF.md).

## Límites del sistema

| Capa                   | Responsabilidad                                                        | Fuentes                               |
| ---------------------- | ---------------------------------------------------------------------- | ------------------------------------- |
| Páginas y componentes  | Mostrar datos, recoger decisiones y conservar estado de la interacción | `src/app/`, `src/components/`         |
| Contextos de navegador | Sesión, idioma y carrito                                               | `src/context/`                        |
| Dominio compartido     | Precios, cantidades, fechas, descuentos, estados y validación          | `src/lib/`                            |
| Endpoints de Next.js   | Autenticar, autorizar, validar y coordinar cambios                     | `src/app/api/`                        |
| Persistencia           | Firestore; archivos en Storage; identidad en Auth                      | `src/lib/firebase/`, reglas e índices |
| Servicios externos     | Cobro, mensajería, email, mapas y calendario                           | Módulos de integración de `src/lib/`  |

Las lecturas en tiempo real usan Firestore donde corresponde. Las operaciones
sensibles pasan por APIs y transacciones. El Admin SDK no está limitado por las
reglas del SDK cliente: cada endpoint debe verificar identidad y rol por sí mismo.

## Rutas y acceso

| Entrada                       | Uso                                                           |
| ----------------------------- | ------------------------------------------------------------- |
| `/`                           | Web pública                                                   |
| `/app`                        | Catálogo público                                              |
| `/app/checkout`, `/app/order` | Compra pública; la segunda entrada usa el flujo Zelle         |
| `/app/orders`, `/app/account` | Pedidos y cuenta de la sesión                                 |
| `/guest`                      | Acceso limitado a un pedido mediante el mecanismo de invitado |
| `/app/admin`                  | Panel del administrador o editor según permisos               |
| `/app/obrador`                | Área de producción según rol                                  |
| `/app/driver`                 | Reparto según rol                                             |

El guard de interfaz está en `src/app/app/layout.tsx`. La autorización efectiva
está en `verifyBearer`, `verifyAdmin`, `verifyStaff` de
`src/lib/firebase/admin.ts`, en cada endpoint y en las reglas de Firebase.
No usar una coincidencia de correo o un parámetro de URL como autorización.

| Rol guardado en `users/{uid}` | Alcance de la interfaz                                                                         |
| ----------------------------- | ---------------------------------------------------------------------------------------------- |
| `customer`                    | Compra, cuenta y sus propios pedidos                                                           |
| `admin`                       | Gestión del negocio, pedidos, clientes, pagos, equipo y comunicaciones                         |
| `editor`                      | Contenido, catálogo y funciones autorizadas; no implica permiso para modificar precios o pagos |
| `kitchen`                     | Producción                                                                                     |
| `driver`                      | Reparto                                                                                        |

`AuthContext.isStaff` tiene un significado histórico limitado a admin/editor.
Para decidir la experiencia de Mi cuenta se usa `accountWorkspace.ts`, que
contempla también cocina y reparto. Los roles se comprueban de nuevo en el servidor.

## Datos principales

| Colección / documento                                          | Qué representa                                     | Fuente a consultar                        |
| -------------------------------------------------------------- | -------------------------------------------------- | ----------------------------------------- |
| `users/{uid}`                                                  | Perfil y rol                                       | `types.ts`, AuthContext, reglas           |
| `products/{id}`                                                | Cambios del catálogo base                          | `catalog.ts`, `firebase/catalogServer.ts` |
| `orders/{id}`                                                  | Pedido, contacto, importes, pago, fechas y entrega | `types.ts`, `orderReservation.ts`         |
| `subscriptions/{uid}`                                          | Preferencias recurrentes, pausa y semana omitida   | API subscription, cron weekly-summary     |
| `customerMeta`                                                 | Información interna del cliente                    | API admin/customer-meta                   |
| `whatsappThreads/{id}/messages`                                | Conversaciones y mensajes                          | `whatsappInbox.ts`                        |
| `accountingAccounts`, `accountingEntries`                      | Cuentas y asientos                                 | `accounting.ts`, `accountingServer.ts`    |
| `accountingBills`, `accountingStatements`, `accountingMatches` | Pendientes y conciliación                          | `accountingServer.ts`                     |
| `accountingInvoiceDrafts`                                      | Facturas en lectura/revisión                       | `invoiceCaptureServer.ts`                 |
| `accountingConfig/main`, `accountingIssues`                    | Inicio/cierre y avisos del libro                   | `accountingServer.ts`                     |
| `auditLog`                                                     | Registro de acciones internas                      | `audit.ts`                                |

Este mapa no es un inventario exhaustivo. Al añadir consultas, revisar
`firestore.indexes.json` y las reglas; al añadir un campo persistente, contemplar
documentos antiguos donde todavía no exista. Las referencias históricas e
importes guardados en pedidos no deben sustituirse por el catálogo actual.

## Pedido, reserva y pago

1. El carrito conserva productos y preferencias en el navegador.
2. El checkout recoge contacto, entrega, fecha, método y consentimientos opcionales.
   El flujo de invitado usa una sesión y acceso limitado; no depende solo de conocer
   un número de pedido. Consultar `guest.ts` y `verifiedCustomerAccount.ts`.
3. `POST /api/orders` reconstruye catálogo/importes, valida la solicitud y reserva
   en servidor. `checkoutAttempt.ts` y `orderReservation.ts` conservan la identidad
   del intento para recuperar una respuesta perdida sin crear otro pedido.
4. Un pickup puede continuar al pago. Un delivery queda pendiente de coordinación
   hasta que el equipo confirme su fecha; la API de pago aplica esa condición.
   La dirección de delivery debe estar dentro del estado de Nueva York, comprobado
   por el servidor. Véase [cobertura y validación](delivery-area.md).
5. Stripe confirma el pago mediante su webhook y las rutas de reconciliación.
   Un comprobante Zelle se registra para revisión; confirmar el pedido con un
   comprobante y verificar el dinero recibido son decisiones distintas.
6. Las vistas reciben las actualizaciones y los avisos usan los eventos correspondientes.

La compra y las acciones administrativas comparten reglas de negocio, pero no todas
las excepciones son idénticas: una operación manual autorizada puede tener decisiones
que no se permiten a un comprador público. Revisar el endpoint concreto.

### Estados independientes

| `Order.status` | Significado                |
| -------------- | -------------------------- |
| 0              | Recibido                   |
| 1              | En preparación / horneando |
| 2              | Listo                      |
| 3              | En reparto                 |
| 4              | Entregado / recogido       |

Pickup omite el estado 3. La cancelación se representa con `cancelledAt`, no con
un sexto valor numérico. `paymentStatus` es `pending`, `paid`, `failed` o
`refunded`; los reembolsos parciales tienen sus propios importes y datos. Consultar
`orderState.ts`, `orderPayment.ts` y los helpers de reembolso antes de cambiar transiciones.

### Calendario y cantidades

- **24 horas transcurridas antes de medianoche del día elegido en America/New_York.**
  La franja mañana/mediodía es una preferencia sin hora exacta. Por eso mañana puede
  no estar disponible aunque una hora de la tarde quedara a más de 24 horas.
- Calendario, cierres, capacidad y días de delivery se comprueban en servidor.
  Delivery normalmente se ofrece los fines de semana, según configuración.
- Confirmar o pagar un pedido ya reservado no reinicia el plazo.
- La lógica contempla cambios de horario de Nueva York. Evitar sumar días con
  conversiones UTC implícitas o comparar fechas locales del dispositivo.
- `catalog.ts` define cantidades, escalones y precios base; Firestore contiene los
  cambios del panel. La configuración de la tienda y los descuentos se aplican
  en servidor. No duplicar precios en textos, formularios ni scripts de seed.

### Promociones y suscripción semanal

Las promociones pueden tener reserva, consumo y beneficios con condiciones
distintas. No equiparar crear un pedido con completar una primera compra pagada.
Consultar `promotionUsage.ts`, `referralOffer.ts` y
[beneficios promocionales](promotion-benefits.md).

La suscripción semanal **no es Stripe Billing**: el cron del lunes genera una
reserva con pago manual a partir del catálogo y calendario vigentes. Permite pausa
y omitir/restaurar la siguiente semana. Un pedido semanal anterior pendiente o
fallido impide generar otro. Un delivery conserva `confirmedDate: null` hasta
la coordinación. La generación utiliza identificadores por lote para evitar
duplicados; no ejecutar el cron de producción como prueba.

## Mensajes y eventos externos

| Entrada / salida                  | Comportamiento y fuente                                                                            |
| --------------------------------- | -------------------------------------------------------------------------------------------------- |
| `/api/stripe-webhook`             | Verifica firma de Stripe, actualiza pagos e invoices; comprobar los eventos del switch del handler |
| `/api/whatsapp/incoming`          | Verifica firma de Twilio y guarda por SID con deduplicación                                        |
| `/api/whatsapp/status`            | Actualiza estado de entrega; no confundir aceptado con entregado                                   |
| API admin/whatsapp                | Asignación, vínculo con pedido y respuesta autorizada                                              |
| `whatsappCustomerServer.ts`       | Recupera contexto por pedido vinculado y coincidencias autorizadas de contacto                     |
| `orderEmailEvents.ts`             | Eventos duraderos de correo y reintentos                                                           |
| `orderNotifications.ts`           | Selección de WhatsApp/SMS según consentimiento y disponibilidad                                    |
| `orderWhatsapp.ts`, `orderSms.ts` | Activación, plantillas, destinatarios y restricciones del canal                                    |

La interfaz muestra quién atiende internamente; no añadir una firma automática al
texto enviado. La ventana de respuesta libre implementada se calcula desde el
último mensaje entrante. Los avisos fuera de esa ventana dependen de las plantillas
y configuración descritas en [WhatsApp](whatsapp-order-notifications.md).
La aprobación SMS y el registro de un remitente WhatsApp son procesos distintos.

## Tareas programadas y recuperación

| Ruta                        | Horario UTC en `vercel.json` | Propósito                                             |
| --------------------------- | ---------------------------- | ----------------------------------------------------- |
| `/api/cron/cleanup-orders`  | Diario 04:00                 | Limpieza de pedidos, reintentos y copia de documentos |
| `/api/cron/recovery-backup` | Diario 06:00                 | Copia de identidades y archivos                       |
| `/api/cron/weekly-summary`  | Lunes 13:00                  | Resumen y generación semanal                          |

Exigen `CRON_SECRET`. Los horarios UTC no cambian con el horario de verano local.
Las copias tienen límites y estado verificable; no sustituyen una prueba de
restauración. Véase [recuperación](operational-recovery.md).

## Contabilidad y costos

### Organización del cliente administrativo

`src/app/app/admin/page.tsx` compone navegación, permisos y áreas del panel.
Las llamadas HTTP se agrupan por capacidad en `src/components/admin/actions/`:
pedidos/pagos, catálogo, clientes/promociones, equipo/auditoría y comunicaciones.
Cada acción obtiene el token actual al invocarse; no lo guarda en un singleton.
Se conservan los contratos de error de cada formulario (excepción, mensaje o
booleano) y la autorización sigue estando en los endpoints del servidor.

`ProductCatalog` mantiene la suscripción y compone las fichas. En `catalog/`,
`ProductRow` presenta la edición, `useProductEditor` conserva el borrador y su
validación, `PriceField` presenta importes y `AddProductForm` crea productos.
Las vistas previas siguen usando las reglas compartidas del catálogo; no duplicar
el cálculo de precios en la interfaz. `productEditor.test.tsx` comprueba importes,
stock ilimitado frente a agotado, mínimos fraccionarios y controles según rol.

En `src/components/admin/accounting/`, `AccountingWorkspace` conserva los filtros,
la navegación y el diálogo activo. `AccountingSummary`, `AccountingMovements`,
`AccountingPending` y `AccountingReports` renderizan cada vista con propiedades
explícitas. Cambiar de vista no debe borrar los filtros ni la página seleccionada.
`useAccountingData` es el único dueño de la lectura, sincronización, bloqueo de
operaciones y clave idempotente de reintento: no crear un hook por vista, ya que
duplicaría las solicitudes y los bloqueos. El modo demostración no escribe y el
modo costos no ejecuta la sincronización periódica de cobros.

Pruebas de estos límites: `adminActionClients.test.ts`,
`accountingDataHook.test.tsx`, `accountingWorkspaceNavigation.test.tsx` y
`invoiceCorrectionsUI.test.tsx`. La extracción no cambia reglas de negocio,
esquemas de datos, precios ni contratos de API.

El libro separa ingresos/gastos, movimientos de capital, cuentas pendientes y
conciliación. Las correcciones conservan el original mediante anulación/reemplazo.
Los costos de ingredientes y envases se vinculan a facturas y recetas.

La UI no debe registrar por su cuenta un asiento tras cobrar un pedido: la
sincronización de servidor mantiene origen, idempotencia y correcciones.
Los informes dependen de que la importación esté completa y se resuelvan los
avisos. No equivalen a declaraciones fiscales ni nóminas.
