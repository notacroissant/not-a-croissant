// Generates the brand's icon set from the logo artwork in public/.
// Run with `npm run icons` after changing the logo.
//
// Why this exists as a script instead of "some PNGs someone made once": every
// icon in this repo used to be `logo.png` — a 2001×2001 square in which the
// mark occupies 20% of the height — dropped into a square canvas. The result
// was a wordmark too small to read at any icon size, and a 192px one with
// "CROISSANT" clipped off the bottom edge. The rules that avoid repeating that
// are written down below as code.
//
// The icon is the MEDIALUNA on its own, lifted out of public/logo-cream.svg —
// the brand's single-colour lockup, whose first group is the pastry and whose
// second is the word. Not the whole logotype (at 16px "NOT A CROISSANT" set in
// two lines is a smudge) and not the mascot (it has legs). See medialuna().

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const pub = (f) => path.join(root, "public", f);
const app = (f) => path.join(root, "src", "app", f);

/** --ink from globals.css, and the manifest's theme_color. */
const MAROON = "#3b0a0a";
/** --cream from globals.css. */
const CREAM = "#f6efe4";
/** The single colour logo-cream.svg is drawn in. */
const ARTWORK_CREAM = "#f6ddbe";

/**
 * The lockup, cut down to just the medialuna.
 *
 * logo-cream.svg holds two groups: the pastry, then the letterforms. Keeping
 * only the first is how the mark gets separated from the word — no cropping, no
 * guessing where one ends, because the artwork already draws them apart.
 */
async function medialunaSvg() {
  const src = await readFile(pub("logo-cream.svg"), "utf8");
  const first = src.indexOf("<g>");
  const second = src.indexOf("<g>", first + 1);
  if (first < 0 || second < 0) throw new Error("logo-cream.svg: expected two <g> groups (mark, then text)");
  const isolated = src.slice(0, second) + "</svg>";

  // The mark sits in a corner of a 1000×1000 artboard and fills about a seventh
  // of it, so rasterizing the artboard yields a ~150px drawing — far too little
  // for a 512px icon. Measure where it actually is and crop the viewBox to it,
  // which is free in vector terms and lets the raster below be as big as needed.
  const PROBE = 1024;
  // Render and trim in SEPARATE passes: chained, sharp runs trim before resize,
  // so the offsets would come back in the source's own pixel space and the
  // canvas would be resized straight back to full size.
  const flat = await sharp(Buffer.from(isolated))
    .resize(PROBE, PROBE, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  const probe = await sharp(flat).trim({ threshold: 1 }).png().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = await sharp(probe.data).metadata();
  const unit = 1000 / PROBE; // the artboard's viewBox is 0 0 1000 1000
  const pad = 4 * unit;
  const box = [
    (-probe.info.trimOffsetLeft * unit - pad).toFixed(2),
    (-probe.info.trimOffsetTop * unit - pad).toFixed(2),
    (w * unit + pad * 2).toFixed(2),
    (h * unit + pad * 2).toFixed(2),
  ].join(" ");
  return isolated.replace(/viewBox="[^"]*"/, `viewBox="${box}"`);
}

/**
 * A rounded tile the medialuna sits on. Radius is a share of the size so the
 * corners look the same at 32px and at 512px.
 */
function tile(size, radiusRatio) {
  const r = Math.round(size * radiusRatio);
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">` +
      `<rect width="${size}" height="${size}" rx="${r}" ry="${r}" fill="${MAROON}"/></svg>`
  );
}

/** Repaint whatever shape `input` has in a single flat colour, keeping its alpha. */
async function solidify(input, color) {
  const src = sharp(input).ensureAlpha();
  const { width, height } = await src.metadata();
  const alpha = await src.clone().extractChannel("alpha").toBuffer();
  return sharp({ create: { width, height, channels: 3, background: color } })
    .joinChannel(alpha)
    .png()
    .toBuffer();
}

/** Cached: the mark is the same drawing at every size. */
let markCache = null;

/**
 * The MEDIALUNA — the pastry from the logotype, FILLED, in cream, with its own
 * outlines left in as seams.
 *
 * Filling is not optional. The artwork is line art: measured, only ~17% of its
 * bounding box is opaque, and at 16px strokes that thin fall under a pixel and
 * dissolve into a faint ring. So the OUTSIDE gets flooded from the border, and
 * everything the flood can't reach becomes the solid shape. The original strokes
 * then go back on top in the tile colour, which is what keeps the lobes apart
 * instead of one blob.
 *
 * Two other marks were tried and dropped, so nobody repeats them: the whole
 * LOGOTYPE is a smudge at 16px (two lines of text), and the MASCOT has legs that
 * can't be separated — mascot.svg is five paths with the legs inside the body's,
 * and they pass behind the pastry, so every horizontal cut either leaves a stub
 * of leg or slices the croissant flat across the bottom.
 */
