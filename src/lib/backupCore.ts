import { createHash } from "node:crypto";
import { Timestamp, GeoPoint, DocumentReference, Firestore } from "firebase-admin/firestore";

type Value = [string, unknown];
export interface BackupFile { version: 2; createdAt: number; documents: { path: string; value: Value }[]; sha256: string; }
const SKIP = new Set(["rateLimits", "adminPushTokens", "systemHealth", "socioEvidence"]);
const MAX_DOCUMENTS = 25_000;

/** Every map is tagged, so customer text resembling a type marker stays text. */
export function encodeBackup(value: unknown): Value {
  if (value === null) return ["null", null];
  if (typeof value === "string" || typeof value === "boolean") return [typeof value, value];
  if (typeof value === "number") return ["number", Number.isFinite(value) ? value : String(value)];
  if (value instanceof Timestamp) return ["timestamp", [value.seconds, value.nanoseconds]];
  if (value instanceof Date) return ["timestamp", [Math.floor(value.getTime() / 1000), (value.getTime() % 1000) * 1_000_000]];
  if (value instanceof GeoPoint) return ["geopoint", [value.latitude, value.longitude]];
  if (value instanceof DocumentReference) return ["reference", value.path];
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return ["bytes", Buffer.from(value).toString("base64")];
  if (Array.isArray(value)) return ["array", value.map(encodeBackup)];
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) return ["map", Object.keys(value).sort().map(k => [k, encodeBackup((value as Record<string, unknown>)[k])])];
  throw new Error("La copia encontró un tipo de dato no compatible; no se guardó una copia incompleta.");
}

export function decodeBackup(value: Value, db: Firestore): unknown {
  if (!Array.isArray(value) || value.length !== 2) throw new Error("Dato de copia inválido");
  const [tag, data] = value;
  if (tag === "null" && data === null) return null;
  if (tag === "string" && typeof data === "string") return data;
  if (tag === "boolean" && typeof data === "boolean") return data;
  if (tag === "number" && (typeof data === "number" || ["NaN", "Infinity", "-Infinity"].includes(String(data)))) return Number(data);
  if (tag === "timestamp" && Array.isArray(data) && data.length === 2) return new Timestamp(data[0], data[1]);
  if (tag === "geopoint" && Array.isArray(data) && data.length === 2) return new GeoPoint(data[0], data[1]);
  if (tag === "reference" && typeof data === "string" && validPath(data)) return db.doc(data);
  if (tag === "bytes" && typeof data === "string" && /^[A-Za-z0-9+/]*={0,2}$/.test(data)) return Buffer.from(data, "base64");
  if (tag === "array" && Array.isArray(data)) return data.map(v => decodeBackup(v, db));
  if (tag === "map" && Array.isArray(data)) {
    const entries = data.map(pair => { if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string") throw new Error("Mapa inválido"); return [pair[0], decodeBackup(pair[1], db)]; });
    if (new Set(entries.map(e => e[0])).size !== entries.length) throw new Error("Campos duplicados");
    return Object.fromEntries(entries);
  }
  throw new Error("Tipo de copia inválido");
}

function validPath(path: string) { const parts = path.split("/"); return parts.length % 2 === 0 && parts.every(p => p && p !== "." && p !== ".."); }
function digest(documents: BackupFile["documents"]) { return createHash("sha256").update(JSON.stringify(documents)).digest("hex"); }

export async function makeBackup(db: Firestore): Promise<BackupFile> {
  const documents: BackupFile["documents"] = [];
  async function collect(col: FirebaseFirestore.CollectionReference) {
    // listDocuments includes missing parent documents that still have children.
    const references = await col.listDocuments();
    if (references.length > MAX_DOCUMENTS) throw new Error("La colección supera el límite de esta copia.");
    for (let i = 0; i < references.length; i += 100) {
      const refs = references.slice(i, i + 100);
      const snapshots = await db.getAll(...refs);
      for (const doc of snapshots) {
        if (doc.exists) {
          if (documents.length >= MAX_DOCUMENTS) throw new Error("La base superó el límite de esta copia. Configura una copia administrada de Firestore.");
          documents.push({ path: doc.ref.path, value: encodeBackup(doc.data()) });
        }
      }
      const children = await Promise.all(refs.map(ref => ref.listCollections()));
      for (const collections of children) for (const child of collections) await collect(child);
    }
  }
  for (const col of await db.listCollections()) if (!SKIP.has(col.id)) await collect(col);
  documents.sort((a, b) => a.path.localeCompare(b.path));
  return { version: 2, createdAt: Date.now(), documents, sha256: digest(documents) };
}

export function readBackup(raw: string, db: Firestore): BackupFile {
  if (Buffer.byteLength(raw) > 50 * 1024 * 1024) throw new Error("La copia supera el tamaño permitido.");
  const file = JSON.parse(raw) as BackupFile;
  if (file.version !== 2) throw new Error("Esta copia es anterior al formato verificable. Crea una copia nueva.");
  if (!Number.isSafeInteger(file.createdAt) || !Array.isArray(file.documents) || file.documents.length > MAX_DOCUMENTS || file.sha256 !== digest(file.documents)) throw new Error("La copia no supera la comprobación de integridad.");
  const paths = new Set<string>();
  for (const doc of file.documents) {
    if (typeof doc.path !== "string" || !validPath(doc.path) || paths.has(doc.path) || doc.value?.[0] !== "map") throw new Error("La copia contiene una ruta inválida o repetida.");
    paths.add(doc.path); decodeBackup(doc.value, db);
  }
  return file;
}

/** Recovery rehearsal has a hard boundary: an empty, local demo emulator only. */
export async function restoreBackupInEmulator(projectId: string, raw: string) {
  const host = process.env.FIRESTORE_EMULATOR_HOST || "";
  if (!/^demo-[a-z0-9-]+$/.test(projectId) || !/^(127\.0\.0\.1|localhost):\d+$/.test(host)) throw new Error("La restauración de prueba solo se permite en un emulador local con proyecto demo.");
  const db = new Firestore({ projectId, host, ssl: false });
  try {
    if ((await db.listCollections()).length) throw new Error("El destino debe estar vacío.");
    const file = readBackup(raw, db);
    // A document can approach Firestore's 1 MiB limit. Eight per commit stays
    // below its 10 MiB request limit even when a valid export has large records.
    for (let i = 0; i < file.documents.length; i += 8) {
      const batch = db.batch();
      for (const doc of file.documents.slice(i, i + 8)) batch.create(db.doc(doc.path), decodeBackup(doc.value, db) as FirebaseFirestore.DocumentData);
      await batch.commit();
    }
    const restored = await makeBackup(db);
    if (restored.sha256 !== file.sha256 || restored.documents.length !== file.documents.length) throw new Error("La restauración no coincide con la copia original.");
    return { restored: file.documents.length, sha256: restored.sha256 };
  } finally {
    await db.terminate();
  }
}
