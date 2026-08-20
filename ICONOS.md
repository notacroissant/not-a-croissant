# Iconos — qué falta y cómo tiene que ser

Este documento es para quien vaya a dibujar los iconos que faltan. No hace falta
saber nada del código: al final hay una sección de cómo entregarlos.

## Por qué

Un emoji no lo dibujamos nosotros: lo pinta el sistema operativo de cada
teléfono. El mismo 🚗 es un coche plano en un Android, uno con brillos en un
iPhone y otro distinto en Windows. Es decir: la parte de la marca que más se
repite en la pantalla es justo la que no controlamos.

Hoy hay **50 emoji distintos** repartidos por la interfaz. El juego de iconos
propio (`src/components/ui/Icon.tsx`) tiene 23 y está a medio usar.

---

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

## Antes de dibujar nada: 12 ya están hechos

Doce emoji tienen ya su icono en el juego y simplemente no se están usando.
Son **105 sitios** que se arreglan sin dibujar una sola línea.

| emoji | icono que ya existe | sitios |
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

## Los 24 que faltan

Ordenados por cuánto se ven. El número es en cuántos sitios del código aparece
hoy el emoji que sustituiría.

### Los cuatro que cambian la cara de la aplicación

| nombre | reemplaza | sitios | qué tiene que decir |
|---|---|---|---|
| **`medialuna`** | 🥐 | 56 | **Ojo: éste ya está dibujado.** La medialuna es el primer grupo de `public/logo-cream.svg` y `scripts/make-icons.mjs` ya sabe extraerla. Hay que adaptarla a 24×24 y a trazo, nada más. Es el icono más nuestro que puede existir |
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

## Cómo entregarlos

Un SVG por icono, o todos en un archivo con el nombre de cada uno. Lo que
necesito de cada dibujo es **sólo el contenido**, sin el `<svg>` de fuera:

```svg
<!-- flame -->
<path d="M12 2c1 4 4 5 4 9a4 4 0 0 1-8 0c0-2 1-3 2-4" />
<path d="M12 22a6 6 0 0 0 6-6" />
```

Es decir: `<path>`, `<circle>`, `<line>` o `<rect>`, con coordenadas dentro de
24×24 y **sin** atributos de color, grosor ni relleno — ésos los pone el
componente. Si el editor de vectores los mete igual, los quito yo.

Con eso los enchufo al juego y a las pantallas.
