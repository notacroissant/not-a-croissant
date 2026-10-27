"use client";

import { useRef, useState } from "react";
import { fmtCents } from "@/lib/format";
import {
  KIND_LABEL,
  ledgerToday,
  moneyCents,
  type AccountingData,
  type EntryKind,
  type StatementRow,
} from "@/lib/accounting";
import styles from "./accounting.module.css";
import { useDialogBusy } from "./useDialogBusy";
import type { Mutation } from "./workspaceTypes";
import { AccountSelect, ReceiptField } from "./WorkspaceFields";

export function EntryForm({
  data,
  run,
  busy,
  demo,
  onDone,
  onBusyChange,
  seed,
  initialKind,
}: {
  data: AccountingData;
  run: Mutation;
  busy: boolean;
  demo: boolean;
  onDone: () => void;
  onBusyChange?: (busy: boolean) => void;
  seed?: StatementRow;
  initialKind: EntryKind;
}) {
  const markBusy = useDialogBusy(onBusyChange);
  const uploadingRef = useRef(false), savingRef = useRef(false);
  const [kind, setKind] = useState<EntryKind>(initialKind),
    [accountId, setAccountId] = useState(seed?.accountId || "bank"),
    [categoryId, setCategoryId] = useState(
      initialKind === "income" ? "other-income" : "ingredients",
    ),
    [other, setOther] = useState("cash"),
    [value, setValue] = useState(seed ? (Math.abs(seed.amountCents) / 100).toFixed(2) : ""),
    [date, setDate] = useState(seed?.date || ledgerToday()),
    [description, setDescription] = useState(seed?.description || ""),
    [reference, setReference] = useState(seed?.reference || ""),
    [contact, setContact] = useState(""),
    [receiptUrl, setReceipt] = useState(""),
    [error, setError] = useState("");
  const [lines, setLines] = useState([
    { accountId: "bank", debit: "", credit: "" },
    { accountId: "other-income", debit: "", credit: "" },
  ]);
  const [uploading, setUploading] = useState(false);
  const advanced = kind === "journal",
    kinds: EntryKind[] = [
      "expense",
      "income",
      "transfer",
      "contribution",
      "withdrawal",
      "loan",
      "repayment",
      "asset",
      "journal",
    ];
  const parsed = lines.map((l) => ({
    accountId: l.accountId,
    debit: l.debit ? (moneyCents(l.debit) ?? -1) : 0,
    credit: l.credit ? (moneyCents(l.credit) ?? -1) : 0,
  }));
  return (
    <form
      className={styles.form}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || uploadingRef.current || savingRef.current) return;
        setError("");
        const n = moneyCents(value);
        if (!advanced && (!n || n < 0)) {
          setError("Indica un importe mayor que cero en USD.");
          return;
        }
        savingRef.current = true; markBusy("save", true);
        try { if (
          await run({
            action: "entry",
            kind,
            accountId,
            categoryId,
            otherAccountId: other,
            amountCents: n,
            date,
            description,
            reference,
            contact,
            receiptUrl,
            ...(advanced ? { lines: parsed } : {}),
            ...(seed ? { statementId: seed.id } : {}),
          })
        )
          onDone();
        } finally { savingRef.current = false; markBusy("save", false); }
      }}
    >
      <fieldset disabled={busy || uploading}>
        {seed && (
          <p className={styles.warning}>
            Este movimiento se registrará y conciliará con la fila importada. Antes comprueba que no
            sea un pedido pendiente de sincronizar.
          </p>
        )}
        <label>
          Tipo de movimiento
          <select
            value={kind}
            onChange={(e) => {
              const k = e.target.value as EntryKind;
              setKind(k);
              setCategoryId(k === "income" ? "other-income" : "ingredients");
            }}
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Concepto
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            required
            maxLength={300}
            placeholder="Ej.: compra de harina de la semana"
          />
        </label>
        <div className={styles.twoFields}>
          <label>
            Fecha del movimiento
            <input
              type="date"
              value={date}
              min={data.config.startDate}
              max={ledgerToday()}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </label>
          {!advanced && (
            <label>
              Importe · USD
              <input
                inputMode="decimal"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="0.00"
                required
              />
            </label>
          )}
        </div>
        {advanced ? (
          <>
            <p className={styles.caption}>
              Asiento de partida doble: el total del debe y del haber debe coincidir. Úsalo para
              ajustes, impuestos o movimientos entre cuentas del plan.
            </p>
            {lines.map((line, i) => (
              <div className={styles.journalLine} key={i}>
                <AccountSelect
                  accounts={data.accounts}
                  value={line.accountId}
                  onChange={(v) =>
                    setLines((prev) => prev.map((l, n) => (n === i ? { ...l, accountId: v } : l)))
                  }
                />
                <div className={styles.twoFields}>
                  {(["debit", "credit"] as const).map((side) => (
                    <label key={side}>
                      {side === "debit" ? "Debe USD" : "Haber USD"}
                      <input
                        inputMode="decimal"
                        value={line[side]}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((l, n) => (n === i ? { ...l, [side]: e.target.value } : l)),
                          )
                        }
                      />
                    </label>
                  ))}
                </div>
                {lines.length > 2 && (
                  <button
                    type="button"
                    className={styles.link}
                    onClick={() => setLines((prev) => prev.filter((_, n) => n !== i))}
                  >
                    Quitar línea
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              className="btn"
              disabled={lines.length >= 30}
              onClick={() =>
                setLines((prev) => [...prev, { accountId: "", debit: "", credit: "" }])
              }
            >
              + Línea
            </button>
            <p>
              Debe: {fmtCents(parsed.reduce((s, l) => s + Math.max(0, l.debit), 0))} · Haber:{" "}
              {fmtCents(parsed.reduce((s, l) => s + Math.max(0, l.credit), 0))}
            </p>
          </>
        ) : (
          <>
            <AccountSelect
              accounts={data.accounts.filter((a) => a.money)}
              value={accountId}
              onChange={setAccountId}
              label={
                kind === "transfer"
                  ? "Desde la cuenta"
                  : ["income", "contribution", "loan"].includes(kind)
                    ? "Cuenta que recibe"
                    : "Cuenta desde la que se paga"
              }
            />
            {kind === "transfer" ? (
              <AccountSelect
                accounts={data.accounts.filter((a) => a.money && a.id !== accountId)}
                value={other}
                onChange={setOther}
                label="Hacia la cuenta"
              />
            ) : ["income", "expense"].includes(kind) ? (
              <AccountSelect
                accounts={data.accounts.filter((a) => a.type === kind)}
                value={categoryId}
                onChange={setCategoryId}
                label="Categoría"
              />
            ) : (
              <p className={styles.caption}>
                {kind === "repayment"
                  ? "Registra aquí solo el capital devuelto. Los intereses se registran como un gasto aparte."
                  : kind === "asset"
                    ? "Se registra en Equipos y mobiliario; no se descuenta entero del resultado como gasto."
                    : "Este movimiento modifica el dinero y el capital o la deuda, sin aumentar las ventas."}
              </p>
            )}
          </>
        )}
        <div className={styles.twoFields}>
          <label>
            Contacto · opcional
            <input value={contact} onChange={(e) => setContact(e.target.value)} maxLength={120} />
          </label>
          <label>
            Referencia · opcional
            <input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              maxLength={100}
            />
          </label>
        </div>
        <ReceiptField
          value={receiptUrl}
          setValue={setReceipt}
          demo={demo}
          setError={setError}
          onUploading={(next) => { uploadingRef.current = next; markBusy("upload", next); setUploading(next); }}
        />
        {error && (
          <p role="alert" className={styles.warning}>
            {error}
          </p>
        )}
        <p className={styles.caption}>
          Registra un movimiento ya realizado. Guardar aquí no cobra ni transfiere dinero.
        </p>
        <button className="btn btn-primary" disabled={busy || uploading}>
          {uploading
            ? "Subiendo comprobante…"
            : busy
              ? "Guardando…"
              : seed
                ? "Registrar y conciliar"
                : "Guardar movimiento"}
        </button>
      </fieldset>
    </form>
  );
}
