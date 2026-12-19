import "server-only";
import { adminDb } from "./firebase/admin";
import { hasDeliveryPhoto, PHOTO_LIFETIME } from "./deliveryPhoto";
import type { Order } from "./types";

export class PhotoError extends Error {
  constructor() { super("No se pudo adjuntar la foto. Elige otra o quítala para entregar sin foto."); }
}

// Re-encode the pixels, discarding EXIF (including coordinates), the file name and any trailing data.
export async function prepareDeliveryPhoto(value: unknown): Promise<Buffer | null> {
  if (value == null) return null;
  if (typeof value !== "string" || value.length > 2800000 || !/^data:image\/(jpeg|png|webp);base64,/.test(value)) throw new PhotoError();
  try {
    const { default: sharp } = await import("sharp");
    const image = sharp(Buffer.from(value.slice(value.indexOf(",") + 1), "base64"), { limitInputPixels: 20000000, failOn: "error" });
    const meta = await image.metadata();
    if (!["jpeg", "png", "webp"].includes(meta.format || "") || (meta.pages ?? 1) > 1) throw new PhotoError();
    const bytes = await image.rotate().resize(1080, 1080, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer();
    if (!bytes.length || bytes.length > 800000) throw new PhotoError();
    return bytes;
  } catch { throw new PhotoError(); }
}

// Keep the image out of order documents, shared lists, driver feeds and messages.
export function recordDeliveryPhoto(tx: FirebaseFirestore.Transaction, order: Order, to: number, now: number, photo?: Buffer | null) {
  if (photo && (order.fulfillment !== "delivery" || order.status !== 3 || to !== 4 || order.cancelledAt || order.paymentStatus === "refunded")) throw new PhotoError();
  if (photo) {
    tx.set(adminDb().doc("deliveryPhotos/" + order.id), { bytes: photo, at: now, expiresAt: now + PHOTO_LIFETIME });
    return { deliveryPhotoAt: now };
  }
  if (order.deliveryPhotoAt) {
    tx.delete(adminDb().doc("deliveryPhotos/" + order.id));
    return { deliveryPhotoAt: null };
  }
  return {};
}

export async function readDeliveryPhoto(order: Order) {
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin" };
  if (hasDeliveryPhoto(order)) {
    const data = (await adminDb().doc("deliveryPhotos/" + order.id).get()).data();
    if (data?.at === order.deliveryPhotoAt && data && data.expiresAt > Date.now() && Buffer.isBuffer(data.bytes)) {
      return new Response(new Uint8Array(data.bytes), { headers: { ...headers, "Content-Type": "image/jpeg" } });
    }
  }
  return new Response(null, { status: 404, headers });
}

export async function expireDeliveryPhotos(now: number) {
  const old = await adminDb().collection("deliveryPhotos").where("expiresAt", "<=", now).limit(50).get();
  for (const doc of old.docs) await doc.ref.delete({ lastUpdateTime: doc.updateTime });
}
