"use client";
import ReceiptLink from "./ReceiptLink";

import { useState } from "react";
import { fmtCents } from "@/lib/format";
import {
  ACCOUNT_TYPES,
  KIND_LABEL,
  ledgerToday,
  moneyCents,
  parseStatementCsv,
  validLedgerDate,
  type AccountingData,
  type LedgerAccount,
  type LedgerEntry,
} from "@/lib/accounting";
import styles from "./accounting.module.css";
import { InvoiceItems } from "./InvoiceCapture";
import { canCorrectInvoice } from "@/lib/invoiceCorrections";
import type { Mutation, CorrectInvoice, Dialog } from "./workspaceTypes";
import { dateLabel, originLabel } from "./workspaceFormat";
import { AccountSelect } from "./WorkspaceFields";

export function UtilityForm({
  dialog,
  data,
  run,
  busy,
  onDone,
}: {
  dialog: Extract<Dialog, { type: "account" | "opening" | "close" }>;
  data: AccountingData;
  run: Mutation;
  busy: boolean;
  onDone: () => void;
}) {
  const [type, setType] = useState<LedgerAccount["type"]>("asset"),
    [value, setValue] = useState(""),
    [error, setError] = useState("");
  return (
    <form
      className={styles.form}
      onSubmit={async (e) => {
        e.preventDefault();
        const fields = new FormData(e.currentTarget);
        let body: Record<string, unknown>;
        if (dialog.type === "account")
          body = {
            action: "account",
            name: fields.get("name"),
            code: fields.get("code"),
            type,
            money: fields.get("money") === "on",
          };
        else if (dialog.type === "opening") {
          const n = moneyCents(value);
          if (n === null) {
            setError("Indica el saldo en USD; puede ser cero.");
            return;
          }
          body = { action: "opening", accountId: dialog.account.id, amountCents: n };
        } else
          body =
            fields.get("mode") === "reopen"
              ? { action: "reopen", reason: fields.get("reason") }
              : { action: "close", date: fields.get("date") };
        if (await run(body)) onDone();
      }}
    >
      <fieldset disabled={busy}>
        {dialog.type === "account" ? (
          <>
            <label>
              Nombre
              <input
                name="name"
                required
                maxLength={70}
                placeholder="Ej.: Chase · cuenta del negocio"
              />
            </label>
            <label>
              Código único
              <input name="code" required maxLength={12} placeholder="Ej.: 1011" />
            </label>
            <label>
              Tipo
              <select
                value={type}
                onChange={(e) => setType(e.target.value as LedgerAccount["type"])}
              >
                {Object.entries(ACCOUNT_TYPES).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {["asset", "liability"].includes(type) && (
              <label className={styles.check}>
                <input type="checkbox" name="money" />
                Usar para cobros, pagos y extractos
              </label>
            )}
            <p className={styles.caption}>
              Una cuenta de banco es un activo. Una tarjeta de crédito o un préstamo es una deuda.
              Las categorías de ingreso y gasto sirven para analizar el resultado.
            </p>
          </>
        ) : dialog.type === "opening" ? (
          <>
            <p>
              <strong>{dialog.account.name}</strong>
              <br />
              Saldo al empezar el día {dateLabel(data.config.startDate)}, antes de los movimientos
              que se importarán.
            </p>
            <label>
              {dialog.account.type === "liability" ? "Deuda inicial · USD" : "Saldo inicial · USD"}
              <input
                inputMode="decimal"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="0.00"
                required
              />
            </label>
            <p className={styles.caption}>
              Consulta el extracto correspondiente a esa fecha. Usa cero solo si comprobaste que no
              había saldo. La apertura se registra contra el capital de apertura y no aumenta los
              ingresos.
            </p>
          </>
        ) : (
          <>
            <p>
              Actualiza primero los cobros y resuelve todos los avisos. El cierre bloquea asientos
              de ese período.
            </p>
            <label>
              Acción
              <select name="mode">
                <option value="close">Cerrar hasta la fecha indicada</option>
                {data.config.closedThrough && (
                  <option value="reopen">Reabrir todos los períodos cerrados</option>
                )}
              </select>
            </label>
            <label>
              Último día a cerrar
              <input type="date" name="date" max={ledgerToday()} />
            </label>
            <label>
              Motivo para reabrir
              <textarea name="reason" maxLength={300} />
            </label>
            {data.config.closedThrough && (
              <p>Cerrado actualmente hasta {dateLabel(data.config.closedThrough)}.</p>
            )}
          </>
        )}
        {error && (
          <p role="alert" className={styles.warning}>
            {error}
          </p>
        )}
        <button className="btn btn-primary" disabled={busy}>
          {busy ? "Guardando…" : "Guardar"}
        </button>
      </fieldset>
    </form>
  );
}

export function EntryDetail({
  entry,
  data,
  run,
  onCorrect,
  busy,
  onDone,
}: {
  entry: LedgerEntry;
  onCorrect: CorrectInvoice;
  data: AccountingData;
  run: Mutation;
  busy: boolean;
  onDone: () => void;
}) {
  const [accountId, setAccountId] = useState("");
  const [date, setDate] = useState(entry.date),
    [reason, setReason] = useState("");
  return (
    <div className={styles.form}>
      <h3>{entry.description}</h3>
      <p>
        {dateLabel(entry.date)} · {KIND_LABEL[entry.kind]} · {originLabel[entry.origin]}
      </p>
      <p>
        {entry.contact} {entry.reference}
      </p>
      <div className={styles.tableWrap}>
        <table>
          <thead>
            <tr>
              <th>Cuenta</th>
              <th>Debe</th>
              <th>Haber</th>
            </tr>
          </thead>
          <tbody>
            {entry.lines.map((l, i) => (
              <tr key={i}>
                <td>{data.accounts.find((a) => a.id === l.accountId)?.name || l.accountId}</td>
                <td>{fmtCents(l.debit)}</td>
                <td>{fmtCents(l.credit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={styles.caption}>
        Registrado por {entry.createdBy === "sync" ? "sincronización automática" : entry.createdBy}{" "}
        · {new Date(entry.createdAt).toLocaleString("es", { timeZone: "America/New_York" })}
      </p>
      {entry.receiptUrl && (
        <ReceiptLink url={entry.receiptUrl}>
          Abrir comprobante ↗
        </ReceiptLink>
      )}
      {entry.invoice && <InvoiceItems invoice={entry.invoice} />}
      {entry.replacementOf && (
        <p className={styles.caption}>
          Este registro corrige una factura anulada. El documento original se conserva en el
          historial.
        </p>
      )}
      {entry.replacedBy && (
        <p className={styles.success}>
          La factura corregida ya está registrada en{" "}
          {entry.replacedBy.sourceType === "entry" ? "Movimientos" : "Por cobrar y pagar"}.
        </p>
      )}
      {canCorrectInvoice("entry", entry) && (
        <button
          className="btn btn-primary"
          disabled={busy}
          onClick={() => void onCorrect({ sourceType: "entry", sourceId: entry.id })}
        >
          Registrar factura corregida
        </button>
      )}
      {entry.reversedBy || entry.reversalOf ? (
        <p className={styles.warning}>
          Este asiento forma parte de una corrección. El original y su anulación se conservan en el
          libro.
        </p>
      ) : (
        <>
          {entry.sourceKey && entry.lines.some((l) => l.accountId === "unassigned") && (
            <form
              className={styles.form}
              onSubmit={async (e) => {
                e.preventDefault();
                if (await run({ action: "classify", sourceKey: entry.sourceKey, accountId }))
                  onDone();
              }}
            >
              <AccountSelect
                accounts={data.accounts.filter(
                  (a) =>
                    a.id !== "unassigned" &&
                    (!["expense", "order"].includes(entry.origin) || a.money),
                )}
                value={accountId}
                onChange={setAccountId}
                label="Reemplazar Movimientos por clasificar por"
              />
              <button className="btn" disabled={busy || !accountId}>
                Guardar clasificación
              </button>
            </form>
          )}
          {["manual", "bill"].includes(entry.origin) && entry.kind !== "opening" ? (
            <details className={styles.details}>
              <summary>Corregir un movimiento equivocado</summary>
              <p className={styles.caption}>
                La anulación agrega el movimiento contrario y conserva el original. Luego puedes
                registrar el correcto.
                {entry.invoice && entry.origin === "manual"
                  ? " Para corregir esta factura, abre el original anulado y selecciona Registrar factura corregida."
                  : ""}{" "}
                Si está conciliado, primero vuelve a revisar esa fila del extracto.
              </p>
              <form
                className={styles.form}
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (await run({ action: "reverse", id: entry.id, date, reason })) onDone();
                }}
              >
                <label>
                  Fecha de la anulación
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    min={entry.date}
                    max={ledgerToday()}
                    required
                  />
                </label>
                <label>
                  Motivo
                  <textarea
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    maxLength={300}
                    required
                  />
                </label>
                <button className="btn" disabled={busy}>
                  Registrar anulación
                </button>
              </form>
            </details>
          ) : (
            <p className={styles.caption}>
              {entry.kind === "opening"
                ? "Para corregir el saldo inicial, registra un asiento manual contra Saldos de apertura por la diferencia. La apertura original se conserva."
                : "Los movimientos automáticos se corrigen en el pedido, gasto o Stripe de origen. La siguiente sincronización conserva el original y registra su corrección."}
            </p>
          )}
        </>
      )}
    </div>
  );
}

export function ImportForm({
  data,
  run,
  busy,
  onDone,
}: {
  data: AccountingData;
  run: Mutation;
  busy: boolean;
  onDone: () => void;
}) {
  const [accountId, setAccountId] = useState("bank"),
    [cells, setCells] = useState<string[][]>([]),
    [fileHash, setFileHash] = useState(""),
    [error, setError] = useState(""),
    [progress, setProgress] = useState(""),
    [importing, setImporting] = useState(false),
    [dateCol, setDateCol] = useState(0),
    [descCol, setDescCol] = useState(1),
    [amountCol, setAmountCol] = useState(2),
    [refCol, setRefCol] = useState(-1),
    [dateFormat, setDateFormat] = useState("iso"),
    [decimal, setDecimal] = useState("dot");
  const mapped = cells.slice(1).map((row, i) => {
    const parts = (row[dateCol] || "").split(/[/.-]/),
      date =
        dateFormat === "iso"
          ? row[dateCol]
          : parts.length === 3
            ? `${parts[2]}-${(dateFormat === "us" ? parts[0] : parts[1]).padStart(2, "0")}-${(dateFormat === "us" ? parts[1] : parts[0]).padStart(2, "0")}`
            : "";
    const raw = (row[amountCol] || "").replace(/^\((.*)\)$/, "-$1"),
      amountCents = moneyCents(
        decimal === "comma" ? raw.replace(/\./g, "").replace(",", ".") : raw,
      );
    return {
      date,
      description: row[descCol] || "",
      amountCents,
      reference: refCol < 0 ? "" : row[refCol] || "",
      importKey: `${fileHash}-${i}`,
    };
  });
  const valid =
    mapped.length > 0 &&
    mapped.every(
      (r) =>
        validLedgerDate(r.date) &&
        r.amountCents !== null &&
        r.amountCents !== 0 &&
        r.description.trim(),
    );
  return (
    <form
      className={styles.form}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid || !fileHash || importing) return;
        setImporting(true);
        try {
          for (let i = 0; i < mapped.length; i += 100) {
            setProgress(
              `Importando ${i + 1}–${Math.min(i + 100, mapped.length)} de ${mapped.length}…`,
            );
            if (!(await run({ action: "import", accountId, rows: mapped.slice(i, i + 100) }))) {
              setError(
                "La importación no terminó. Puedes reintentar el mismo archivo: las filas ya guardadas no se duplican.",
              );
              return;
            }
          }
          onDone();
        } finally {
          setImporting(false);
        }
      }}
    >
      <fieldset disabled={busy || importing}>
        <p>
          Exporta el extracto de tu banco en CSV con una fila de encabezados. Necesitas fecha,
          concepto y un importe firmado: ingresos positivos y salidas negativas. Máximo 500 filas
          por archivo.
        </p>
        <AccountSelect
          accounts={data.accounts.filter((a) => a.money)}
          value={accountId}
          onChange={setAccountId}
        />
        <label>
          Archivo CSV
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              setError("");
              setCells([]);
              setFileHash("");
              try {
                if (file.size > 2_000_000) throw new Error("El archivo supera 2 MB.");
                const text = await file.text(),
                  parsed = parseStatementCsv(text);
                const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
                setFileHash(
                  Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join(""),
                );
                setCells(parsed);
              } catch (e) {
                setError(e instanceof Error ? e.message : "No se pudo leer el CSV.");
              }
            }}
          />
        </label>
        {!!cells.length && (
          <>
            <p>{mapped.length} movimientos · revisa la vista previa antes de importar.</p>
            {[
              { label: "Columna de fecha", value: dateCol, set: setDateCol },
              { label: "Columna de concepto", value: descCol, set: setDescCol },
              { label: "Columna del importe", value: amountCol, set: setAmountCol },
              { label: "Referencia · opcional", value: refCol, set: setRefCol },
            ].map((f) => (
              <label key={f.label}>
                {f.label}
                <select value={f.value} onChange={(e) => f.set(Number(e.target.value))}>
                  {f.label.startsWith("Referencia") && <option value={-1}>Sin referencia</option>}
                  {cells[0].map((head, i) => (
                    <option key={i} value={i}>
                      {head || `Columna ${i + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <div className={styles.twoFields}>
              <label>
                Formato de fecha
                <select value={dateFormat} onChange={(e) => setDateFormat(e.target.value)}>
                  <option value="iso">AAAA-MM-DD</option>
                  <option value="us">MM/DD/AAAA</option>
                  <option value="eu">DD/MM/AAAA</option>
                </select>
              </label>
              <label>
                Decimales
                <select value={decimal} onChange={(e) => setDecimal(e.target.value)}>
                  <option value="dot">Punto · 1,234.56</option>
                  <option value="comma">Coma · 1.234,56</option>
                </select>
              </label>
            </div>
            <div className={styles.tableWrap}>
              <table>
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Concepto</th>
                    <th>Importe</th>
                  </tr>
                </thead>
                <tbody>
                  {mapped.slice(0, 6).map((r, i) => (
                    <tr key={i}>
                      <td>{validLedgerDate(r.date) ? r.date : "Fecha inválida"}</td>
                      <td>{r.description}</td>
                      <td>
                        {r.amountCents === null ? "Importe inválido" : fmtCents(r.amountCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!valid && (
              <p className={styles.warning}>
                Hay filas con fecha, concepto o importe inválidos. Corrige la selección de columnas
                o el archivo antes de importarlo.
              </p>
            )}
            <p className={styles.caption}>
              Importar conserva las filas para compararlas con el libro. No crea pagos. Si dos
              extractos se solapan, las posibles repeticiones quedan señaladas para revisar.
            </p>
          </>
        )}
        {error && (
          <p role="alert" className={styles.warning}>
            {error}
          </p>
        )}
        {progress && <p role="status">{progress}</p>}
        <button className="btn btn-primary" disabled={busy || importing || !valid || !fileHash}>
          Importar para conciliar
        </button>
      </fieldset>
    </form>
  );
}
