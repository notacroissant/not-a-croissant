# Iconos — el juego de la marca

## Estado: hecho

La clave `medialuna` usa ahora la mascota oficial con patas (`public/mascot.svg`),
el mismo SVG que usa el componente `Mascot`. Se conserva el tamaño solicitado y se trata
como imagen decorativa junto a su texto. Esta ilustración de marca conserva sus
colores originales; las reglas de trazo y `currentColor` de abajo corresponden
a los iconos funcionales. La vista previa de Promos, sus plantillas y todas las
pantallas que usan `Icon` o `IconLabel` con `medialuna` comparten esta mascota.

**46 iconos** en `src/components/ui/Icon.tsx`, y las pantallas ya no usan emoji
del sistema operativo. Se cambiaron unos 160 sitios en dos tandas: los 113 que
vivían en JSX y las 44 claves de idioma que llevaban el emoji dentro del texto.

Este documento queda como la especificación con la que se dibujaron y —lo más
importante para quien venga después— como el registro de **qué emoji se quedan a
propósito**, que está al final.

## Por qué

Un emoji no lo dibujamos nosotros: lo pinta el sistema operativo de cada
teléfono. El mismo 🚗 es un coche plano en un Android, uno con brillos en un
iPhone y otro distinto en Windows. Es decir: la parte de la marca que más se
repite en la pantalla es justo la que no controlamos.

## Las reglas del juego (esto es lo importante)

Los iconos que ya existen están dibujados así, y los nuevos tienen que
convivir con ellos:

| | |
|---|---|
| **Lienzo** | `viewBox="0 0 24 24"` |
| **Relleno** | ninguno — `fill="none"` |
| **Trazo** | `currentColor`, grosor **1.7**, `linecap="round"`, `linejoin="round"` |
| **Estilo** | línea limpia, tipo Lucide / Feather. Sin sombras, sin degradados, sin color propio |
| **Margen** | el dibujo vive dentro de un cuadro de 20×20 aprox., dejando ~2px de aire por lado |
| **Peso** | debe leerse a **16px** en un teléfono. Si a 16px se emborrona, sobra detalle |

El color no se define en el icono: lo hereda del texto que tiene al lado
(`currentColor`). Así el mismo icono sirve en granate sobre crema y en crema
sobre granate sin dibujar dos versiones.

Referencia viva: abre `src/components/ui/Icon.tsx` y mira `store`, `truck` o
`bank`. Ése es el nivel de detalle correcto.

---

## Cómo se pone un icono junto a un texto

Con `IconLabel`, no a mano:

```tsx
<IconLabel name="truck" size={13}>Delivery</IconLabel>
```

Existe porque son más de cien sitios. Puestos a mano, cada uno acabaría con su
propia separación, y una fila de botones con los iconos bailando media línea
entre sí se ve descuidada aunque cada uno por separado esté bien. `inline-flex` +
`align-items:center` alinea por el centro óptico y no por la línea base, que es
lo que hunde un icono cuadrado junto a letras.

Para un icono suelto dentro de una frase, `<Icon>` con
`verticalAlign: "-2px"`.

---

## Los 12 que ya existían

Estaban dibujados y sin usar. Fueron los primeros en entrar.

| emoji | icono | sitios |
|---|---|---|
| 🚗 | `truck` | 32 |
| 📍 | `pin` | 19 |
| 📅 | `calendar` | 17 |
| 💳 | `card` | 7 |
| 🏦 | `bank` | 7 |
| 👤 | `user` | 6 |
| 🔒 | `lock` | 4 |
| 🔔 | `bell` | 4 |
| ➕ | `plus` | 3 |
| 📦 | `box` | 2 |
| ✏️ | `edit` | 1 |
| 🛍️ | `bag` | 1 |

---

## Los 24 nuevos

El número es en cuántos sitios estaba el emoji que sustituyeron.

### Los cuatro que cambian la cara de la aplicación

| nombre | reemplaza | sitios | qué tiene que decir |
|---|---|---|---|
| **`medialuna`** | 🥐 | 56 | Mascota oficial: la medialuna con patas de `public/mascot.svg` |
| **`alert`** | ⚠️ | 27 | Aviso o error. Aparece en cada mensaje rojo del panel. Triángulo con admiración, o círculo con admiración — el que se lea mejor a 16px |
| **`flame`** | 🔥 | 7 | "En el horno". Marca el pedido que se está horneando. Es de los pocos que pueden permitirse carácter: es la parte bonita del oficio |
| **`paperclip`** | 📎 | 7 | El comprobante de pago que sube el cliente. Un clip, o una hoja con esquina doblada |

### Los del trabajo diario

