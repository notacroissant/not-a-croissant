"use client";

import GuestOrderNotice from "@/components/portal/GuestOrderNotice";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/context/I18nContext";
import { useZelleUpload } from "@/components/portal/useZelleUpload";
import Icon from "@/components/ui/Icon";
import ZelleInstructions from "@/components/portal/ZelleInstructions";

export function ZelleProof({
  orderId,
  orderNum,
  totalCents,
  onDone,
}: {
  orderId: string;
  orderNum: string;
  totalCents: number;
  onDone: () => void;
}) {
  const uploadProof = useZelleUpload();
  const { t, locale } = useI18n();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const uploading = useRef(false);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  function pick(f: File | null) {
    if (!f || uploading.current) return;
    if (!f.type.startsWith("image/")) {
      setError(t("checkout.zelleImageOnly"));
      return;
    }
    setError("");
    setFile(f);
    setPreview(URL.createObjectURL(f));
  }
  async function upload() {
    if (!file || uploading.current) return;
    uploading.current = true;
    setBusy(true);
    setError("");
    try {
      await uploadProof(orderId, file);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      uploading.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="quick-receipt">
      <div className="quick-receipt-scroll">
        <p className="quick-order-number">
          {locale === "en" ? "Order" : "Pedido"} {orderNum}
        </p>
        <p className="quick-receipt-state" role="status">
          {locale === "en"
            ? "Order saved, but payment is NOT confirmed. Send the transfer with your bank and attach the receipt in step 2."
            : "Pedido registrado, pero el pago NO está confirmado. Haz la transferencia desde tu banco y adjunta el comprobante en el paso 2."}
        </p>
        <ZelleInstructions orderNum={orderNum} totalCents={totalCents} />
        <section className="quick-section">
          <h2 className="quick-receipt-title">
            <span aria-hidden="true">2</span>
            {locale === "en" ? "Upload your receipt" : "Sube el comprobante"}
          </h2>
          <p>
            {locale === "en"
              ? "Show the recipient, amount, date and confirmation number."
              : "Debe verse el destinatario, importe, fecha y número de confirmación."}
          </p>
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            disabled={busy}
            style={{ display: "none" }}
            onChange={(e) => pick(e.target.files?.[0] ?? null)}
          />
          {preview ? (
            <div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview} alt={t("common.proofAlt")} className="quick-receipt-image" />
              <p className="quick-receipt-ready" role="status">
                {locale === "en"
                  ? "Photo ready. Tap Send proof below to finish."
                  : "Foto lista. Pulsa Enviar comprobante abajo para terminar."}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => inputRef.current?.click()}
                className="quick-secondary"
              >
                {t("checkout.changeImage")}
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="quick-upload"
              onClick={() => inputRef.current?.click()}
            >
              <Icon name="paperclip" size={24} />
              <strong>{t("checkout.pickPhoto")}</strong>
            </button>
          )}
        </section>
        <GuestOrderNotice orderId={orderId} />
        <button type="button" disabled={busy} onClick={onDone} className="quick-secondary">
          {t("checkout.uploadLater")}
        </button>
      </div>
      <footer className="quick-dock">
        <div className="quick-dock-inner">
          {error && (
            <p role="alert" className="quick-field-error">
              {error}
            </p>
          )}
          {!file && (
            <small>
              {locale === "en"
                ? "After transferring, choose the receipt photo."
                : "Después de transferir, elige la foto del comprobante."}
            </small>
          )}
          <button
            type="button"
            onClick={() => { if (file) void upload(); else inputRef.current?.click(); }}
            className="btn btn-terracotta quick-send"
            disabled={busy}
          >
            {busy ? t("orders.uploading") : file ? t("common.sendProof") : locale === "en" ? "Choose receipt photo" : "Elegir foto del comprobante"}
          </button>
        </div>
      </footer>
    </div>
  );
}
