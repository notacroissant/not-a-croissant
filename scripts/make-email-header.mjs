// Generates the header image of the branded emails, one per language.
// Run with `npm run email-header` after changing the logo or the tagline.
//
// POR QUÉ ES UNA IMAGEN Y NO HTML
//
// El encabezado era una celda granate (#3b0a0a) con el logotipo crema encima.
// Se veía bien hasta que alguien lo abre con Gmail en modo oscuro: Gmail
// INVIERTE los colores del correo — el crema del cuerpo se vuelve marrón oscuro
// y el granate del encabezado se vuelve ROSA CLARO. Las imágenes no las toca.
// Resultado: el logotipo crema sobre rosa claro, ilegible.
//
// No hay color que sobreviva a eso: cualquier fondo que ponga en HTML se puede
// invertir, y el logotipo, al ser imagen, se queda como está. La única forma de
// que el fondo y el logotipo viajen juntos es que sean el mismo píxel. Por eso
// la banda entera —fondo, logotipo y bajada— se hornea aquí.
//
// Se mantiene en UNA sola imagen y el resto del correo sigue siendo texto: un
// correo hecho todo de imágenes es justo lo que Gmail manda a Promociones.

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const pub = (f) => path.join(root, "public", f);

/** --ink de globals.css: el granate del encabezado. */
const MAROON = "#3b0a0a";
/** --gold de globals.css: "acento sobre oscuro", que es lo que es la bajada. */
const GOLD = "#e0a374";

// Las medidas son las del correo (480 px de ancho de tarjeta) por DOS, para que
// no se vea borroso en una pantalla retina. Si cambias una, cambia el `height`
// del <img> en src/lib/email.ts.
const SCALE = 2;
const W = 480 * SCALE;
const PAD_X = 28 * SCALE;
const PAD_Y = 22 * SCALE;
const LOGO_W = 186 * SCALE;
const LOGO_H = 62 * SCALE;
const GAP = 6 * SCALE;
const TAGLINE_SIZE = 12 * SCALE;
const TAGLINE_LINE = 16 * SCALE;
const H = PAD_Y * 2 + LOGO_H + GAP + TAGLINE_LINE;

/** La misma bajada que el correo escribía en HTML, ahora dibujada. */
const TAGLINE = {
  es: "Medialunas · 72 horas · sin atajos",
  en: "Medialunas · 72 hours · no shortcuts",
};

async function header(locale) {
  // El logotipo ya viene en crema y con fondo transparente: se apoya sobre el
  // granate y queda exactamente el encabezado que se diseñó.
  const logo = await sharp(pub("logo-wordmark-cream.png"))
    .resize(LOGO_W, LOGO_H, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

  // La bajada va en cursiva y en la misma familia que el resto del correo
  // (Liberation Sans tiene las métricas de Arial, que es el último recurso de
  // esa lista). La línea base cae a tres cuartos de la caja, como el CSS.
  const baseline = PAD_Y + LOGO_H + GAP + Math.round(TAGLINE_LINE * 0.78);
  const text = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
       <text x="${PAD_X}" y="${baseline}" fill="${GOLD}"
             font-family="Liberation Sans, Helvetica, Arial, sans-serif"
             font-style="italic" font-size="${TAGLINE_SIZE}">${TAGLINE[locale]}</text>
     </svg>`
  );

  const out = await sharp({
    create: { width: W, height: H, channels: 4, background: MAROON },
  })
    .composite([
      { input: logo, top: PAD_Y, left: PAD_X },
      { input: text, top: 0, left: 0 },
    ])
    // Sin alfa: un PNG con transparencia deja que el cliente de correo pinte
    // SU fondo por detrás, que es el problema que este archivo viene a resolver.
    .flatten({ background: MAROON })
    .png({ compressionLevel: 9 })
    .toBuffer();

  await writeFile(pub(`email-header-${locale}.png`), out);
  return out.length;
}

for (const locale of Object.keys(TAGLINE)) {
  const bytes = await header(locale);
  console.log(`public/email-header-${locale}.png  ${W}×${H}  ${(bytes / 1024).toFixed(1)} kB`);
}
