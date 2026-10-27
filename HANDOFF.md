# Entrega técnica — Not a Croissant

Revisado el **22 de octubre de 2026**. Este documento describe la aplicación
existente y cómo mantenerla. Sustituye al antiguo encargo de convertir prototipos
en una web.

## Primera lectura

1. Lee el [README](README.md) para identificar stack, rutas y reglas.
2. Prepara un entorno aislado siguiendo [Desarrollo y publicación](docs/development.md).
3. Revisa [Arquitectura y reglas](docs/architecture.md) antes de modificar pedidos,
   permisos, pagos o comunicaciones.
4. Reproduce el flujo afectado y ejecuta sus pruebas antes de cambiarlo.

El historial de Git conserva decisiones y versiones anteriores. Para localizar
un cambio, consulta el historial del archivo y la PR correspondiente; no tomes un
prototipo o una instrucción antigua como regla del negocio.

## Dónde editar cada cosa

Las rutas de esta tabla son relativas a la raíz del repositorio.

| Necesidad | Punto de entrada y módulos principales |
| --- | --- |
| Portada pública | `src/app/page.tsx`, componentes de marketing, `src/lib/i18n/` |
| Identidad visual | `src/app/globals.css`, `src/app/app/storefront.css`, `src/app/app/workspace.css`, `public/` |
| Tienda y carrito | `src/app/app/page.tsx`, `src/context/CartContext.tsx`, `src/lib/catalog.ts` |
| Checkout | `src/app/app/checkout/page.tsx`, `src/components/portal/checkout/`, `src/lib/checkoutAttempt.ts`, `src/lib/checkoutCart.ts` |
| Crear/reservar pedidos | `src/app/api/orders/route.ts`, `src/lib/orderRequest.ts`, `src/lib/orderReservation.ts` |
| Fechas y disponibilidad | `src/lib/format.ts`, `src/lib/serviceSchedule.ts`, `src/lib/serviceScheduleServer.ts`, `src/lib/agenda.ts` |
| Navegación del panel | `src/app/app/admin/page.tsx`, `src/lib/panelNav.ts`, `src/lib/panelSearch.ts` |
| Analítica web | Sección `analitica`; `src/components/admin/ConversionFunnel.tsx`, `FunnelTrend.tsx`, `FunnelCampaigns.tsx`, `ShoppingActivity.tsx`; reglas en `src/lib/funnel*.ts` y [medición](docs/website-funnel.md) |
| Resumen y producción del día | `src/components/admin/DashboardOverview.tsx`, `TodayProduction.tsx` |
| Pedido manual / mayorista | `src/components/admin/ManualOrderForm.tsx`, `src/app/api/admin/manual-order/route.ts` |
| Lista y edición de pedidos | `src/components/admin/OrdersList.tsx`, `OrderWorkspace.tsx`, `EditarPedido.tsx`, `src/app/api/admin/orders/` |
| Productos, precios y fotos | `src/components/admin/ProductCatalog.tsx`, `src/app/api/admin/products/route.ts`, `src/lib/catalog.ts` |
| Ajustes y contenido web | `src/components/admin/StoreSettings.tsx`, `src/lib/bizConfig.ts`, `src/app/api/admin/config/route.ts` |
| Promociones | `src/components/admin/PromotionsWorkspace.tsx`, `CouponsTab.tsx`, `src/lib/coupon.ts`, `src/lib/promotionUsage.ts` |
| Cuenta por rol | `src/app/app/account/page.tsx`, `src/lib/accountWorkspace.ts`, `src/components/portal/TabBar.tsx` |
| Suscripción semanal | `src/app/api/subscription/route.ts`, `src/app/api/cron/weekly-summary/route.ts`, `src/lib/subscriptionRules.ts`, `src/lib/subscriptionSchedule.ts` |
| Tarjeta e invoices | `src/lib/orderPayment.ts`, `src/lib/stripeInvoiceSync.ts`, `src/app/api/stripe-webhook/route.ts` |
| Zelle | `src/components/portal/checkout/ZelleProof.tsx`, `src/lib/zelleProofServer.ts`, `src/lib/zelleConfirmation.ts`, endpoints `orders/zelle-proof` y `admin/orders/payment` |
| WhatsApp | `src/components/admin/WhatsAppInbox.tsx`, `WhatsAppPanel.tsx`, `src/lib/whatsappInbox.ts`, `src/app/api/whatsapp/` |
| Perfil y pedidos del chat | `src/lib/whatsappCustomerServer.ts`, `src/components/admin/WhatsAppCustomerCard.tsx`, `src/app/api/admin/whatsapp/customer/route.ts` |
| Respuestas rápidas | `src/lib/whatsappQuickReplies.ts`, `src/components/admin/WhatsAppQuickReplies.tsx` |
| Centro de Email, campañas y suscriptores | `src/components/admin/email/EmailWorkspace.tsx`, `src/lib/emailCampaign*.ts`, `src/lib/newsletter*.ts`, `src/lib/emailDelivery.ts`; [arquitectura y operación](docs/email-system.md) |
| Emails transaccionales y avisos de pedidos | `src/lib/email.ts`, `src/lib/orderEmailEvents.ts`, `src/lib/orderNotifications.ts`, `src/lib/orderWhatsapp.ts`, `src/lib/orderSms.ts` |
| Libro contable | `src/components/admin/accounting/AccountingWorkspace.tsx`, `src/lib/accounting.ts`, `src/lib/accountingServer.ts` |
| Gastos y comprobantes privados | `src/components/admin/accounting/ExpenseWorkspace.tsx`, `ExpenseForm.tsx`, `ReceiptLink.tsx`, `src/lib/expenseReport.ts`, `src/lib/accountingReceiptServer.ts`; [funcionamiento y controles](docs/expenses-workspace.md) |
| Formularios del libro | `AccountingDialog.tsx`, `EntryForm.tsx`, `BillForm.tsx`, `LedgerTools.tsx`, `Reconciliation.tsx` en `src/components/admin/accounting/` |
| Recetas, ingredientes y envases | `src/components/admin/accounting/IngredientCosts.tsx`, `CostRecipes.tsx`, `PackagingCosts.tsx`, `src/lib/*Costs*.ts` |
| Lectura de facturas | `src/components/admin/accounting/InvoiceCapture.tsx`, `src/lib/invoiceCaptureServer.ts`, `src/lib/documentInvoiceServer.ts` |
| Recuperación | `src/lib/backupServer.ts`, `src/lib/recoveryBackupServer.ts`, [guía de recuperación](docs/operational-recovery.md) |

