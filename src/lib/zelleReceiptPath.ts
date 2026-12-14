const ID = /^[A-Za-z0-9_-]{1,128}$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const FILE = /^comprobante\.[a-z0-9]{2,8}$/;
const GRANT = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

/** Keep the existing Storage filename contract, but give each upload its own
 * object. A rejected replacement must never overwrite the verified receipt. */
export function zelleReceiptPath(uid: string, orderId: string, extension: string): string {
  if (!ID.test(uid) || !ID.test(orderId)) throw new Error("Pedido o sesión inválidos.");
  const ext = /^[a-z0-9]{2,8}$/.test(extension) ? extension : "jpg";
  return `zelle-proofs/${uid}/${orderId}--${crypto.randomUUID()}/comprobante.${ext}`;
}

/** Server-issued upload grant path (single immutable object per grant). */
export function zelleGrantedReceiptPath(uid: string, orderId: string, uploadId: string, extension: string): string {
  if (!ID.test(uid) || !ID.test(orderId) || !GRANT.test(uploadId) || !/^(?:jpg|jpeg|png|webp)$/.test(extension)) {
    throw new Error("Datos de comprobante inválidos.");
  }
  return `zelle-proofs/${uid}/${orderId}/${uploadId}/comprobante.${extension}`;
}

/** Accept historical object names and new grant-scoped, order-owned files. */
export function isZelleReceiptObjectPath(object: string, uid: string, orderId: string): boolean {
  if (!ID.test(uid) || !ID.test(orderId)) return false;
  const prefix = `zelle-proofs/${uid}/`;
  if (!object.startsWith(prefix)) return false;
  const parts = object.slice(prefix.length).split("/");
  if (parts.length === 3) return parts[0] === orderId && GRANT.test(parts[1]) && FILE.test(parts[2]);
  if (parts.length !== 2 || !FILE.test(parts[1])) return false;
  const folder = parts[0];
  return folder === orderId || (folder.startsWith(`${orderId}--`) && UUID.test(folder.slice(orderId.length + 2)));
}
