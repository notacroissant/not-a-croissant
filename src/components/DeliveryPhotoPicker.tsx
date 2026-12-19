"use client";
import { useRef, useState } from "react";
import { compressImage } from "@/lib/imageCompress";

export function useDeliveryPhoto() {
  const [photo, setPhoto] = useState<string>();
  const [processing, setProcessing] = useState(false);
  const [failed, setFailed] = useState(false);
  async function select(file?: File) {
    if (processing) return;
    setPhoto(undefined);
    setFailed(false);
    if (!file) return;
    setProcessing(true);
    try {
      if (!file.type.startsWith("image/") || file.size > 25000000) throw new Error();
      const small = await compressImage(file, { maxDim: 1400, quality: 0.82, maxBytes: 500000 });
      if (!small.size || small.size > 2000000 || !["image/jpeg", "image/png", "image/webp"].includes(small.type)) throw new Error();
      const result = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reader.onabort = () => reject(new Error());
        reader.readAsDataURL(small);
      });
      setPhoto(result);
    } catch { setFailed(true); }
    finally { setProcessing(false); }
  }
  return { photo, processing, failed, select };
}

export function DeliveryPhotoPicker({ value, busy, en = false }: {
  value: ReturnType<typeof useDeliveryPhoto>; busy: boolean; en?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const disabled = busy || value.processing;
  return <div style={{ display: "grid", gap: 8, marginBlock: 12, minWidth: 0 }}>
    <strong>{en ? "Delivery photo (optional)" : "Foto de entrega (opcional)"}</strong>
    <small>{en ? "Show where you left the order. Avoid faces, names and door codes. The customer can view the photo for 30 days." : "Muestra dónde dejaste el pedido. Evita caras, nombres y códigos de acceso. El cliente podrá verla durante 30 días."}</small>
    {value.photo && /* eslint-disable-next-line @next/next/no-img-element */
      <img src={value.photo} alt={en ? "Check the delivery photo" : "Revisa la foto de entrega"} style={{ width: "100%", height: 146, objectFit: "contain", background: "var(--cream-alt)", borderRadius: 10 }} />}
    {value.failed && <p role="alert">{en ? "Try a smaller photo or continue without one." : "Prueba con una foto más pequeña o continúa sin foto."}</p>}
    <input hidden type="file" accept="image/*" ref={input} disabled={disabled} onChange={e => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (file) void value.select(file);
    }} />
    <button type="button" className="btn" style={{ minHeight: 44 }} disabled={disabled} onClick={() => input.current?.click()}>
      {value.processing ? (en ? "Preparing…" : "Preparando…") : value.photo ? (en ? "Change photo" : "Cambiar foto") : (en ? "Take or choose photo" : "Tomar o elegir foto")}
    </button>
    {(value.photo || value.failed) && <button type="button" className="btn" disabled={disabled} onClick={() => void value.select()}>
      {value.failed ? (en ? "Continue without photo" : "Continuar sin foto") : (en ? "Remove photo" : "Quitar foto")}
    </button>}
  </div>;
}
