"use client";

import { useRef, useState } from "react";
import { fmtCents } from "@/lib/format";
import { useAuth } from "@/context/AuthContext";
import { uploadAccountingReceipt } from "@/lib/accountingReceiptClient";
import { type LedgerAccount } from "@/lib/accounting";
import styles from "./accounting.module.css";

export function Metric({
  title,
  value,
  detail,
  dark = false,
}: {
  title: string;
  value: number;
  detail: string;
  dark?: boolean;
}) {
  return (
    <div className={`${styles.metric} ${dark ? styles.metricDark : ""}`}>
      <span>{title}</span>
      <strong>{fmtCents(value)}</strong>
      <small>{detail}</small>
    </div>
  );
}

export function MoneyRow({
  name,
  value,
  total = false,
}: {
  name: string;
  value: number;
  total?: boolean;
}) {
  return (
    <div className={`${styles.moneyRow} ${total ? styles.total : ""}`}>
      <span>{name}</span>
      <strong>{fmtCents(value)}</strong>
    </div>
  );
}

export function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className={styles.empty}>
      <strong>{title}</strong>
      <p>{text}</p>
    </div>
  );
}

export function AccountSelect({
  accounts,
  value,
  onChange,
  label = "Cuenta",
  all = false,
  id,
  invalid,
  describedBy,
}: {
  accounts: LedgerAccount[];
  value: string;
  onChange: (v: string) => void;
  label?: string;
  all?: boolean;
  id?: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  return (
    <label>
      {label}
      <select id={id} aria-invalid={invalid || undefined} aria-describedby={describedBy} value={value} onChange={(e) => onChange(e.target.value)} required={!all}>
        <option value="">{all ? "Todas las cuentas" : "Selecciona una cuenta"}</option>
        {accounts
          .filter((a) => !a.archived)
          .map((a) => (
            <option key={a.id} value={a.id}>
              {a.code} · {a.name}
            </option>
          ))}
      </select>
    </label>
  );
}

export function ReceiptField({
  value,
  setValue,
  demo,
  setError,
  onUploading,
}: {
  value: string;
  setValue: (s: string) => void;
  demo: boolean;
  setError: (s: string) => void;
  onUploading: (busy: boolean) => void;
}) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const uploading = useRef(false);
  return (
    <label>
      Comprobante · opcional
      <input
        type="file"
        accept="image/*,application/pdf"
        disabled={busy || demo}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file || uploading.current) return;
          const input = e.currentTarget;
          uploading.current = true;
          setBusy(true);
          onUploading(true);
          try {
            if (!user || demo) throw new Error("Inicia sesión en tu panel para adjuntar un comprobante.");
            const result = await uploadAccountingReceipt(file, await user.getIdToken());
            setValue(result.receiptUrl);
            setError("");
          } catch (e) {
            setError(e instanceof Error ? e.message : "No se pudo subir el archivo.");
          } finally {
            uploading.current = false;
            input.value = "";
            setBusy(false);
            onUploading(false);
          }
        }}
      />
      <small>{busy ? "Subiendo comprobante…" : value ? "Comprobante adjunto" : "Foto o PDF"}</small>
    </label>
  );
}
