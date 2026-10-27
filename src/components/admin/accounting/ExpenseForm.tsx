"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ledgerToday, moneyCents, validLedgerDate, type AccountingData } from "@/lib/accounting";
import { AccountSelect, ReceiptField } from "./WorkspaceFields";
import type { Mutation } from "./workspaceTypes";
import styles from "./accounting.module.css";
import { useDialogBusy } from "./useDialogBusy";

type ExpenseMode = "paid" | "payable";
type Field = "description" | "amount" | "date" | "contact" | "dueDate" | "category" | "account" | "receipt" | "form";
type FormError = { field: Field; message: string };

/** A short expense flow over the existing idempotent ledger mutations. */
export default function ExpenseForm({
  data,
  run,
  busy,
  demo,
  onDone,
  onBusyChange,
}: {
  data: AccountingData;
  run: Mutation;
  busy: boolean;
  demo: boolean;
  onDone: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const markBusy = useDialogBusy(onBusyChange);
  const moneyAccounts = data.accounts.filter((account) => account.money && !account.archived);
  const categories = data.accounts.filter((account) => account.type === "expense" && !account.archived);
  const [mode, setMode] = useState<ExpenseMode>("paid");
  const [accountId, setAccountId] = useState(() =>
    moneyAccounts.find((account) => account.id === data.config.bankAccount)?.id || moneyAccounts[0]?.id || "",
  );
  const [categoryId, setCategoryId] = useState(() =>
    categories.find((account) => account.id === "ingredients")?.id || categories[0]?.id || "",
  );
  const [description, setDescription] = useState("");
  const [value, setValue] = useState("");
  const [date, setDate] = useState(ledgerToday);
  const [contact, setContact] = useState("");
  const [dueDate, setDueDate] = useState(ledgerToday);
  const [reference, setReference] = useState("");
  const [receiptUrl, setReceipt] = useState("");
  const [error, setError] = useState<FormError | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const uploadingRef = useRef(false);
  const submittingRef = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const errorId = useId();
  const locked = busy || submitting || uploading;
  const paid = mode === "paid";

  useEffect(() => {
    if (!error) return;
    const field = formRef.current?.querySelector<HTMLElement>(`[data-expense-field="${error.field}"]`);
    const control = field?.matches("input,select") ? field : field?.querySelector<HTMLElement>("input,select");
    (control || errorRef.current)?.focus();
  }, [error]);

  const fail = (field: Field, message: string) => setError({ field, message });
  const describedBy = (field: Field) => error?.field === field ? errorId : undefined;

  return (
    <form
      ref={formRef}
      className={`${styles.workspace} ${styles.form}`}
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || uploadingRef.current || submittingRef.current) return;
        if (demo) {
          fail("form", "Esta vista usa datos ficticios. Registra gastos desde tu panel privado.");
          return;
        }
        const today = ledgerToday();
        const amountCents = moneyCents(value);
        if (!description.trim()) {
          fail("description", "Escribe qué compraste o qué servicio pagaste.");
          return;
        }
        if (!amountCents || amountCents < 0) {
          fail("amount", "Escribe un importe mayor que cero, con un máximo de dos decimales (ej.: 24.50).");
          return;
        }
        if (!validLedgerDate(date)) {
          fail("date", "Selecciona una fecha válida para el gasto.");
          return;
        }
        if (paid && date > today) {
          fail("date", "Un gasto pagado no puede tener una fecha futura. Si todavía no lo pagaste, elige Por pagar.");
          return;
        }
        if (paid && date < data.config.startDate) {
          fail("date", `El libro comienza el ${data.config.startDate}. Selecciona una fecha dentro de ese período.`);
          return;
        }
        if (paid && data.config.closedThrough && date <= data.config.closedThrough) {
          fail("date", `El período está cerrado hasta el ${data.config.closedThrough}. Reábrelo en el libro antes de registrar este gasto.`);
          return;
        }
        if (!categories.some((account) => account.id === categoryId)) {
          fail("category", "Selecciona una categoría de gasto disponible.");
          return;
        }
        if (paid && !moneyAccounts.some((account) => account.id === accountId)) {
          fail("account", "Selecciona desde qué cuenta pagaste el gasto.");
          return;
        }
        if (!paid && !contact.trim()) {
          fail("contact", "Indica a qué proveedor tienes que pagar.");
          return;
        }
        if (!paid && (!validLedgerDate(dueDate) || dueDate < date)) {
          fail("dueDate", "El vencimiento debe ser una fecha válida, igual o posterior a la del documento.");
          return;
        }
        setError(null);
        submittingRef.current = true;
        markBusy("save", true);
        setSubmitting(true);
        const common = {
          amountCents,
          categoryId,
          date,
          description: description.trim(),
          contact: contact.trim(),
          reference: reference.trim(),
          receiptUrl,
        };
        try {
          const saved = await run(paid
            ? { action: "entry", kind: "expense", accountId, ...common }
            : { action: "bill", direction: "payable", dueDate, ...common });
          if (saved) onDone();
          else fail("form", "No se pudo completar el registro. Revisa el aviso y vuelve a intentarlo; tus datos siguen aquí.");
        } catch {
          fail("form", "No se pudo completar el registro. Vuelve a intentarlo; tus datos siguen aquí.");
        } finally {
          submittingRef.current = false;
          markBusy("save", false);
          setSubmitting(false);
        }
      }}
    >
      <fieldset disabled={locked}>
        <div>
          <p className={styles.caption}>Estado del gasto</p>
          <div className={styles.tabs} role="group" aria-label="Estado del gasto">
            <button type="button" aria-pressed={paid} onClick={() => { setMode("paid"); setError(null); }}>Ya pagado</button>
            <button type="button" aria-pressed={!paid} onClick={() => { setMode("payable"); setError(null); }}>Por pagar</button>
          </div>
        </div>
        <label>
          Concepto
          <input
            name="description"
            data-expense-field="description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Ej.: harina y mantequilla para la semana"
            maxLength={300}
            required
            aria-invalid={error?.field === "description" || undefined}
            aria-describedby={describedBy("description")}
          />
        </label>
        <div className={styles.twoFields}>
          <label>
            Importe total · USD
            <input
              name="amount"
              data-expense-field="amount"
              inputMode="decimal"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder="0.00"
              required
              aria-invalid={error?.field === "amount" || undefined}
              aria-describedby={describedBy("amount")}
            />
          </label>
          <label>
            {paid ? "Fecha del pago" : "Fecha del documento"}
            <input
              name="date"
              data-expense-field="date"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              min={paid ? data.config.startDate : undefined}
              max={paid ? ledgerToday() : undefined}
              required
              aria-invalid={error?.field === "date" || undefined}
              aria-describedby={describedBy("date")}
            />
          </label>
        </div>
        <label>
          {paid ? "Proveedor · opcional" : "Proveedor"}
          <input
            name="contact"
            data-expense-field="contact"
            value={contact}
            onChange={(event) => setContact(event.target.value)}
            maxLength={120}
            placeholder="Nombre del negocio o de la persona"
            required={!paid}
            aria-invalid={error?.field === "contact" || undefined}
            aria-describedby={describedBy("contact")}
          />
        </label>
        <div data-expense-field="category" aria-describedby={describedBy("category")}>
          <AccountSelect id={`${errorId}-category`} invalid={error?.field === "category"} describedBy={describedBy("category")} accounts={categories} value={categoryId} onChange={setCategoryId} label="Categoría del gasto" />
        </div>
        {paid ? (
          <div data-expense-field="account" aria-describedby={describedBy("account")}>
            <AccountSelect id={`${errorId}-account`} invalid={error?.field === "account"} describedBy={describedBy("account")} accounts={moneyAccounts} value={accountId} onChange={setAccountId} label="Cuenta desde la que pagaste" />
          </div>
        ) : (
          <label>
            Vencimiento
            <input
              name="dueDate"
              data-expense-field="dueDate"
              type="date"
              value={dueDate}
              min={validLedgerDate(date) ? date : undefined}
              onChange={(event) => setDueDate(event.target.value)}
              required
              aria-invalid={error?.field === "dueDate" || undefined}
              aria-describedby={describedBy("dueDate")}
            />
          </label>
        )}
        <label>
          Número de factura o referencia · opcional
          <input name="reference" value={reference} onChange={(event) => setReference(event.target.value)} maxLength={100} />
        </label>
        <div data-expense-field="receipt">
          <ReceiptField
            value={receiptUrl}
            setValue={setReceipt}
            demo={demo}
            setError={(message) => setError(message ? { field: "receipt", message } : null)}
            onUploading={(next) => { uploadingRef.current = next; markBusy("upload", next); setUploading(next); }}
          />
        </div>
        {error && <p ref={errorRef} id={errorId} role="alert" tabIndex={-1} className={styles.warning}>{error.message}</p>}
        <p className={styles.caption}>
          {demo ? "Vista de demostración. Los datos no se guardan." : paid
            ? "Registra un gasto que ya pagaste. Guardar aquí no hace cargos ni transferencias."
            : "Quedará en Por pagar. Todavía no se registrará un pago ni se sumará a los gastos pagados."}
        </p>
        <button type="submit" className="btn btn-primary" disabled={locked || demo}>
          {uploading ? "Subiendo comprobante…" : busy || submitting ? "Guardando…" : paid ? "Guardar gasto pagado" : "Guardar por pagar"}
        </button>
      </fieldset>
    </form>
  );
}