## Accesos que debe recibir el responsable técnico

El propietario debe conceder acceso individual al repositorio y a los proyectos
correspondientes de Vercel y Firebase/Google Cloud. Para mantener integraciones,
también necesitará acceso adecuado a Stripe, Twilio/Meta, Resend y al proveedor DNS.
Los valores secretos se configuran en los gestores del entorno; no forman parte de
esta entrega ni deben copiarse al código.

La cuenta de administrador de la web y el acceso a esas consolas son permisos
distintos. Tener un botón visible en la web no concede acceso a la infraestructura.

## Convenciones de mantenimiento

- Mantener los tipos del dominio en `src/lib/types.ts` o en el módulo específico.
- Importar directamente el módulo necesario; evitar archivos que reexporten todo
  el panel y mezclen dependencias de navegador y servidor.
- Las páginas coordinan sesión, navegación y datos. Los componentes de cada área
  contienen su formulario o vista. Las reglas compartidas se mantienen en `src/lib/`.
- Los helpers que usan Admin SDK, credenciales o proveedores externos son de servidor.
- Importes monetarios en centavos enteros; fechas de servicio como `YYYY-MM-DD`
  interpretadas con la zona horaria del negocio.
- El proyecto conserva nombres históricos en español e inglés. No renombrar campos
  de Firestore ni valores de estados solo para uniformar nombres.
