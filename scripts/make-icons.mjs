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
// The icon is the MEDIALUNA on its own — the croissant drawn inside the
// logotype, lifted out and filled. Not the whole logotype (at 16px "NOT A
// CROISSANT" set in two lines is a smudge) and not the mascot (it has legs).
// See medialuna() for why each of those was tried and dropped.

import { writeFile } from "node:fs/promises";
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

/**
 * Locate the croissant drawn inside the logotype: it sits to the right of
 * "NOT A", above the word "CROISSANT". Found rather than hard-coded, by taking
 * the last block of content in the lockup's top half.
 */
async function glyphBox() {
  const src = sharp(pub("logo-wordmark.png")).ensureAlpha();
  const { data, info } = await src.raw().toBuffer({ resolveWithObject: true });
  const on = (x, y) => data[(y * info.width + x) * 4 + 3] > 40;
  const band = Math.round(info.height * 0.55); // above "CROISSANT"
  const runs = [];
  let cur = null;
  for (let x = 0; x < info.width; x++) {
    let filled = false;
    for (let y = 0; y < band && !filled; y++) filled = on(x, y);
    if (filled) {
      if (!cur) cur = { a: x };
      cur.b = x;
    } else if (cur) {
      runs.push(cur);
      cur = null;
    }
  }
  if (cur) runs.push(cur);
  const g = runs[runs.length - 1];
  let top = Infinity;
  let bot = -1;
  for (let y = 0; y < band; y++)
    for (let x = g.a; x <= g.b; x++)
      if (on(x, y)) {
        if (y < top) top = y;
        if (y > bot) bot = y;
      }
  return { left: g.a, top, width: g.b - g.a + 1, height: bot - top + 1 };
}

/** Cached: the mark is the same drawing at every size. */
let markCache = null;

/**
 * The MEDIALUNA: the croissant from the logotype, filled, in cream, with its
 * own outlines left in as seams.
 *
 * Why this one and not the mascot — the walking medialuna reads beautifully at
 * 512px, but its legs cannot be separated from its body (mascot.svg is five
 * paths and the legs live inside the same one), and they pass BEHIND the pastry,
 * so any horizontal cut either keeps a stub of leg or slices the croissant flat
 * across the bottom. Both were rendered and looked at. This glyph has no legs at
 * all.
 *
 * Why it has to be filled: measured, the glyph is only 17% opaque — it is line
 * art, and at 16px thin strokes fall under a pixel and dissolve into a faint
 * ring. So the outside gets flood-filled away and everything the flood cannot
 * reach becomes the solid shape. The original strokes then go back on top in the
 * tile colour, which is what keeps the lobes separate instead of one blob.
 */
async function medialuna(px) {
  if (!markCache) {
    const box = await glyphBox();
    // A transparent margin, so the flood fill has a way around the outside.
    const pad = 4;
    const glyph = await sharp(pub("logo-wordmark.png"))
      .extract(box)
      .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const { width: W, height: H } = glyph.info;

    const ink = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) ink[i] = glyph.data[i * 4 + 3] > 40 ? 1 : 0;

    // Flood the outside inwards from the border; ink blocks it.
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
 * @param inner how much of the canvas the medialuna fills. Without its legs the
 *   mark is wider than tall, so it needs more width than a square one would to
 *   avoid looking small. The maskable stays much smaller: Android crops it to a
 *   circle, and a wide mark's diagonal eats that margin fast.
 */
async function icon(out, size, { inner = 0.8, radiusRatio = 0.22 } = {}) {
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
