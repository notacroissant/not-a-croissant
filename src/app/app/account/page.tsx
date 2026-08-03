"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { doc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";
import { useI18n } from "@/context/I18nContext";
import type { Locale } from "@/lib/i18n";
import PageHeader from "@/components/ui/PageHeader";
import SectionLabel from "@/components/ui/SectionLabel";
import { formatAddress } from "@/lib/format";
import type { DeliveryAddress } from "@/lib/types";

export default function AccountPage() {
  const { user, profile, isAdmin, isDriver, logout } = useAuth();
  const { locale, setLocale, t } = useI18n();
  const router = useRouter();

  const name = profile?.name || user?.displayName || "Cliente";
  const email = profile?.email || user?.email || "";
  const notify = profile?.notifyBatches ?? true;

  // Editable profile fields (seeded from the live profile).
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", defaultPickup: "" });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (profile) {
      setForm({
        name: profile.name || "",
        phone: profile.phone || "",
        defaultPickup: profile.defaultPickup || "",
      });
    }
  }, [profile]);

  async function saveProfile() {
    if (!user) return;
    setSaving(true);
    setSaved(false);
    try {
      await updateDoc(doc(db, "users", user.uid), {
        name: form.name.trim(),
        phone: form.phone.trim() || null,
        defaultPickup: form.defaultPickup.trim() || null,
      });
      setSaved(true);
      setEditing(false);
      setTimeout(() => setSaved(false), 2500);
    } finally {
      setSaving(false);
    }
  }

  async function toggleNotify() {
    if (!user) return;
    await updateDoc(doc(db, "users", user.uid), { notifyBatches: !notify });
  }

  async function chooseLocale(l: Locale) {
    setLocale(l); // applies instantly (also for guests) + remembers the choice
    if (user) await updateDoc(doc(db, "users", user.uid), { locale: l });
  }

  async function doLogout() {
    await logout();
    router.replace("/login");
  }

  return (
    <>
      <PageHeader eyebrow="Vos" title="Mi cuenta" subtitle={name} />
      <div style={{ padding: "8px 20px 20px", flex: 1, display: "flex", flexDirection: "column", gap: 12, overflowY: "auto" }}>
        {/* profile card */}
        <div className="card" style={{ padding: 18, display: "flex", gap: 14, alignItems: "center", flex: "none" }}>
          <div style={{ width: 52, height: 52, borderRadius: "50%", background: "var(--cream-alt)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22 }}>
            {name.charAt(0).toUpperCase() || "👩"}
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>{name}</div>
            <div style={{ fontSize: 12.5, color: "rgba(59,10,10,.6)" }}>{email}</div>
          </div>
        </div>

        {/* editable profile */}
        <div className="card" style={{ overflow: "hidden", flex: "none" }}>
          {!editing ? (
            <>
              <div style={{ padding: "13px 18px 4px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "rgba(59,10,10,.55)" }}>
                  Datos
                </span>
                <button onClick={() => setEditing(true)} className="btn" style={{ background: "transparent", color: "var(--terracotta)", padding: "4px 8px", fontSize: 12.5, fontWeight: 700 }}>
                  Editar
                </button>
              </div>
              <Row label="👤 Nombre" value={profile?.name || "—"} border />
              <Row label="📞 Teléfono" value={profile?.phone || "Sin teléfono"} border />
              <Row label="📍 Pickup favorito" value={profile?.defaultPickup || "Sin definir"} border />
              {saved && (
                <div style={{ padding: "8px 18px", fontSize: 12, color: "var(--terracotta)", fontWeight: 700 }}>✓ Guardado</div>
              )}
            </>
          ) : (
            <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
              <Field label="Nombre" value={form.name} onChange={(v) => setForm((f) => ({ ...f, name: v }))} placeholder="Tu nombre" />
              <Field label="Teléfono" value={form.phone} onChange={(v) => setForm((f) => ({ ...f, phone: v }))} placeholder="+1 555 123 4567" />
              <Field label="Pickup favorito" value={form.defaultPickup} onChange={(v) => setForm((f) => ({ ...f, defaultPickup: v }))} placeholder="Ej. Williamsburg" />
              <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                <button onClick={saveProfile} className="btn btn-terracotta" disabled={saving} style={{ flex: 1, padding: 12, fontSize: 13.5 }}>
                  {saving ? "Guardando…" : "Guardar"}
                </button>
                <button onClick={() => setEditing(false)} className="btn" style={{ padding: 12, fontSize: 13.5, background: "transparent", border: "1px solid rgba(59,10,10,.25)", color: "rgba(59,10,10,.7)" }}>
                  Cancelar
                </button>
              </div>
            </div>
          )}
          <div style={{ padding: "15px 18px", display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 14, borderTop: "1px solid rgba(59,10,10,.08)" }}>
            <span style={{ fontWeight: 600 }}>🔔 Avisos de horneada</span>
            <button
              onClick={toggleNotify}
              className="btn"
              style={{
                background: notify ? "var(--terracotta)" : "rgba(59,10,10,.12)",
                color: notify ? "#fff" : "rgba(59,10,10,.6)",
                padding: "6px 14px",
                fontSize: 12.5,
              }}
            >
              {notify ? "Activados" : "Desactivados"}
            </button>
          </div>
          <div style={{ padding: "15px 18px", display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 14, borderTop: "1px solid rgba(59,10,10,.08)" }}>
            <span style={{ fontWeight: 600 }}>🌐 {t("account.language")}</span>
            <div style={{ display: "flex", gap: 6 }}>
              {([["es", "Español"], ["en", "English"]] as [Locale, string][]).map(([code, label]) => (
                <button
                  key={code}
                  onClick={() => chooseLocale(code)}
                  className="btn"
                  style={{
                    background: locale === code ? "var(--terracotta)" : "rgba(59,10,10,.12)",
                    color: locale === code ? "#fff" : "rgba(59,10,10,.6)",
                    padding: "6px 14px",
                    fontSize: 12.5,
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* saved delivery address (pre-fills the delivery checkout) */}
        {user && <AddressCard uid={user.uid} initial={profile?.address ?? null} />}

        {/* subscription teaser */}
        <div style={{ background: "var(--cream-alt)", borderRadius: 18, padding: 18, flex: "none" }}>
          <div style={{ fontWeight: 700, fontSize: 14.5 }}>🥐 Suscripción semanal</div>
          <div style={{ fontSize: 12.5, color: "rgba(59,10,10,.65)", marginTop: 4, lineHeight: 1.5 }}>
            Caja recurrente en tu puerta. Próximamente — te avisamos primero.
          </div>
        </div>

        {isAdmin && (
          <Link
            href="/app/admin"
            className="btn btn-primary"
            style={{ textAlign: "center", padding: 14, fontSize: 13.5, flex: "none" }}
          >
            🔥 Ir al panel del obrador
          </Link>
        )}
        {isDriver && (
          <Link
            href="/app/driver"
            className="btn"
            style={{ textAlign: "center", padding: 14, fontSize: 13.5, background: "var(--terracotta)", color: "#fff", flex: "none" }}
          >
            🚗 Panel de reparto
          </Link>
        )}

        <button
          onClick={doLogout}
          className="btn"
          style={{
            marginTop: "auto",
            flexShrink: 0,
            textAlign: "center",
            border: "1px solid rgba(59,10,10,.25)",
            background: "transparent",
            borderRadius: 999,
            padding: 14,
            fontSize: 13.5,
            color: "rgba(59,10,10,.7)",
          }}
        >
          Cerrar sesión
        </button>
      </div>
    </>
  );
}

function AddressCard({ uid, initial }: { uid: string; initial: DeliveryAddress | null }) {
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
  }, [initial]);

  const canSave = a.line1.trim() !== "" && a.city.trim() !== "" && a.zip.trim() !== "";

  async function save() {
    setSaving(true);
    setSaved(false);
    try {
      const address: DeliveryAddress = {
        line1: a.line1.trim(),
        line2: a.line2.trim() || null,
        city: a.city.trim() || "New York",
        zip: a.zip.trim(),
        instructions: a.instructions.trim() || null,
        // Coords are resolved at checkout via the map picker.
        lat: initial?.lat ?? null,
        lng: initial?.lng ?? null,
      };
      await updateDoc(doc(db, "users", uid), { address });
      setSaved(true);
      setEditing(false);
      setTimeout(() => setSaved(false), 2500);
    } finally {
      setSaving(false);
    }
  }

  const hasAddr = !!(initial && initial.line1);

  return (
    <div className="card" style={{ overflow: "hidden", flex: "none" }}>
      <div style={{ padding: "13px 18px 4px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <SectionLabel>Dirección de entrega</SectionLabel>
        {!editing && (
          <button onClick={() => setEditing(true)} className="btn" style={{ background: "transparent", color: "var(--terracotta)", padding: "4px 8px", fontSize: 12.5, fontWeight: 700 }}>
            {hasAddr ? "Editar" : "Agregar"}
          </button>
        )}
      </div>

      {!editing ? (
        <div style={{ padding: "4px 18px 16px", fontSize: 13.5, color: hasAddr ? "var(--ink)" : "rgba(59,10,10,.55)" }}>
          {hasAddr ? formatAddress(initial as DeliveryAddress) : "Sin dirección guardada — agregala para pedir más rápido."}
          {saved && <div style={{ fontSize: 12, color: "var(--terracotta)", fontWeight: 700, marginTop: 6 }}>✓ Guardado</div>}
        </div>
      ) : (
        <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
          <Field label="Calle y número" value={a.line1} onChange={(v) => setA((s) => ({ ...s, line1: v }))} placeholder="1690 Lexington Avenue" />
          <Field label="Depto / piso / timbre" value={a.line2} onChange={(v) => setA((s) => ({ ...s, line2: v }))} placeholder="Apt 4B (opcional)" />
          <div style={{ display: "flex", gap: 10 }}>
            <div style={{ flex: 2 }}>
              <Field label="Ciudad" value={a.city} onChange={(v) => setA((s) => ({ ...s, city: v }))} placeholder="New York" />
            </div>
            <div style={{ flex: 1 }}>
              <Field label="ZIP" value={a.zip} onChange={(v) => setA((s) => ({ ...s, zip: v }))} placeholder="10029" />
            </div>
          </div>
          <Field label="Indicaciones" value={a.instructions} onChange={(v) => setA((s) => ({ ...s, instructions: v }))} placeholder="Timbre roto, llamar al llegar (opcional)" />
          <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
            <button onClick={save} className="btn btn-terracotta" disabled={saving || !canSave} style={{ flex: 1, padding: 12, fontSize: 13.5 }}>
              {saving ? "Guardando…" : "Guardar dirección"}
            </button>
            <button onClick={() => setEditing(false)} className="btn" style={{ padding: 12, fontSize: 13.5, background: "transparent", border: "1px solid rgba(59,10,10,.25)", color: "rgba(59,10,10,.7)" }}>
              Cancelar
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
      <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "rgba(59,10,10,.55)", marginBottom: 5 }}>
        {label}
      </div>
      <input className="field" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function Row({ label, value, border }: { label: string; value: string; border?: boolean }) {
  return (
    <div
      style={{
        padding: "15px 18px",
        borderBottom: border ? "1px solid rgba(59,10,10,.08)" : "none",
        display: "flex",
        justifyContent: "space-between",
        fontSize: 14,
      }}
    >
      <span style={{ fontWeight: 600 }}>{label}</span>
      <span style={{ color: "rgba(59,10,10,.55)", fontSize: 13 }}>{value}</span>
    </div>
  );
}
