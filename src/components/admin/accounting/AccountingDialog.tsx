"use client";

import { type AccountingData } from "@/lib/accounting";
import IngredientCosts from "./IngredientCosts";
import InvoiceCapture from "./InvoiceCapture";
import type { Mutation, CorrectInvoice, Dialog } from "./workspaceTypes";
import { EntryForm } from "./EntryForm";
import { BillForm } from "./BillForm";
import { UtilityForm, EntryDetail, ImportForm } from "./LedgerTools";

export function DialogContent({
  dialog,
  data,
  run,
  onCorrect,
  busy,
  demo,
  onDone,
  onRefresh,
  onBusyChange,
}: {
  dialog: Dialog;
  onCorrect: CorrectInvoice;
  data: AccountingData;
  run: Mutation;
  busy: boolean;
  demo: boolean;
  onDone: () => void;
  onRefresh: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  if (dialog.type === "ingredients") return <IngredientCosts data={data} demo={demo} />;
  if (dialog.type === "invoice")
    return (
      <InvoiceCapture
        key={dialog.draft?.id || "new"}
        data={data}
        initialDraft={dialog.draft}
        demo={demo}
        run={run}
        onCorrect={onCorrect}
        onDone={onDone}
        onBusyChange={onBusyChange}
        onRefresh={onRefresh}
      />
    );
  if (dialog.type === "entry")
    return (
      <EntryForm
        data={data}
        run={run}
        busy={busy}
        demo={demo}
        onDone={onDone}
        onBusyChange={onBusyChange}
        seed={dialog.seed}
        initialKind={dialog.kind || "expense"}
      />
    );
  if (dialog.type === "bill" || dialog.type === "settle")
    return (
      <BillForm
        data={data}
        run={run}
        busy={busy}
        demo={demo}
        onDone={onDone}
        onBusyChange={onBusyChange}
        bill={dialog.type === "settle" ? dialog.bill : undefined}
      />
    );
  if (dialog.type === "import")
    return <ImportForm data={data} run={run} busy={busy} onDone={onDone} />;
  if (dialog.type === "detail")
    return (
      <EntryDetail
        entry={data.entries.find((e) => e.id === dialog.entry.id) || dialog.entry}
        data={data}
        onCorrect={onCorrect}
        run={run}
        busy={busy}
        onDone={onDone}
      />
    );
  return <UtilityForm dialog={dialog} data={data} run={run} busy={busy} onDone={onDone} />;
}