- Actualizar ES y EN juntos. Mantener las traducciones y las personalizaciones del
  panel; evitar nuevos textos duplicados en distintas pantallas.
- Añadir pruebas cuando cambie una regla o una interacción relevante; conservar las
  existentes al mover componentes.
- La extracción de un componente debe conservar props, claves de React, efectos,
  callbacks y condiciones de permisos. No mezclarla con cambios de negocio.
- Mantener esta guía y los documentos del área en la misma PR que cambie su funcionamiento.

## Email: centro independiente

Email reúne **Resumen, Campañas, Suscriptores y Automáticos** en
`/app/admin?s=email`, con autorización administrativa en servidor. Promociones
conserva los códigos y sus resultados; los anuncios ahora se preparan y confirman
en Email. El antiguo `POST /api/admin/broadcast` devuelve 410 y no envía mensajes.
Los enlaces con `s=correos` abren Email → Automáticos y se conservan los enlaces
firmados de baja de correos anteriores.

Las nuevas altas requieren confirmar la propiedad del email. Las altas anteriores
siguen activas sin inventar una confirmación histórica. Las bajas se conservan;
quejas y rebotes bloquean campañas sin desactivar mensajes de pedidos. Solicitudes,
confirmaciones, tareas duraderas, campañas paginadas e identidades de envío se
describen en [Email: arquitectura, seguridad y operación](docs/email-system.md).

El webhook firmado `/api/email/webhook` requiere el nuevo
`RESEND_WEBHOOK_SECRET`; su configuración externa sigue pendiente. El cron de
Email declarado cada cinco minutos exige un plan de Vercel compatible y validación
de ejecución. La presencia de claves no acredita entrega ni funcionamiento del
cron. Las pruebas realizadas son con mocks y emuladores, sin mensajes reales;
la guía separa esas comprobaciones de la validación pendiente en preview/proveedor.

## Organización realizada y límites actuales

El panel separa ahora búsqueda global, resumen, pedido manual, catálogo, ajustes y
promociones. La contabilidad separa formularios, conciliación, cuentas pendientes,
campos comunes y tipos. El checkout separa el comprobante Zelle y los selectores.

Las páginas de administración y checkout todavía coordinan bastante estado. El
siguiente corte razonable, si se trabaja en esas áreas, es extraer acciones del
panel y secciones del checkout con sus pruebas de interacción. También conviene
separar plantillas de email y operaciones contables de servidor por responsabilidad
cuando se modifiquen. No es necesario renombrar datos ni migrar la base para hacerlo.

## Documentación de áreas

- [Email: campañas, suscriptores, entregas y operación](docs/email-system.md).
- [Promociones y beneficios](docs/promotion-benefits.md), [enlaces](docs/promotion-links.md) y [métricas](docs/promotion-metrics.md).
- [WhatsApp: pedidos](docs/whatsapp-order-notifications.md), [contexto del cliente](docs/whatsapp-customer-context.md), [móvil](docs/whatsapp-mobile-workspace.md) y [respuestas rápidas](docs/whatsapp-quick-replies.md).
- [Costos de ingredientes](docs/ingredient-costs.md) y [lectura de facturas](docs/invoice-reader.md).
- [Gastos y comprobantes privados](docs/expenses-workspace.md).
- [Recuperación operativa](docs/operational-recovery.md) y [verificación de copias](scripts/README-backup-verification.md).
- [SEO](docs/seo.md), [embudo de ventas](docs/website-funnel.md) y [asistente del negocio](docs/business-assistant.md).

Los documentos de configuración de proveedores describen procedimientos y requisitos;
no certifican por sí solos que una cuenta externa esté aprobada o activa.
