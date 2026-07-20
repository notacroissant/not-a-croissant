"use client";

import {
  createContext,
  useContext,
  useEffect,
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
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type AuthProvider as FirebaseAuthProvider,
  type User,
} from "firebase/auth";
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc } from "firebase/firestore";
import { auth, db } from "@/lib/firebase/client";
import type { UserProfile } from "@/lib/types";

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  isAdmin: boolean;
  isDriver: boolean; // admins can drive too
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (name: string, email: string, password: string) => Promise<void>;
  signInGoogle: () => Promise<void>;
  signInApple: () => Promise<void>;
  logout: () => Promise<void>;
  getToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Popup OAuth is unreliable on mobile browsers (iOS/Safari/in-app) — use redirect there. */
function isMobile(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle|BlackBerry|Opera Mini|IEMobile/i.test(navigator.userAgent);
}

const POPUP_FALLBACK_CODES = new Set([
  "auth/popup-blocked",
  "auth/cancelled-popup-request",
  "auth/popup-closed-by-user",
  "auth/operation-not-supported-in-this-environment",
]);

/**
 * OAuth sign-in that works on mobile: redirect on phones, popup on desktop with
 * an automatic fallback to redirect if the popup is blocked/unsupported.
 */
async function oauthSignIn(provider: FirebaseAuthProvider) {
  if (isMobile()) {
    await signInWithRedirect(auth, provider);
    return; // page navigates away to the provider and back.
  }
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
      uid: user.uid,
      name: user.displayName ?? "",
      email: user.email ?? "",
      phone: user.phoneNumber ?? null,
      defaultPickup: null,
      notifyBatches: true,
      role: "customer",
      createdAt: serverTimestamp(),
    });
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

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
    if (!user) return;
    const unsub = onSnapshot(doc(db, "users", user.uid), (snap) => {
      if (snap.exists()) setProfile(snap.data() as UserProfile);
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
    isDriver: profile?.role === "admin" || profile?.role === "driver",
    signInEmail: async (email, password) => {
      await signInWithEmailAndPassword(auth, email, password);
    },
    signUpEmail: async (name, email, password) => {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      if (name) await updateProfile(cred.user, { displayName: name });
      await ensureProfile(cred.user);
    },
    signInGoogle: async () => {
      await oauthSignIn(new GoogleAuthProvider());
    },
    signInApple: async () => {
      await oauthSignIn(new OAuthProvider("apple.com"));
    },
    logout: async () => {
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
