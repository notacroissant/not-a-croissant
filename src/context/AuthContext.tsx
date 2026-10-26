"use client";
import { ContactValidationError } from "@/lib/checkoutContact";
import { customerErrorMessage } from "@/lib/i18n/customerError";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  GoogleAuthProvider,
  OAuthProvider,
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  onIdTokenChanged,
  signInWithEmailAndPassword,
  signInWithCustomToken,
  sendEmailVerification,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type AuthProvider as FirebaseAuthProvider,
  type User,
} from "firebase/auth";
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc } from "firebase/firestore";
import { auth, db } from "@/lib/firebase/client";
import { normalizeLocale } from "@/lib/i18n";
import { removeDevicePush } from "@/lib/devicePush";
import { requestPasswordReset } from "@/lib/requestPasswordReset";
import type { UserProfile } from "@/lib/types";

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  isAdmin: boolean;
  isGuest: boolean;
  openGuest: (token: string) => Promise<void>;
  beginGuest: (contact: { name: string; email: string; phone: string; locale: string }) => Promise<string>;
  isDriver: boolean; // admins can drive too
  /** Catalog content + announcements only — no orders, customers or money. */
  isEditor: boolean;
  /** Anyone who gets into the admin panel at all (each sees a different slice). */
  isStaff: boolean;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (name: string, email: string, password: string) => Promise<void>;
  resetPassword: (email: string, locale: string, next: string) => Promise<void>;
  signInGoogle: () => Promise<void>;
  signInApple: () => Promise<void>;
  logout: () => Promise<void>;
  getToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const POPUP_FALLBACK_CODES = new Set([
  "auth/popup-blocked",
  "auth/cancelled-popup-request",
  "auth/operation-not-supported-in-this-environment",
]);

/**
 * OAuth sign-in via popup (works on iOS Safari through postMessage, unlike
 * signInWithRedirect which loses its session to Safari's cross-site storage
 * blocking). Falls back to redirect only if the popup is truly blocked.
 */
async function oauthSignIn(provider: FirebaseAuthProvider) {
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    const code = (e as { code?: string })?.code || "";
    if (POPUP_FALLBACK_CODES.has(code)) {
      await signInWithRedirect(auth, provider);
      return;
    }
    throw e;
  }
}

/** Create the Firestore user profile doc on first sign-in if it doesn't exist. */
async function ensureProfile(user: User) {
  const ref = doc(db, "users", user.uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, {
      name: user.displayName ?? "",
      email: user.email ?? "",
      phone: user.phoneNumber ?? null,
      defaultPickup: null,
      address: null,
      notifyBatches: true,
      // Seed language from the browser at first sign-in; the user can change it.
      locale: normalizeLocale(typeof navigator !== "undefined" ? navigator.language : null) ?? "es",
      role: "customer",
      createdAt: serverTimestamp(),
    });
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  /**
   * The uid whose profile doc we have actually seen exist. It's what tells a
   * DELETED account ("it was there, now it isn't") apart from a BRAND-NEW one
   * ("it isn't there yet") — the profile listener can fire before
   * `ensureProfile` has finished writing.
   */
  const seenProfile = useRef<string | null>(null);

  // Complete a redirect-based sign-in when the page loads back from the provider.
  // onAuthStateChanged handles the user/profile; this just surfaces any error.
  useEffect(() => {
    getRedirectResult(auth).catch((e) => console.error("[auth] redirect sign-in failed", e));
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u) {
        try {
          await ensureProfile(u);
          // Ask the server to promote this account if its email is in ADMIN_EMAILS.
          const token = await u.getIdToken();
          void fetch("/api/ensure-admin", {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
          }).catch(() => {});
        } catch (e) {
          console.error("ensureProfile failed", e);
        }
      } else {
        setProfile(null);
      }
      setLoading(false);
    });
    return unsub;
  }, []);

  // Live-subscribe to the profile doc so role/pickup changes reflect immediately.
  useEffect(() => {
    if (!user) {
      seenProfile.current = null;
      return;
    }
    const unsub = onSnapshot(doc(db, "users", user.uid), (snap) => {
      if (snap.exists()) {
        seenProfile.current = user.uid;
        setProfile({ ...snap.data(), uid: user.uid } as UserProfile);
        return;
      }
      // The doc is GONE. Never keep the last value: an admin whose account was
      // just deleted would keep `isAdmin` in this tab until they reloaded.
      setProfile(null);
      // It existed a moment ago and now doesn't — the account was deleted, so
      // end the session instead of leaving them on a panel that can never load.
      // `seenProfile` is what makes this safe on a FIRST sign-in, where this
      // listener legitimately fires before ensureProfile() has written the doc.
      if (seenProfile.current === user.uid) {
        seenProfile.current = null;
        void signOut(auth);
      }
    });
    return unsub;
  }, [user]);

  // Keep a fresh token (custom claims for admin may update).
  useEffect(() => onIdTokenChanged(auth, () => {}), []);

  const value: AuthContextValue = {
    user,
    profile,
    loading,
    isAdmin: profile?.role === "admin",
    isGuest: profile ? profile.guest === true : !!user?.uid.startsWith("guest_"),
    openGuest: async (token) => { await signInWithCustomToken(auth, token); },
    beginGuest: async (contact) => {
      const existing = auth.currentUser ? await auth.currentUser.getIdToken() : null;
      const response = await fetch("/api/guest/session", { method: "POST", headers: { "Content-Type": "application/json", ...(existing ? { Authorization: `Bearer ${existing}` } : {}) }, body: JSON.stringify(contact) });
      const data = await response.json();
      if (!response.ok && ["name", "email", "phone"].includes(data.field)) throw new ContactValidationError(data.field, data.error);
      if (!response.ok) throw new Error(customerErrorMessage(data.error, contact.locale === "en" ? "en" : "es", contact.locale === "en" ? "We couldn’t start your checkout. Please try again." : "No se pudo iniciar la compra."));
      const credential = await signInWithCustomToken(auth, data.customToken);
      return credential.user.getIdToken();
    },
    isDriver: profile?.role === "admin" || profile?.role === "driver",
    isEditor: profile?.role === "editor",
    isStaff: profile?.role === "admin" || profile?.role === "editor",
    signInEmail: async (email, password) => {
      await signInWithEmailAndPassword(auth, email, password);
    },
    signUpEmail: async (name, email, password) => {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      if (name) await updateProfile(cred.user, { displayName: name });
      await ensureProfile(cred.user);
      if (name) await setDoc(doc(db, "users", cred.user.uid), { name }, { merge: true });
      await sendEmailVerification(cred.user).catch(() => {});
    },
    resetPassword: requestPasswordReset,
    signInGoogle: async () => {
      await oauthSignIn(new GoogleAuthProvider());
    },
    signInApple: async () => {
      await oauthSignIn(new OAuthProvider("apple.com"));
    },
    logout: async () => {
      await removeDevicePush(auth.currentUser ? await auth.currentUser.getIdToken() : null).catch(() => {});
      await signOut(auth);
    },
    getToken: async () => (auth.currentUser ? auth.currentUser.getIdToken() : null),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}



