# Not a Croissant™ — Handoff para implementación (Vercel)

Paquete para que un desarrollador (o Claude Code) convierta los prototipos en una
app real desplegada en Vercel, con pagos, cuentas y base de datos.

## Qué hay en este proyecto

| Archivo | Qué es |
|---|---|
| `Not a Croissant Website.dc.html` | Web pública recreada (hero, historia, proceso, cómo ordenar, precios, FAQ, footer). ES/EN. |
| `Not a Croissant (standalone).html` | La versión anterior de la landing, en un solo archivo offline. |
| `Portal Cliente.dc.html` | **Prototipo funcional del portal** — login, tienda + carrito, checkout, confirmación, estado del pedido, cuenta, y panel Admin del obrador. Toda la lógica de estados vive aquí. |
| `Not a Croissant.dc.html` | Lienzo de exploración con las 3 direcciones visuales (turno 2 = portal; 2a es la elegida). |
| `assets/logo.png` | Logo. |

> Los `.dc.html` son componentes autocontenidos: se abren en el navegador tal cual.
> Son la **fuente de verdad de UI, copy, colores y flujos**. No hay que adivinar nada de diseño.

## Stack recomendado

- **Next.js (App Router) en Vercel** — el sitio actual ya es Next.js.
- **Pagos: Stripe** — Checkout o Payment Element. Soporta tarjeta + Apple Pay + Google Pay con un solo integrado.
- **Auth: Firebase Auth** (elegido por el cliente) — email/password + Apple + Google, tal como asume el prototipo. Alternativas: Clerk, Supabase Auth.
- **Base de datos: Firebase Firestore** (elegido) — colecciones `users`, `orders`, `products`. Alternativas: Supabase/Vercel Postgres (esquema SQL abajo como referencia del modelo).
- Con Firebase, el estado del pedido se actualiza en tiempo real en el cliente vía `onSnapshot` — exactamente el comportamiento prototipado (admin avanza estado → cliente lo ve en vivo).
- **Notificaciones a clientes: Resend** (email). Desde el 11 de octubre de 2026, los avisos del pedido se mantienen solo por correo; la opción y la captura de consentimiento SMS quedan retiradas hasta que se decida reactivar este canal.

## Sistema de diseño (tokens exactos del prototipo)

```
Fondo crema        #F6EFE4
Fondo crema alt    #F1E4D3
Superficie app     #F0EEE9
Tinta / marrón     #3B0A0A   (texto, botones primarios)
Terracota          #B4532A   (acento, precios, activos)
Dorado             #E0A374   (acento sobre fondos oscuros)
Granate oscuro     #2E0808
Blanco tarjeta     #FFFFFF
```
Tipografías (Google Fonts): **Archivo** (400–700) para UI, **Archivo Black** para titulares
en mayúsculas, **Instrument Serif** *itálica* para acentos editoriales.
Radios: tarjetas 16–20px, botones 999px (píldora). Sombra tarjeta: `0 1px 4px rgba(59,10,10,.08)`.

## Catálogo y precios (del prototipo)

| id | Producto | Precio |
|---|---|---|
| `cf` | Clásicas fresh | $30 / docena · ½ docena $15 |
| `cz` | Clásicas frozen | $30 / docena · ½ docena $15 |
| `dl` | Rellenas dulce de leche | $4.75 / unidad · $50 / docena |
| `jq` | Rellenas jamón & queso | $4.75 / unidad · $50 / docena |
| `cp` | Rellenas crema pastelera | $4.75 / unidad · $50 / docena · mínimo 3 |

Los precios viven **solo** en `src/lib/catalog.ts` (y se pueden pisar por producto desde el panel).
La landing, el FAQ y el form de pre-pedido los leen de ahí: no los escribas a mano en ningún lado.

Regla de negocio clave: **mínimo 72 horas de anticipación** para cualquier pedido.
Entrega: Pickup NYC (por defecto) o Delivery (a coordinar según fecha y cantidad).

## Modelo de datos (mínimo)

```sql
users        (id, name, email, phone, default_pickup, notify_batches bool, created_at)
products     (id, slug, name_es, name_en, price_cents, unit 'dozen'|'unit', active bool)
orders       (id, order_num, user_id, status, fulfillment 'pickup'|'delivery',
              pickup_date, total_cents, payment_method, payment_status,
              stripe_payment_intent, notes, created_at)
order_items  (id, order_id, product_id, qty, unit_price_cents)
```

### Estados del pedido (enum `status`) — igual que el prototipo
`0 received` → `1 baking` → `2 ready` → `3 delivered`
- Cliente ve barra de progreso Recibido → Horneando → Listo.
- Admin avanza el estado con un botón por pedido (ver panel Admin en `Portal Cliente.dc.html`).
- Los avisos de cambios de estado se envían al cliente por email.

## Flujos a implementar (todos ya prototipados)

1. **Auth** — signup/login email+password, Apple, Google. Ruta protegida `/app/*`.
2. **Tienda** — lista de productos con stepper de cantidad; carrito en estado + persistido.
3. **Checkout**
   - Elegir fulfillment (pickup date con validación de +72h) y método de pago.
   - **Stripe**: crear PaymentIntent en un route handler; Payment Element muestra
     tarjeta + Apple/Google Pay automáticamente. Venmo/Zelle = pedido `payment_status=pending`,
     se coordina por DM (no se cobra online).
   - Al confirmar: crear `order` + `order_items`, status `received`, vaciar carrito.
4. **Confirmación** — pantalla de éxito con nº de pedido y total.
5. **Mis pedidos** — activos (con progreso en vivo) + anteriores con "Repetir pedido"
   (recarga el carrito con los items del pedido pasado).
6. **Cuenta** — datos, pickup favorito, método de pago, avisos de horneada, teaser de suscripción semanal.
7. **Admin / Obrador** (rol admin) — stats (pedidos activos, docenas a hornear, ingresos semana)
   y avance de estado por pedido. Proteger por rol.

## Integración Stripe — pasos

1. `npm i stripe @stripe/stripe-js @stripe/react-stripe-js`
2. Env: `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`.
3. Route `POST /api/payment-intent` → crea PaymentIntent con el total del carrito (en centavos).
4. Front: `<Elements>` + `<PaymentElement>` → confirma el pago.
5. Webhook `POST /api/stripe-webhook` → en `payment_intent.succeeded` marcar `order.payment_status=paid`.
6. Apple/Google Pay: se habilitan solos en Payment Element tras verificar el dominio en el dashboard de Stripe.

## Notificaciones (opcional pero recomendado)

- Al crear pedido → email de confirmación.
- Al pasar a `ready` → email "Tu pedido #00XX está listo para pickup".
- Newsletter "Regular orders coming soon" → capturar email en tabla `subscribers`.

## Despliegue en Vercel

1. Subir el repo Next.js a GitHub → importar en Vercel.
2. Configurar env vars (Stripe, DB, auth, Resend).
3. Añadir dominio `notacroissant.com`.
4. Verificar el dominio en Stripe para Apple Pay.

## Notas de paridad con el sitio en vivo (notacroissant.com)

El sitio actual tiene, además de lo recreado: video en el hero, campo **teléfono** y botón
**"+ Add another product"** en el formulario, y una FAQ extra de **precios**. Incorporarlos si
se quiere paridad total (pendiente, marcado en el plan).

---
*Generado como paquete de handoff. UI/flujos = archivos `.dc.html`; este documento = arquitectura e integración.*
