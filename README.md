# Not a Croissant™

Web de venta y gestión de Not a Croissant: tienda pública en español e inglés,
pedidos, pagos, atención por WhatsApp, producción, reparto y administración.

- **Producción:** https://www.notacroissant.com
- **Repositorio:** `notacroissant/not-a-croissant`
- **Proyecto Vercel:** `not-a-croissant-app`
- **Rama de producción:** `main`

## Por dónde empezar

1. [HANDOFF.md](HANDOFF.md): mapa para quien se hace cargo del proyecto y dónde editar cada función.
2. [Arquitectura y reglas del negocio](docs/architecture.md): datos, permisos y flujos.
3. [Desarrollo y publicación](docs/development.md): instalación, configuración, pruebas y despliegue.
4. [Checklist operativo](LAUNCH.md): comprobaciones antes de abrir al público o publicar cambios sensibles.

El código de `src/`, las reglas de Firebase y la configuración versionada describen
la aplicación actual. Los prototipos HTML, si se consultan en el historial, son
referencias históricas y no especifican el funcionamiento vigente.

## Stack

| Área | Implementación |
| --- | --- |
| Aplicación | Next.js 16, App Router, React 19, TypeScript |
| Runtime | Node.js 24.x; versiones exactas de dependencias en `package-lock.json` |
| Identidad y datos | Firebase Auth, Firestore y Firebase Storage |
| Pagos | Stripe y Zelle con revisión de comprobantes |
| Atención y avisos | Twilio WhatsApp/SMS, Resend y notificaciones push |
| Hosting y tareas programadas | Vercel y los cron de `vercel.json` |
| Pruebas | Vitest, jsdom y emuladores de Firestore/Storage |

## Arranque local

```bash
git clone https://github.com/notacroissant/not-a-croissant.git
cd not-a-croissant
npm ci
cp .env.local.example .env.local
# Configura un proyecto Firebase de desarrollo y Stripe en modo test.
npm run dev
```

La configuración vacía no proporciona un backend funcional. Las variables y los
servicios necesarios están explicados en [desarrollo](docs/development.md).
No copies las credenciales de producción para probar pedidos o mensajes.

## Estructura

| Ruta | Responsabilidad |
| --- | --- |
| `src/app/` | Páginas, layouts y endpoints `api/**/route.ts` |
| `src/components/admin/` | Panel, pedidos, clientes, WhatsApp, catálogo y ajustes |
| `src/components/admin/accounting/` | Libro, facturas, ingredientes, envases y recetas |
| `src/components/portal/` | Compra, seguimiento y cuenta del cliente |
| `src/components/kitchen/` | Producción y planificación |
| `src/context/` | Sesión, carrito e idioma |
| `src/lib/` | Reglas reutilizables, tipos e integraciones |
| `src/lib/__tests__/` | Pruebas de dominio, UI e integración |
| `firestore.rules`, `storage.rules` | Autorización para los SDK cliente |
| `.github/workflows/` | CI, reglas de Firebase y verificaciones de recuperación |

## Reglas que hay que conservar

- La tienda `/app` y el checkout son públicos; se permite comprar como invitado.
- El servidor recalcula los precios, descuentos y disponibilidad.
- La anticipación mínima es **24 horas transcurridas antes del inicio del día
  elegido en America/New_York**. Las franjas son preferencias, no horas exactas.
- Un delivery necesita confirmación del equipo antes de solicitar el pago.
- Subir un comprobante Zelle no equivale a verificar un ingreso bancario.
- La suscripción semanal genera pedidos con pago manual; no realiza cargos automáticos.
- El estado de producción y el estado de pago son independientes.
- Los permisos se verifican en el servidor y en las reglas de Firebase.

## Validación

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

CI ejecuta además las pruebas de integración con emuladores y la auditoría de
dependencias. Consulta [los comandos completos y el proceso de publicación](docs/development.md).
No interpretes una compilación correcta como prueba de que las credenciales,
webhooks y servicios externos estén configurados en un entorno concreto.
