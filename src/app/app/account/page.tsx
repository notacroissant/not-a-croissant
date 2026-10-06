"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { doc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";
import { useI18n } from "@/context/I18nContext";
import type { Locale } from "@/lib/i18n";
import dynamic from "next/dynamic";
import SectionLabel from "@/components/ui/SectionLabel";
import GuestOrderNotice from "@/components/portal/GuestOrderNotice";
const SubscriptionCard = dynamic(() => import("@/components/portal/SubscriptionCard"), { loading: () => <OptionLoading /> });
const ReferralCard = dynamic(() => import("@/components/portal/ReferralCard"), { loading: () => <OptionLoading /> });
import { formatAddress } from "@/lib/format";
import type { DeliveryAddress } from "@/lib/types";
import { IconLabel } from "@/components/ui/Icon";
import styles from "./account.module.css";

function OptionLoading() {
  const { locale } = useI18n();
  return <p role="status" className={styles.loading}>{locale === "en" ? "Loading options…" : "Cargando opciones…"}</p>;
}

export default function AccountPage() {
  const { user, profile, isAdmin, isDriver, isGuest, logout } = useAuth();
  const { locale, setLocale, t } = useI18n();
  const router = useRouter(), en = locale === "en";
  const name = profile?.name || user?.displayName || t("account.customerFallback");
  const email = profile?.guestContactEmail || profile?.email || user?.email || "";
  const notify = profile?.notifyBatches ?? true;
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", defaultPickup: "" });
  const [saving, setSaving] = useState(false), [saved, setSaved] = useState(false);
  const [error, setError] = useState(""), [preferenceBusy, setPreferenceBusy] = useState(false);
  const [subscriptionOpen, setSubscriptionOpen] = useState(false), [referralOpen, setReferralOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  useEffect(() => {
    if (!editing) setForm({ name: profile?.name || "", phone: profile?.phone || "", defaultPickup: profile?.defaultPickup || "" });
  }, [profile, editing]);

  async function saveProfile() {
    if (!user || !form.name.trim()) return;
    setSaving(true); setSaved(false); setError("");
    try {
      await updateDoc(doc(db, "users", user.uid), { name: form.name.trim(), phone: form.phone.trim() || null, defaultPickup: form.defaultPickup.trim() || null });
      setSaved(true); setEditing(false);
    } catch { setError(t("common.genericError")); } finally { setSaving(false); }
  }
  async function toggleNotify() {
    if (!user || preferenceBusy) return;
    setPreferenceBusy(true); setError("");
    try { await updateDoc(doc(db, "users", user.uid), { notifyBatches: !notify }); }
    catch { setError(t("common.genericError")); } finally { setPreferenceBusy(false); }
  }
  async function chooseLocale(l: Locale) {
    if (preferenceBusy) return;
    setPreferenceBusy(true); setError("");
    try { if (user) await updateDoc(doc(db, "users", user.uid), { locale: l }); setLocale(l); }
    catch { setError(t("common.genericError")); } finally { setPreferenceBusy(false); }
  }
  async function doLogout() {
    setLoggingOut(true); setError("");
    try { await logout(); router.replace("/login"); }
    catch { setError(t("common.genericError")); setLoggingOut(false); }
  }

  return <>
    <div className={`pane-narrow ${styles.page}`}>
      <header className={styles.heading}><h1>{t("account.title")}</h1><Link href="/app/orders">{en ? "View orders" : "Ver pedidos"} →</Link></header>
      <GuestOrderNotice />
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <section className={styles.identity} aria-label={en ? "Your account" : "Tu cuenta"}>
        <div className={styles.avatar} aria-hidden="true">{name.charAt(0).toUpperCase()}</div>
        <div><strong>{name}</strong><p>{email}</p>{isGuest && <span className={styles.badge}>{en ? "Guest" : "Invitado"}</span>}</div>
      </section>
      <nav className={styles.shortcuts} aria-label={en ? "Account shortcuts" : "Accesos de tu cuenta"}>
        <Link href="/app/orders"><strong>{en ? "My orders" : "Mis pedidos"} →</strong><span>{en ? "Status, payments and receipts" : "Estado, pagos y comprobantes"}</span></Link>
        <Link href="/socio"><strong>SOCIO →</strong><span>{en ? "Membership card and application status" : "Carnet y estado de tu solicitud"}</span></Link>
      </nav>

      <details className={styles.disclosure}><summary>{en ? "Personal details" : "Datos personales"}</summary>
      <section className={styles.section} aria-labelledby="account-details">
        <header className={styles.sectionHeader}><h2 id="account-details">{en ? "Personal details" : "Datos personales"}</h2>{!editing && <button className="btn" onClick={() => { setEditing(true); setSaved(false); setError(""); }}>{t("common.edit")}</button>}</header>
        {!editing ? <>
          <Row label={t("account.nameRow")} value={profile?.name || "—"} border />
          <Row label={t("account.phoneRow")} value={profile?.phone || t("account.noPhone")} border />
          <Row label={t("account.pickupRow")} value={profile?.defaultPickup || t("account.noPickup")} />
        </> : <form className={styles.form} onSubmit={e => { e.preventDefault(); void saveProfile(); }}>
          <Field label={t("account.fieldName")} value={form.name} onChange={name => setForm(f => ({...f, name}))} placeholder={t("account.namePlaceholder")} />
          <Field label={t("account.fieldPhone")} value={form.phone} onChange={phone => setForm(f => ({...f, phone}))} placeholder={t("common.phonePlaceholder")} />
          <Field label={t("account.fieldPickup")} value={form.defaultPickup} onChange={defaultPickup => setForm(f => ({...f, defaultPickup}))} placeholder={t("account.pickupPlaceholder")} />
          <div className={styles.actions}><button type="submit" className="btn btn-primary" disabled={saving || !form.name.trim()}>{saving ? t("common.saving") : t("common.save")}</button><button type="button" className="btn" disabled={saving} onClick={() => { setEditing(false); setError(""); }}>{t("common.cancel")}</button></div>
        </form>}
        {saved && <p role="status" className={styles.feedback}>{t("account.saved")}</p>}
      </section>
      </details>
      {user && <details className={styles.disclosure}><summary>{en ? "Delivery address" : "Dirección de entrega"}</summary><AddressCard uid={user.uid} initial={profile?.address ?? null} /></details>}

      <details className={styles.disclosure}><summary>{en ? "Language and notifications" : "Idioma y notificaciones"}</summary>
      <section className={styles.section} aria-labelledby="account-preferences">
        <header className={styles.sectionHeader}><h2 id="account-preferences">{en ? "Preferences" : "Preferencias"}</h2></header>
        <div className={styles.preference}><IconLabel name="globe" size={16}>{t("account.language")}</IconLabel><div className={styles.actions} role="group" aria-label={t("account.language")}>{([["es", "Español"], ["en", "English"]] as [Locale,string][]).map(([code,label]) => <button key={code} className={`btn ${locale === code ? "btn-primary" : ""}`} aria-pressed={locale === code} disabled={preferenceBusy} onClick={() => void chooseLocale(code)}>{label}</button>)}</div></div>
        <div className={styles.preference}><IconLabel name="bell" size={16}>{t("account.notify")}</IconLabel><button role="switch" aria-checked={notify} aria-label={t("account.notify")} className={`btn ${notify ? "btn-primary" : ""}`} disabled={preferenceBusy || !user} onClick={() => void toggleNotify()}>{notify ? t("account.on") : t("account.off")}</button></div>
      </section>

      </details>
      {!isGuest && <section className={styles.extras} aria-label={en ? "More account options" : "Más opciones de tu cuenta"}>
        <details className={styles.disclosure} onToggle={e => setSubscriptionOpen(e.currentTarget.open)}><summary>{t("account.subTitle")}</summary>{subscriptionOpen && <SubscriptionCard />}</details>
        <details className={styles.disclosure} onToggle={e => setReferralOpen(e.currentTarget.open)}><summary>{t("account.refTitle")}</summary>{referralOpen && <ReferralCard />}</details>
      </section>}
      {(isAdmin || isDriver || profile?.role === "kitchen") && <details className={styles.disclosure}>
        <summary>{en ? "Team tools" : "Herramientas del equipo"}</summary><div className={styles.team}>
          {(isAdmin || profile?.role === "kitchen") && <Link prefetch={false} className="btn" href="/app/obrador">{en ? "Kitchen hub" : "Hub del obrador"}</Link>}
          {isAdmin && <Link prefetch={false} className="btn" href="/app/admin">{t("account.adminLink")}</Link>}
          {isDriver && <Link prefetch={false} className="btn" href="/app/driver">{t("account.driverLink")}</Link>}
        </div>
      </details>}
      <button onClick={() => void doLogout()} disabled={loggingOut} className={`btn ${styles.logout}`}>{loggingOut ? "…" : t("account.logout")}</button>
    </div>
  </>;
}

function AddressCard({ uid, initial }: { uid: string; initial: DeliveryAddress | null }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [a, setA] = useState({
    line1: initial?.line1 || "",
    line2: initial?.line2 || "",
    city: initial?.city || "New York",
    zip: initial?.zip || "",
    instructions: initial?.instructions || "",
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  // Sync when the profile loads (or changes) and we're not mid-edit.
  useEffect(() => {
    if (!editing) {
      setA({
        line1: initial?.line1 || "",
        line2: initial?.line2 || "",
        city: initial?.city || "New York",
        zip: initial?.zip || "",
        instructions: initial?.instructions || "",
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial, editing]);

  const canSave = a.line1.trim() !== "" && a.city.trim() !== "" && a.zip.trim() !== "";

  async function save() {
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      const address: DeliveryAddress = {
        line1: a.line1.trim(),
        line2: a.line2.trim() || null,
        city: a.city.trim() || "New York",
        zip: a.zip.trim(),
        instructions: a.instructions.trim() || null,
        // Coords are resolved at checkout via the map picker.
        lat: a.line1.trim() === initial?.line1 && a.city.trim() === initial?.city && a.zip.trim() === initial?.zip ? initial.lat ?? null : null,
        lng: a.line1.trim() === initial?.line1 && a.city.trim() === initial?.city && a.zip.trim() === initial?.zip ? initial.lng ?? null : null,
      };
      await updateDoc(doc(db, "users", uid), { address });
      setSaved(true);
      setEditing(false);
      setTimeout(() => setSaved(false), 2500);
    } catch { setError(t("common.genericError")); } finally {
      setSaving(false);
    }
  }

  const hasAddr = !!(initial && initial.line1);

  return (
    <div className="card" style={{ overflow: "hidden", flex: "none" }}>
      <div style={{ padding: "13px 18px 4px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <SectionLabel>{t("delivery.addressTitle")}</SectionLabel>
        {!editing && (
          <button onClick={() => setEditing(true)} className="btn" style={{ background: "transparent", color: "var(--terracotta)", padding: "8px 10px", margin: "-4px -2px", fontSize: 12.5, fontWeight: 700 }}>
            {hasAddr ? t("common.edit") : t("account.addAddress")}
          </button>
        )}
      </div>

      {error && <p role="alert" className={styles.error}>{error}</p>}
      {!editing ? (
        <div style={{ padding: "4px 18px 16px", fontSize: 13.5, color: hasAddr ? "var(--ink)" : "var(--text-faint)" }}>
          {hasAddr ? formatAddress(initial as DeliveryAddress) : t("account.noAddress")}
          {saved && <div style={{ fontSize: 12, color: "var(--terracotta)", fontWeight: 700, marginTop: 6 }}>{t("account.saved")}</div>}
        </div>
      ) : (
        <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
          <Field label={t("delivery.street")} value={a.line1} onChange={(v) => setA((s) => ({ ...s, line1: v }))} placeholder={t("delivery.streetPlaceholder")} />
          <Field label={t("delivery.unit")} value={a.line2} onChange={(v) => setA((s) => ({ ...s, line2: v }))} placeholder={t("delivery.unitPlaceholder")} />
          <div style={{ display: "flex", gap: 10 }}>
            <div style={{ flex: 2 }}>
              <Field label={t("delivery.city")} value={a.city} onChange={(v) => setA((s) => ({ ...s, city: v }))} placeholder={t("delivery.cityPlaceholder")} />
            </div>
            <div style={{ flex: 1 }}>
              <Field label={t("delivery.zip")} value={a.zip} onChange={(v) => setA((s) => ({ ...s, zip: v }))} placeholder={t("delivery.zipPlaceholder")} />
            </div>
          </div>
          <Field label={t("delivery.instructions")} value={a.instructions} onChange={(v) => setA((s) => ({ ...s, instructions: v }))} placeholder={t("delivery.instructionsPlaceholder")} />
          <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
            <button onClick={save} className="btn btn-terracotta" disabled={saving || !canSave} style={{ flex: 1, padding: 12, fontSize: 13.5 }}>
              {saving ? t("common.saving") : t("delivery.saveAddress")}
            </button>
            <button disabled={saving} onClick={() => { setEditing(false); setError(""); }} className="btn" style={{ padding: 12, fontSize: 13.5, background: "transparent", border: "1px solid rgb(var(--ink-rgb) / .25)", color: "rgb(var(--ink-rgb) / .7)" }}>
              {t("common.cancel")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <label style={{ display: "block" }}>
      <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 5 }}>
        {label}
      </div>
      <input className="field" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function Row({ label, value, border }: { label: React.ReactNode; value: string; border?: boolean }) {
  return (
    <div
      style={{
        padding: "15px 18px",
        borderBottom: border ? "1px solid rgb(var(--ink-rgb) / .08)" : "none",
        display: "flex",
        justifyContent: "space-between",
        gap: 16,
        flexWrap: "wrap",
        overflowWrap: "anywhere",
        fontSize: 14,
      }}
    >
      <span style={{ fontWeight: 600 }}>{label}</span>
      <span style={{ color: "var(--text-faint)", fontSize: 13 }}>{value}</span>
    </div>
  );
}
