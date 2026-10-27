"use client";

import { useRef, useState } from "react";
import { fmtCents } from "@/lib/format";
import { ledgerToday, moneyCents, type AccountingData, type Bill } from "@/lib/accounting";
import styles from "./accounting.module.css";
import { useDialogBusy } from "./useDialogBusy";
import type { Mutation } from "./workspaceTypes";
import { AccountSelect, ReceiptField } from "./WorkspaceFields";

export function BillForm({
  data,
  run,
  busy,
  demo,
  onDone,
  onBusyChange,
  bill,
}: {
  data: AccountingData;
  run: Mutation;
  busy: boolean;
  demo: boolean;
  onDone: () => void;
  onBusyChange?: (busy: boolean) => void;
  bill?: Bill;
}) {
  const markBusy = useDialogBusy(onBusyChange);
  const uploadingRef = useRef(false), savingRef = useRef(false);
  const [direction, setDirection] = useState<Bill["direction"]>(bill?.direction || "payable"),
    [category, setCategory] = useState(bill?.categoryId || "ingredients"),
    [account, setAccount] = useState("bank"),
    [value, setValue] = useState(
      bill ? ((bill.amountCents - bill.paidCents) / 100).toFixed(2) : "",
    ),
    [receiptUrl, setReceipt] = useState(""),
    [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  return (
    <form
      className={styles.form}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || uploadingRef.current || savingRef.current) return;
        const fields = new FormData(e.currentTarget),
          n = moneyCents(value);
        if (!n || n < 0) {
          setError("Indica un importe válido en USD.");
          return;
        }
        const body = bill
          ? {
              action: "settle",
              id: bill.id,
              accountId: account,
              amountCents: n,
              date: fields.get("date"),
            }
          : {
              action: "bill",
              direction,
              categoryId: category,
              amountCents: n,
              contact: fields.get("contact"),
              description: fields.get("description"),
              reference: fields.get("reference"),
              date: fields.get("date"),
              dueDate: fields.get("dueDate"),
              receiptUrl,
            };
        savingRef.current = true; markBusy("save", true);
        try { if (await run(body)) onDone(); }
        finally { savingRef.current = false; markBusy("save", false); }
      }}
    >
      <fieldset disabled={busy || uploading}>
        {bill ? (
          <p>
            <strong>
              {bill.contact} · {bill.description}
            </strong>
            <br />
            Saldo pendiente: {fmtCents(bill.amountCents - bill.paidCents)}. Puedes registrar un pago
            parcial.
          </p>
        ) : (
          <>
            <label>
              Qué necesitas seguir
              <select
                value={direction}
                onChange={(e) => {
                  const v = e.target.value as Bill["direction"];
                  setDirection(v);
                  setCategory(v === "payable" ? "ingredients" : "other-income");
                }}
              >
                <option value="payable">Una factura por pagar</option>
                <option value="receivable">Un importe por cobrar</option>
              </select>
            </label>
            <label>
              {direction === "payable" ? "Proveedor o destinatario" : "Cliente o deudor"}
              <input name="contact" required maxLength={120} />
            </label>
            <label>
              Concepto
              <input name="description" required maxLength={300} />
            </label>
            <label>
              Número de factura o referencia
              <input name="reference" maxLength={100} />
            </label>
          </>
        )}
        <div className={styles.twoFields}>
          <label>
            {bill ? "Fecha del pago / cobro" : "Fecha del documento"}
            <input
              name="date"
              type="date"
              defaultValue={ledgerToday()}
              max={bill ? ledgerToday() : undefined}
              required
            />
          </label>
          <label>
            Importe · USD
            <input
              inputMode="decimal"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              required
            />
          </label>
        </div>
        {bill ? (
          <AccountSelect
            accounts={data.accounts.filter((a) => a.money)}
            value={account}
            onChange={setAccount}
            label="Cuenta del pago / cobro"
          />
        ) : (
          <>
            <label>
              Vencimiento
              <input name="dueDate" type="date" defaultValue={ledgerToday()} required />
            </label>
            <AccountSelect
              accounts={data.accounts.filter(
                (a) => a.type === (direction === "payable" ? "expense" : "income"),
              )}
              value={category}
              onChange={setCategory}
              label="Categoría"
            />
            <ReceiptField
              value={receiptUrl}
              setValue={setReceipt}
              demo={demo}
              setError={setError}
              onUploading={(next) => { uploadingRef.current = next; markBusy("upload", next); setUploading(next); }}
            />
          </>
        )}
        {error && (
          <p role="alert" className={styles.warning}>
            {error}
          </p>
        )}
        <p className={styles.caption}>
          {bill
            ? "Confirma solo dinero que ya pagaste o recibiste. Se actualizarán el saldo pendiente y el libro juntos."
            : "Crear esta cuenta no registra un pago. Los pedidos de la tienda ya aparecen automáticamente en Por cobrar."}
        </p>
        <button className="btn btn-primary" disabled={busy || uploading}>
          {uploading
            ? "Subiendo comprobante…"
            : busy
              ? "Guardando…"
              : bill
                ? `Registrar ${direction === "payable" ? "pago" : "cobro"}`
                : "Guardar cuenta pendiente"}
        </button>
      </fieldset>
    </form>
  );
}
