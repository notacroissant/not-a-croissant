"use client";

/**
 * Shrink a photo in the browser before uploading it.
 *
 * Phones shoot 4–12 MB images, so "pick a photo of the medialuna and upload it"
 * — the normal path — used to fail against the size check. Raising the limit
 * would be worse: the shop is a photo grid people open on a phone, and a 10 MB
 * product photo makes it crawl. So we resize and re-encode instead.
 *
 * Everything here is best-effort: if the browser lacks the APIs, or anything
 * throws, the ORIGINAL file is returned and the upload proceeds as before.
 * Compressing is an improvement, never a gate.
 */

export interface CompressOpts {
  /** Longest side after resizing, in pixels. */
  maxDim: number;
  /** JPEG quality, 0–1. */
  quality: number;
  /** Target size; below this the file is left alone. */
  maxBytes: number;
}

/** Product and site photos: small and fast is what matters. */
export const PHOTO_OPTS: CompressOpts = { maxDim: 1600, quality: 0.82, maxBytes: 900 * 1024 };

/**
 * Zelle receipts and invoices. These are documents — the whole point is that the
 * obrador can READ the amount and the date — so they keep more pixels and more
 * quality than a product photo.
 */
export const DOC_OPTS: CompressOpts = { maxDim: 2000, quality: 0.88, maxBytes: 1500 * 1024 };

/** How many quality steps we take before giving up on hitting maxBytes. */
const RETRIES = 3;

/** Scaled size that fits `maxDim` on the longest side, keeping the aspect ratio. */
export function targetDimensions(width: number, height: number, maxDim: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (!Number.isFinite(longest) || longest <= 0) return { width: 0, height: 0 };
  if (longest <= maxDim) return { width, height };
  const scale = maxDim / longest;
  // At least 1px per side — a sliver of an image is still an image.
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Whether it's worth touching this file at all. PDFs and anything that isn't an
 * image are left alone, and so is a PNG that already fits: re-encoding it to
 * JPEG would flatten its transparency against a white box for no gain.
 */
export function needsCompression(file: { type: string; size: number }, opts: CompressOpts): boolean {
  if (!file.type.startsWith("image/")) return false;
  if (file.type === "image/gif") return false; // would lose the animation
  // HEIC and other phone formats should be re-encoded to JPEG even if small.
  if (file.size <= opts.maxBytes && ["image/png", "image/webp"].includes(file.type)) return false;
  return true;
}

function canCompress(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof createImageBitmap === "function" &&
    typeof document !== "undefined" &&
    typeof HTMLCanvasElement !== "undefined"
  );
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

/** Same base name, .jpg extension — the bytes are JPEG now. */
function jpegName(name: string): string {
  return name.replace(/\.[^.]+$/, "") + ".jpg";
}

export async function compressImage(file: File, opts: CompressOpts): Promise<File> {
  if (!needsCompression(file, opts) || !canCompress()) return file;

  try {
    // `imageOrientation: "from-image"` applies the EXIF rotation, which is why
    // phone photos otherwise show up lying on their side.
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const { width, height } = targetDimensions(bitmap.width, bitmap.height, opts.maxDim);
    if (width === 0 || height === 0) {
      bitmap.close?.();
      return file;
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close?.();
      return file;
    }
    // JPEG has no alpha: paint a white base so a transparent PNG doesn't come
    // out with a black background.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();

    let quality = opts.quality;
    let blob = await toBlob(canvas, quality);
    for (let i = 0; i < RETRIES && blob && blob.size > opts.maxBytes; i++) {
      quality = Math.max(0.5, quality - 0.12);
      blob = await toBlob(canvas, quality);
    }
    if (!blob) return file;

    // A pathological source could compress to something bigger. Keep the winner.
    if (blob.size >= file.size) return file;
    return new File([blob], jpegName(file.name), { type: "image/jpeg", lastModified: Date.now() });
  } catch (e) {
    console.error("[imageCompress] falling back to the original file", e);
    return file;
  }
}
