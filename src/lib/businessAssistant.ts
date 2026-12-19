import { ledgerReport, ledgerToday, validLedgerDate, type AccountingData, type LedgerAccount } from './accounting';
import { productionFor, type KitchenData } from './kitchen';
import type { IngredientData } from './ingredientCosts';

export type AssistantMode = 'query' | 'expense' | 'production' | 'today';
export interface AssistantRequest { requestId: string; mode: AssistantMode | 'auto'; question: string; from: string; to: string; recipeId: string; productId: string; parentId?: string }
export interface AssistantFact { id: string; label: string; value: string; href: string }
export interface ExpenseProposal { description: string; amountCents: number | null; date: string | null; categoryId: string | null }
export interface AssistantAnswer { answer: string; factIds: string[]; draft: ExpenseProposal | null }
export interface AssistantResult extends AssistantAnswer { id: string; facts: AssistantFact[]; warnings: string[]; createdAt: number; question?: string; parentId?: string; context?: { mode: AssistantMode | 'clarify'; from: string; to: string }; expenseRecorded?: boolean }
export interface AssistantThread { turns: AssistantResult[]; hasOlder: boolean }
export interface AssistantMeta { configured: boolean; accounts: LedgerAccount[]; recipes: { id: string; name: string; yieldUnits: number }[]; products: { id: string; name: string }[] }
export const money = (cents: number) => new Intl.NumberFormat('es-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
export function validateAssistantRequest(raw: unknown): AssistantRequest {
  if (!raw || typeof raw !== 'object') throw new Error('Consulta inválida.');
  const v = raw as Record<string, unknown>;
  const from = v.mode === 'today' ? ledgerToday() : v.mode === 'auto' ? `${ledgerToday().slice(0, 7)}-01` : v.from, to = v.mode === 'auto' || v.mode === 'today' ? ledgerToday() : v.to;
  if (typeof v.requestId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(v.requestId) || !['auto', 'query', 'expense', 'production', 'today'].includes(String(v.mode)) || typeof v.question !== 'string' || !v.question.trim() || v.question.length > 2000 || !validLedgerDate(from) || !validLedgerDate(to) || from > to || Date.parse(to) - Date.parse(from) > 366 * 86400000) throw new Error('Escribe una consulta y elige un período válido de hasta un año.');
  if (v.parentId !== undefined && (typeof v.parentId !== 'string' || !/^[a-f0-9]{64}$/.test(v.parentId))) throw new Error('Conversación inválida.');
  for (const key of ['recipeId', 'productId']) if (v[key] !== undefined && (typeof v[key] !== 'string' || !/^[a-zA-Z0-9_:-]{0,160}$/.test(v[key] as string))) throw new Error('Selección inválida.');
  return { requestId: v.requestId, mode: v.mode as AssistantRequest['mode'], question: v.question.trim(), from, to, recipeId: String(v.recipeId || ''), productId: String(v.productId || ''), ...(v.parentId ? { parentId: v.parentId as string } : {}) };
}

export function accountingFacts(data: AccountingData, from: string, to: string) {
  const report = ledgerReport(data.accounts, data.entries, from, to);
  const facts: AssistantFact[] = [];
  const add = (id: string, label: string, value: string, section = 'ventas') => facts.push({ id, label, value, href: `/app/admin?s=${section}` });
  const warnings = ['Los importes reflejan el libro en base de caja y el período elegido; no incluyen movimientos aún sin registrar.'];
  if (!data.complete) warnings.push('La lectura contable está incompleta. Los importes son parciales y no representan todo el negocio.');
  if (!data.config.lastSyncAt) warnings.push('Los cobros de la tienda todavía no se han importado al libro.');
  if (data.config.lastSyncError) warnings.push('La última sincronización tuvo incidencias.');
  if (data.accounts.some(a => a.money && !a.archived && !a.openingRecorded)) warnings.push('Hay cuentas sin saldo inicial confirmado.');
  add('period', 'Período consultado', `${from} a ${to}`);
  add('income', 'Ingresos registrados', money(report.income));
  add('expenses', 'Gastos registrados', money(report.expenses));
  add('result', 'Resultado registrado', money(report.result));
  for (const a of report.balances.filter(a => a.type === 'expense' || a.type === 'income')) add(`category-${a.id}`, a.name, money(a.type === 'income' ? -a.movement : a.movement));
  add('issues', 'Incidencias contables pendientes', String(data.issues.filter(issue => !issue.reviewedAt).length), 'contabilidad');
  add('reconcile', 'Filas de extractos pendientes de conciliación, todas las fechas', String(data.statements.filter(s => s.status === 'pending').length), 'gastos');
  const bills = data.bills.filter(b => b.direction === 'payable' && !b.cancelledAt);
  add('payables', 'Saldo actual por pagar, todas las fechas', money(bills.reduce((s, b) => s + Math.max(0, b.amountCents - b.paidCents), 0)), 'pagos');
  // Include original entries and reversals exactly as the report does.
  const details = report.period.slice().sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  if (details.length > 60) warnings.push('El detalle enviado incluye solo los 60 movimientos más recientes del período. Los totales usan todos los movimientos cargados.');
  for (const e of details.slice(0, 60)) {
    const movements = e.lines.map(l => { const a = data.accounts.find(a => a.id === l.accountId); return a && ['expense', 'income'].includes(a.type) ? `${a.name}: ${money(a.type === 'income' ? l.credit - l.debit : l.debit - l.credit)}` : ''; }).filter(Boolean);
    add(`entry-${e.id}`, `${e.date} · ${e.description.slice(0, 160)}`, movements.join('; ') || 'Movimiento patrimonial; no es ingreso ni gasto.', 'gastos');
  }
  return { facts, warnings };
}

export function productionFacts(data: KitchenData, catalog: IngredientData, recipeId: string, productId: string) {
  const p = productionFor(data.orders, data.date), complete = data.complete && p.quantitiesComplete;
  const href = `/app/obrador?date=${data.date}`, facts: AssistantFact[] = [];
  const add = (id: string, label: string, value: string) => facts.push({ id, label, value, href });
  const warnings = ['Este plan no descuenta existencias ni modifica pedidos. Los productos por confirmar se mantienen separados.'];
  add('production-date', 'Fecha de producción · Nueva York', data.date);
  add('production-review', 'Pedidos por revisar para esta fecha', String(p.review.length));
  add('production-undated', 'Pedidos activos sin fecha', String(data.orders.filter(o => !o.date && o.stage !== 'excluded' && o.status < 4).length));
  if (!complete) { warnings.push('Faltan pedidos, cantidades o clasificaciones. No se calculan tandas con datos incompletos.'); return { facts, warnings }; }
  for (const row of p.rows) add(`product-${row.id}`, row.name, `${row.pending} unidades por empezar; ${row.working} en preparación; ${row.ready} listas, en reparto o entregadas. Preparación: ${row.kind}.`);
  const recipe = catalog.recipes?.find(r => r.id === recipeId);
  const selected = p.rows.find(r => r.id === productId);
  if (recipeId && (!recipe || !catalog.complete)) warnings.push('La receta no está disponible o el catálogo está incompleto.');
  if (recipe && !productId) warnings.push('Selecciona el producto al que aplicar esta receta; no se asocian recetas a productos por su nombre.');
  if (recipe && productId && !selected) warnings.push('No hay unidades confirmadas de ese producto para esta fecha.');
  if (recipe && selected && catalog.complete) {
    const batches = Math.ceil(selected.pending / recipe.yieldUnits);
    if (!Number.isSafeInteger(batches) || recipe.yieldUnits < 1) { warnings.push('Revisa el rendimiento de la receta.'); return { facts, warnings }; }
    add('batches', `Tandas completas de ${recipe.name} para ${selected.name}`, `${batches} tandas × ${recipe.yieldUnits} piezas = ${batches * recipe.yieldUnits} piezas; ${selected.pending} necesarias por empezar; excedente ${batches * recipe.yieldUnits - selected.pending}.`);
    recipe.lines.forEach((l, n) => add(`ingredient-${n}`, `${catalog.ingredients.find(i => i.id === l.ingredientId)?.name || 'Ingrediente no disponible'}${l.note ? ` · ${l.note}` : ''}`, `${l.quantity * batches} ${l.unit} para esas tandas.`));
    warnings.push('La receta se aplica solo al producto seleccionado. Verifica que incluya sus rellenos y acabados; no se añaden automáticamente.');
  }
  return { facts, warnings };
}

export function validateAssistantAnswer(raw: unknown, mode: AssistantMode, facts: AssistantFact[], accounts: LedgerAccount[]): AssistantAnswer {
  if (!raw || typeof raw !== 'object') throw new Error('Respuesta inválida.');
  const v = raw as AssistantAnswer;
  if (typeof v.answer !== 'string' || !v.answer.trim() || v.answer.length > 8000 || !Array.isArray(v.factIds) || v.factIds.length > 20 || v.factIds.some(id => typeof id !== 'string' || !facts.some(f => f.id === id))) throw new Error('La respuesta no tiene referencias válidas.');
  if (v.draft !== null) {
    if (mode !== 'expense' || !v.draft || typeof v.draft.description !== 'string' || v.draft.description.length > 300 || (v.draft.amountCents !== null && (!Number.isSafeInteger(v.draft.amountCents) || v.draft.amountCents <= 0 || v.draft.amountCents > 1e9)) || (v.draft.date !== null && !validLedgerDate(v.draft.date)) || (v.draft.categoryId !== null && !accounts.some(a => a.id === v.draft!.categoryId && a.type === 'expense' && !a.archived))) throw new Error('El borrador necesita revisión.');
  }
  return { answer: v.answer, factIds: [...new Set(v.factIds)], draft: v.draft };
}
