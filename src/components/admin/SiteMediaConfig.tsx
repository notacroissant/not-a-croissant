"use client";

import { useEffect, useRef, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { uploadImage } from "@/lib/uploadImage";
import HelpTip from "@/components/ui/HelpTip";
import Icon, { IconLabel } from "@/components/ui/Icon";

/**
 * "Fotos de la página" (admin → Catálogo): upload the landing-page images —
 * hero, story, process and a gallery — straight from the phone. Saved to
 * config/store via the same admin config API the rest of the settings use.
 */
export default function SiteMediaConfig({ onSave }: { onSave: (patch: Record<string, unknown>) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [heroUrl, setHeroUrl] = useState("");
  const [storyUrl, setStoryUrl] = useState("");
  const [processUrl, setProcessUrl] = useState("");
  const [gallery, setGallery] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, "config", "store"),
      (snap) => {
        const d = (snap.exists() ? snap.data() : {}) as Record<string, unknown>;
        setHeroUrl(typeof d.heroUrl === "string" ? d.heroUrl : "");
        setStoryUrl(typeof d.storyUrl === "string" ? d.storyUrl : "");
        setProcessUrl(typeof d.processUrl === "string" ? d.processUrl : "");
        setGallery(Array.isArray(d.gallery) ? (d.gallery as unknown[]).filter((x): x is string => typeof x === "string") : []);
      },
      () => {}
    );
    return unsub;
  }, []);

  async function save(patch: Record<string, unknown>) {
    const ok = await onSave(patch);
    if (ok) {
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    }
    return ok;
  }

  async function upload(slot: "hero" | "story" | "process" | "gallery", file: File | null) {
    if (!file) return;
    setBusy(slot);
    setErr("");
    try {
      const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
      const stamp = Date.now();
      const url = await uploadImage(`site-media/${slot}-${stamp}.${ext}`, file);
      if (slot === "gallery") {
        const next = [...gallery, url].slice(0, 8);
        setGallery(next);
        await save({ gallery: next });
      } else {
        await save({ [`${slot}Url`]: url });
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function removeFromGallery(url: string) {
    const next = gallery.filter((u) => u !== url);
    setGallery(next);
    await save({ gallery: next });
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="btn"
        style={{ flex: "none", background: "#fff", border: "1px solid rgb(var(--ink-rgb) / .2)", color: "var(--ink)", padding: "12px 14px", fontSize: 13, fontWeight: 700, textAlign: "left" }}
      >
        <IconLabel name="image" size={14}>Fotos de la página (portada · galería) ▾</IconLabel>
      </button>
    );
  }

  return (
    <div className="card" style={{ padding: 16, flex: "none", display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontWeight: 700, fontSize: 14, display: "inline-flex", alignItems: "center", gap: 6 }}>
          <IconLabel name="image" size={14}>Fotos de la página</IconLabel>
          <HelpTip align="left" text="Estas fotos son las que ve cualquiera que entra a la página principal. Sacalas del teléfono o subilas desde la compu: se aplican solas (pueden tardar unos minutos en verse). Sirven fotos comunes (JPG/PNG); si tienes HEIC del iPhone, compartila como “archivo JPG” o mandátela por WhatsApp primero." />
        </span>
        <button onClick={() => setOpen(false)} className="btn" style={{ background: "transparent", color: "var(--terracotta)", padding: "4px 8px", fontSize: 12.5, fontWeight: 700 }}>
          ocultar ▲
        </button>
      </div>

      <MediaSlot label="Portada (lo primero que se ve)" url={heroUrl} busy={busy === "hero"} onPick={(f) => upload("hero", f)} />
      <MediaSlot label="Sección “Distinto. A propósito.”" url={storyUrl} busy={busy === "story"} onPick={(f) => upload("story", f)} />
      <MediaSlot label="Sección “72 horas. A mano.”" url={processUrl} busy={busy === "process"} onPick={(f) => upload("process", f)} />

      <div>
        <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "rgb(var(--ink-rgb) / .5)", marginBottom: 7, display: "inline-flex", alignItems: "center", gap: 6 }}>
          Galería (hasta 8)
          <HelpTip align="left" text="Se muestran en una grilla en la página principal, debajo de la historia. Si no subes ninguna, la sección no aparece." />
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {gallery.map((url) => (
            <div key={url} style={{ position: "relative" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="" style={{ width: 68, height: 68, objectFit: "cover", borderRadius: 10, border: "1px solid var(--line)" }} />
              <button
                onClick={() => removeFromGallery(url)}
                aria-label="Quitar foto"
                style={{ position: "absolute", top: -6, right: -6, width: 20, height: 20, borderRadius: "50%", border: 0, background: "var(--ink)", color: "#fff", fontSize: 11, cursor: "pointer", lineHeight: 1 }}
              >
                ✕
              </button>
            </div>
          ))}
          {gallery.length < 8 && (
            <PickButton busy={busy === "gallery"} onPick={(f) => upload("gallery", f)} label="＋" size={68} />
          )}
        </div>
      </div>

      {err && <div style={{ fontSize: 11.5, color: "var(--terracotta)" }}>{err}</div>}
      {saved && <div style={{ fontSize: 12, color: "#2f5d3c", fontWeight: 700 }}>✓ Guardado — se actualiza en la página en unos minutos</div>}
    </div>
  );
}

function MediaSlot({ label, url, busy, onPick }: { label: string; url: string; busy: boolean; onPick: (f: File | null) => void }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" style={{ width: 68, height: 68, objectFit: "cover", borderRadius: 10, border: "1px solid var(--line)", flex: "none" }} />
      ) : (
        <div style={{ width: 68, height: 68, borderRadius: 10, background: "var(--cream-alt)", display: "grid", placeItems: "center", color: "rgb(var(--ink-rgb) / .35)", flex: "none" }}><Icon name="image" size={24} /></div>
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 700 }}>{label}</div>
        <div style={{ fontSize: 11.5, color: "rgb(var(--ink-rgb) / .55)" }}>{url ? "Toca “Cambiar” para reemplazarla" : "Sin foto propia — se usa la actual del sitio"}</div>
      </div>
      <PickButton busy={busy} onPick={onPick} label={url ? "Cambiar" : "Subir"} />
    </div>
  );
}

function PickButton({ busy, onPick, label, size }: { busy: boolean; onPick: (f: File | null) => void; label: string; size?: number }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => onPick(e.target.files?.[0] ?? null)} />
      <button
        onClick={() => ref.current?.click()}
        disabled={busy}
        className="btn"
        style={
          size
            ? { width: size, height: size, borderRadius: 10, background: "var(--cream-alt)", border: "1px dashed rgb(var(--ink-rgb) / .3)", color: "var(--terracotta)", fontSize: 20, padding: 0, flex: "none" }
            : { background: "#fff", border: "1px solid rgb(var(--ink-rgb) / .25)", color: "var(--ink)", padding: "8px 13px", fontSize: 12.5, fontWeight: 700, flex: "none" }
        }
      >
        {busy ? "…" : label}
      </button>
    </>
  );
}