| nombre | reemplaza | sitios | qué tiene que decir |
|---|---|---|---|
| `tag` | 🏷️ | 6 | Cupón de descuento. Etiqueta de precio con su agujerito |
| `phone` | 📞 | 6 | Llamar al cliente. Auricular |
| `mail` | 📧 ✉️ | 5 | Email. Sobre cerrado |
| `image` | 🖼️ | 3 | Las fotos de la página. Marco con una montaña y un sol |
| `search` | 🔎 | 3 | Buscar. Lupa |
| `note` | 📝 | 3 | Nota interna sobre un pedido. Hoja con renglones |
| `chat` | 💬 | 3 | Compartir / mensaje. Bocadillo |
| `map` | 🗺️ | 3 | Ver la entrega en el mapa. Mapa plegado |
| `moon` | 😴 | 3 | Tienda cerrada. Luna, no una cara dormida: la tienda no duerme, está cerrada |
| `settings` | ⚙️ | 2 | Ajustes del negocio. Engranaje |
| `download` | ⬇︎ | 2 | Descargar el CSV de ventas. Flecha hacia una bandeja |
| `undo` | ↺ ↻ | 3 | Volver al original (en Textos) y repetir el recorrido guiado. Flecha circular antihoraria |

### Los de menos uso, para cerrar el juego

| nombre | reemplaza | sitios | qué tiene que decir |
|---|---|---|---|
| `sparkle` | ✨ | 2 | Pedido entregado, el final feliz del recorrido |
| `repeat` | 🔁 | 2 | Suscripción semanal y cliente frecuente. Dos flechas en ciclo |
| `gift` | 🎁 | 2 | "Invita a un amigo". Caja con lazo |
| `bookmark` | 🔖 | 2 | Referencia de pago. Marcapáginas |
| `mobile` | 📱 | 2 | Instrucciones para el teléfono ("en iPhone, primero Compartir…") |
| `megaphone` | 📣 | 1 | Anuncio a los suscriptores |
| `home` | 🏠 | 1 | Dirección de entrega |
| `globe` | 🌐 | 1 | Idioma de la aplicación |

---

## Lo que NO hay que convertir, y por qué

Esto importa tanto como la lista. Estos emoji **se quedan**:

- **Los de producto** — ❄️ (congeladas), 🍫 (dulce de leche), 🧀 (jamón y queso),
  🍮 (crema pastelera). No son interfaz: son **datos**, los edita el dueño desde
  el panel, y sólo salen cuando un producto todavía no tiene foto. Convertirlos
  a icono sería quitarle al dueño una decisión suya.
- **El 🙂 del formulario de producto** — es el marcador de posición del campo
  "emoji". Está enseñando qué clase de cosa va en esa casilla.
- **El 🏠 del mapa de reparto** — es una etiqueta de Google Maps, que sólo acepta
  texto. Ahí un icono del juego no encaja.
- **⭐ y 🌱 de los badges de cliente** — son deliberadamente juguetones y viven
  junto a un color y un nombre. Si algún día se convierten, va aparte y como
  decisión de diseño, no de limpieza.

---

## Lo que se queda en emoji, a propósito

Esto es lo que más importa de este documento. Si alguien viene a "terminar de
limpiar los emoji", que lea esto primero: **ya está terminado**. Lo que queda
está donde debe.

- **Los correos** (28). Un SVG dentro de un email no se ve en la mitad de los
  clientes. Ahí el emoji es la respuesta correcta, no una dejadez.
- **Los de producto** — ❄️ 🍫 🧀 🍮 🥐. Son **datos**, los edita el dueño desde el
  panel, y sólo salen cuando un producto no tiene foto todavía.
- **Los de badges** de cliente (⭐ 🌱 🔁 📦 ⚠️). Viven junto a un color y un nombre
  y son deliberadamente juguetones. Si algún día se convierten, va como decisión
  de diseño y no de limpieza.
- **Las notificaciones push y las notas del servidor.** Van a la bandeja del
  sistema o a un documento de Firestore, no al DOM.
- **La etiqueta del mapa de reparto.** Google Maps sólo acepta texto ahí.
- **Los que están en medio de una frase** — "¡Gracias! Te avisamos primero. 🥐",
  "No hay entregas pendientes ahora mismo. 🚗". Eso no es interfaz, es voz de
  marca, y un icono ahí estaría fuera de sitio.
- **✓ ✕ ▾ ▲**. No son emoji: son caracteres tipográficos que pinta la fuente de
  la marca. El problema eran los emoji de color, que los pinta el sistema.

### Una que sí se movió tarde

`statusNote` —la frase de estado del seguimiento del pedido— terminaba en emoji
("En el horno · 72 horas, sin atajos 🔥") y estaba clasificada como voz de marca.
Se vio en pantalla que no lo era: quedaba una llama de color justo debajo de la
llama dibujada de su propia tarjeta, la misma idea contada de dos maneras en
cuatro centímetros. Se quitó.

La lección, por si sirve: la frontera entre "voz" e "interfaz" no se decide
leyendo el código. Se decide mirando la pantalla.

---

## Un guardarraíl

`src/lib/__tests__/iconos.test.ts` rechaza cualquier icono que traiga color o
grosor propios: uno que fije su color deja de obedecer a `currentColor` y se
vuelve invisible sobre el fondo contrario. A esta casa ya le pasó con el
logotipo del pie, granate sobre granate.
