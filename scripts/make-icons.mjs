// Generates the brand's icon set from the two source assets in public/.
// Run with `npm run icons` after changing the logo or the mascot.
//
// Why this exists as a script instead of "some PNGs someone made once": every
// icon in this repo used to be `logo.png` — a 2001×2001 square in which the
// mark occupies 20% of the height — dropped into a square canvas. The result
// was a wordmark too small to read at any icon size, and a 192px one with
// "CROISSANT" clipped off the bottom edge. The rules that avoid repeating that
// are written down below as code.
//
// The icon is the MEDIALUNA on its own (public/medialuna.svg, the sticker from
// the brand kit). Not the whole logotype — at 16px "NOT A CROISSANT" set in two
// lines is a smudge — and not the mascot, which has legs. See medialuna().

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
/** The brand artwork's dark ink (logotype and stickers alike). */
const INK = "#490000";
/** The light fill inside the sticker artwork. */
const STICKER_FILL = "#f6ddbe";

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
 * The MEDIALUNA, inverted: what the artwork draws in dark ink becomes cream,
 * and its cream fills drop back to the tile colour.
 *
 * `public/medialuna.svg` is the sticker from the brand kit (02_Stickers) — the
 * pastry on its own. Two things that were tried first and did not work, so
 * nobody repeats them: the LOGOTYPE is unreadable at 16px (two lines of text),
 * and the MASCOT has legs that can't be removed — mascot.svg is five paths with
 * the legs inside the body's, and they pass behind the pastry, so every
 * horizontal cut either leaves a stub or slices the croissant flat.
 *
 * The inversion is needed because the sticker is drawn for a light background:
 * dropped on the maroon tile as-is, the body would vanish into it.
 */
async function medialuna(px) {
  if (!markCache) {
    const raw = await readFile(pub("medialuna.svg"), "utf8");
    const svg = raw.replaceAll(INK, "__D__").replaceAll(STICKER_FILL, MAROON).replaceAll("__D__", CREAM);
    const big = await sharp(Buffer.from(svg))
      .resize(1024, 1024, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    // Its 1000×1000 viewBox has empty margins — the same trap the logo fell
    // into. Without this trim, asking for 86% of the tile gets you far less.
    markCache = await sharp(big).trim({ threshold: 1 }).png().toBuffer();
    const m = await sharp(markCache).metadata();
    console.log(`· medialuna ${m.width}×${m.height}`);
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
