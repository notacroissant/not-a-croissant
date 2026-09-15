import "server-only";
import { getApps, initializeApp, cert, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import type { UserRole } from "@/lib/types";

/**
 * Firebase Admin SDK — server-only, lazily initialized so that importing this
 * module during `next build` doesn't require credentials. Routes call
 * adminDb()/adminAuth() at request time, when env vars are present.
 */
let cachedApp: App | null = null;

function getAdminApp(): App {
  if (cachedApp) return cachedApp;
  if (getApps().length) {
    cachedApp = getApps()[0]!;
    return cachedApp;
  }

  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  // Support keys pasted with literal "\n" in the env var.
  const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error(
      "Missing Firebase Admin credentials. Set FIREBASE_ADMIN_PROJECT_ID, FIREBASE_ADMIN_CLIENT_EMAIL, FIREBASE_ADMIN_PRIVATE_KEY."
    );
  }

  cachedApp = initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
  return cachedApp;
}

export function adminAuth(): Auth {
  return getAuth(getAdminApp());
}

export function adminDb(): Firestore {
  return getFirestore(getAdminApp());
}

/** Default Storage bucket (used by the daily backup). */
/**
 * El bucket del servidor. Con `preferido`, ese; si no, el de siempre.
 *
 * El parámetro existe para el respaldo nocturno: es la base de datos entera en
 * un fichero, y el bucket por defecto es el MISMO que sirve las fotos de la
 * tienda al navegador de cualquiera. Poder mandarlo a un bucket aparte
 * —FIREBASE_BACKUP_BUCKET— lo saca del alcance de las reglas de cliente sin
 * tocar nada más.
 */
export function adminBucket(preferido?: string) {
  const name =
    (preferido || "").trim() ||
    process.env.FIREBASE_STORAGE_BUCKET ||
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
    `${process.env.FIREBASE_ADMIN_PROJECT_ID}.appspot.com`;
  return getStorage(getAdminApp()).bucket(name);
}

/** Verify a Bearer ID token from the Authorization header; returns the decoded token or null. */
export async function verifyBearer(authHeader: string | null) {
  if (!authHeader?.startsWith("Bearer ")) return null;
  const token = authHeader.slice("Bearer ".length).trim();
  try {
    return await adminAuth().verifyIdToken(token);
  } catch {
    return null;
  }
}

/** The caller's role, straight from users/{uid} (server-owned, never client-written). */
export async function roleOfUid(uid: string): Promise<UserRole> {
  const snap = await adminDb().doc(`users/${uid}`).get();
  if (snap.data()?.guest === true) return "customer";
  const role = snap.exists ? String(snap.data()?.role ?? "customer") : "customer";
  return (["customer", "driver", "editor", "admin", "kitchen"] as string[]).includes(role) ? (role as UserRole) : "customer";
}

/** Verify the Bearer token AND that the caller is an admin. Returns the decoded token or null. */
export async function verifyAdmin(authHeader: string | null) {
  const decoded = await verifyBearer(authHeader);
  if (!decoded) return null;
  return (await roleOfUid(decoded.uid)) === "admin" ? decoded : null;
}

/**
 * Verify the token and that the caller holds one of `roles`, returning the
 * decoded token PLUS the role — routes shared by admins and editors need to
 * know which one is calling (an editor may edit a product but not its price).
 */
export async function verifyStaff(
  authHeader: string | null,
  roles: UserRole[]
): Promise<{ decoded: Awaited<ReturnType<typeof verifyBearer>>; role: UserRole } | null> {
  const decoded = await verifyBearer(authHeader);
  if (!decoded) return null;
  const role = await roleOfUid(decoded.uid);
  return roles.includes(role) ? { decoded, role } : null;
}

function emailInList(email: string | undefined | null, envVar: string | undefined): boolean {
  if (!email) return false;
  const list = (envVar ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.toLowerCase());
}

/** Admin (obrador) emails — full access, and can drive. */
export function isAdminEmail(email: string | undefined | null): boolean {
  return emailInList(email, process.env.ADMIN_EMAILS);
}

/** The configured admin emails (for notifications). */
export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
}

/** Driver emails — access the delivery panel only. */
export function isDriverEmail(email: string | undefined | null): boolean {
  return emailInList(email, process.env.DRIVER_EMAILS);
}