async function medialuna(px) {
  if (!markCache) {
    // Rasterize the vector big: the fill works on pixels, so the source
    // resolution is the ceiling on how clean the edges come out.
    const art = await sharp(Buffer.from(await medialunaSvg()))
      .resize(1024, 1024, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    // Trim to the drawing, then re-pad: the flood needs a way around the
    // outside, and the artboard's own margins would otherwise shrink the mark.
    const pad = 6;
    const glyph = await sharp(await sharp(art).trim({ threshold: 1 }).png().toBuffer())
      .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const { width: W, height: H } = glyph.info;

    const ink = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) ink[i] = glyph.data[i * 4 + 3] > 40 ? 1 : 0;

    const outside = new Uint8Array(W * H);
    const stack = [];
    const flood = (x, y) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const i = y * W + x;
      if (outside[i] || ink[i]) return;
      outside[i] = 1;
      stack.push(i);
    };
    for (let x = 0; x < W; x++) {
      flood(x, 0);
      flood(x, H - 1);
    }
    for (let y = 0; y < H; y++) {
      flood(0, y);
      flood(W - 1, y);
    }
    while (stack.length) {
      const i = stack.pop();
      const x = i % W;
      const y = (i / W) | 0;
      flood(x + 1, y);
      flood(x - 1, y);
      flood(x, y + 1);
      flood(x, y - 1);
    }

    const bodyAlpha = Buffer.alloc(W * H);
    const seamAlpha = Buffer.alloc(W * H);
    for (let i = 0; i < W * H; i++) {
      bodyAlpha[i] = outside[i] ? 0 : 255;
      seamAlpha[i] = ink[i] ? 255 : 0;
    }
    const raw1 = { raw: { width: W, height: H, channels: 1 } };
    const body = await sharp({ create: { width: W, height: H, channels: 3, background: CREAM } })
      .joinChannel(bodyAlpha, raw1)
      .png()
      .toBuffer();
    const seams = await sharp({ create: { width: W, height: H, channels: 3, background: MAROON } })
      .joinChannel(seamAlpha, raw1)
      .png()
      .toBuffer();
    // Two passes on purpose: trimming in the same chain runs before the
    // composite and shrinks the base out from under the overlay.
    const merged = await sharp(body).composite([{ input: seams }]).png().toBuffer();
    markCache = await sharp(merged).trim({ threshold: 1 }).png().toBuffer();
    const m = await sharp(markCache).metadata();
    const filled = bodyAlpha.reduce((a, v) => a + (v ? 1 : 0), 0);
    const strokes = seamAlpha.reduce((a, v) => a + (v ? 1 : 0), 0);
    console.log(`· medialuna ${m.width}×${m.height} — filled ${filled}px from ${strokes}px of outline`);
  }
  return sharp(markCache)
    .resize(px, px, { fit: "inside", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
}

/**
 * @param inner how much of the canvas the medialuna fills. The maskable stays
 *   much smaller: Android crops it to a circle, and only the inner 80% is
 *   guaranteed to survive.
 */
async function icon(out, size, { inner = 0.86, radiusRatio = 0.22 } = {}) {
  const art = await medialuna(Math.round(size * inner));
  const buf = await sharp(tile(size, radiusRatio))
    .composite([{ input: art, gravity: "center" }])
    .png()
    .toBuffer();
  await writeFile(out, buf);
  console.log(`✓ ${path.relative(root, out)} — ${size}×${size}`);
}

/**
 * The logotype in cream, for dark backgrounds. The footer paints the logo in
 * its own ink (#490000) on --maroon (#2e0808): a contrast ratio of 1.1:1, i.e.
 * a dark smudge on a dark background.
 *
 * Recoloured from logo-wordmark.png rather than rasterized from logo-cream.svg,
 * even though that SVG *is* the brand's cream lockup. The reason is boring and
 * good: the vector's lockup measures 3.10:1 and the PNG's 2.98:1, and the four
 * places that draw the logotype hard-code width/height. Sourcing the cream one
 * from the vector would put two different ratios for the same logo into the
 * codebase, for a result nobody can tell apart at 131px wide.
 */
async function creamWordmark() {
  const buf = await solidify(pub("logo-wordmark.png"), CREAM);
  const { width, height } = await sharp(buf).metadata();
  await writeFile(pub("logo-wordmark-cream.png"), buf);
  console.log(`✓ public/logo-wordmark-cream.png — ${width}×${height}`);
}

// src/app/icon.png and src/app/apple-icon.png are App Router file conventions:
// Next emits the <link> tags itself, with content hashes.
//
// IMPORTANT: they only work while layout.tsx has NO `icons` field in its
// metadata — an explicit one silently overrides the convention, and that is
// exactly why this site had no tab icon at all (it declared `icons.apple` and
// nothing else, so the tab fell back to the browser's default).
await icon(app("icon.png"), 32, { radiusRatio: 0.2 });
// iOS flattens transparency to black, so this one is opaque by construction.
await icon(app("apple-icon.png"), 180, { radiusRatio: 0.22 });
// Installed-app icons (public/manifest.webmanifest).
await icon(pub("icon-192.png"), 192);
await icon(pub("icon-512.png"), 512);
// Maskable: full bleed, no rounding — the platform does the shaping, and it
// crops to a circle, so `inner` is small enough to survive that.
await icon(pub("icon-maskable-512.png"), 512, { inner: 0.55, radiusRatio: 0 });
await creamWordmark();

// El encabezado de los correos se hornea a partir del logotipo crema de arriba,
// asi que si este cambia, aquel queda viejo.
console.log("→ el logotipo cambio: corre tambien `npm run email-header`");
