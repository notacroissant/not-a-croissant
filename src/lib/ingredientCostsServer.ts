import "server-only";
import { emptyValues, validValues, type CostProfile } from "./productCosts";
import { validateCostRecipe, type CostRecipe } from "./costRecipes";
import { createHash } from "node:crypto";
import { adminDb } from "./firebase/admin";
import { CONTENT_UNITS, ingredientCost, type BaseUnit, type IngredientData, type Ingredient, type IngredientLink } from "./ingredientCosts";
import { auditLog } from "./audit";
import type { PurchaseInvoice } from "./purchaseInvoice";
export class IngredientError extends Error { constructor(message: string, public status = 400) { super(message); } }
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const validId = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(v);
export async function ingredientData(db = adminDb()): Promise<IngredientData> {
  const [ingredients, links, recipes, settings] = await Promise.all([db.collection("costIngredients").limit(1001).get(), db.collection("costIngredientLinks").limit(10001).get(), db.collection("costRecipes").limit(101).get(), db.doc("costSettings/profit").get()]);
  const saved = settings.data() as CostProfile | undefined;
  const profile = saved ? { version: saved.version, base: saved.base, values: saved.values } : { version: 0, base: "", values: emptyValues() };
  return { profile, recipes: recipes.docs.slice(0, 100).map(d => ({ ...d.data(), id: d.id } as CostRecipe)), ingredients: ingredients.docs.slice(0, 1000).map(d => ({ id: d.id, name: d.data().name, baseUnit: d.data().baseUnit } as Ingredient)).sort((a, b) => a.name.localeCompare(b.name)), links: links.docs.slice(0, 10000).map(d => ({ ...d.data(), id: d.id } as IngredientLink)), complete: ingredients.size <= 1000 && links.size <= 10000 && recipes.size <= 100 };
}
export async function mutateIngredient(body: Record<string, unknown>, actor: { uid: string; email?: string }, db = adminDb()) {
  if (body.action === "profitSettings") {
    const { base, values, version } = body;
    if (!validId(base) || !validValues(values) || typeof version !== "number" || !Number.isSafeInteger(version) || version < 0)
      throw new IngredientError("Revisa la presentación y los importes.");
    await db.runTransaction(async tx => {
      const ref = db.doc("costSettings/profit");
      const [saved, presentation] = await tx.getAll(ref, db.doc("costPackagingPresentations/" + base));
      if (presentation.data()?.pieces !== 12) throw new IngredientError("Revisa la presentación de 12 piezas.", 409);
      if ((saved.data()?.version ?? 0) !== version) throw new IngredientError("Los costos cambiaron. Vuelve a abrir Ventas antes de guardar.", 409);
      tx.set(ref, { base, values, version: version + 1, updatedAt: Date.now(), updatedBy: actor.uid });
    });
    await auditLog({ action: "accounting.change", actor: { uid: actor.uid, email: actor.email || actor.uid }, summary: "Actualizó los costos estimados de Rentabilidad" });
    return { version: version + 1 };
  }
  if (body.action === "recipe") {
    if (!validId(body.id) || !Number.isInteger(body.version) || Number(body.version) < 0) throw new IngredientError("Identificador o versión de receta inválidos.");
    let recipe; try { recipe = validateCostRecipe(body); } catch (e) { throw new IngredientError((e as Error).message); }
    await db.runTransaction(async tx => {
      const ref = db.doc(`costRecipes/${body.id}`), ids = [...new Set(recipe.lines.map(l => l.ingredientId))];
      const [old, ...ingredients] = await tx.getAll(ref, ...ids.map(id => db.doc(`costIngredients/${id}`)));
      if (ingredients.some(i => !i.exists)) throw new IngredientError("Un ingrediente ya no está disponible.", 409);
      for (const line of recipe.lines) {
        const ingredient = ingredients.find(i => i.id === line.ingredientId)?.data();
        if (line.conversion && line.conversion.baseUnit !== ingredient?.baseUnit) throw new IngredientError("La equivalencia no coincide con la medida del ingrediente. Revisa la receta.", 409);
      }
      const previous = old.data();
      if (previous && JSON.stringify([previous.name, previous.yieldUnits, previous.lines]) === JSON.stringify([recipe.name, recipe.yieldUnits, recipe.lines])) return;
      if ((previous?.version || 0) !== body.version) throw new IngredientError("La receta cambió. Cierra y vuelve a abrir el apartado antes de editar.", 409);
      tx.set(ref, { ...recipe, version: (previous?.version || 0) + 1, updatedAt: Date.now(), updatedBy: actor.uid });
    });
    await auditLog({ action: "accounting.change", actor: { uid: actor.uid, email: actor.email || actor.uid }, summary: "Guardó una receta y su rendimiento" });
    return { id: body.id };
  }
  if (body.action === "create") {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 100 || !["g", "ml", "unit"].includes(String(body.baseUnit))) throw new IngredientError("Indica el nombre del ingrediente y su unidad base.");
    const name = body.name.trim().replace(/\s+/g, " "), id = hash(name.normalize("NFKC").toLowerCase());
    await db.runTransaction(async tx => {
      const ref = db.doc(`costIngredients/${id}`), existing = await tx.get(ref);
      if (existing.exists) { if (existing.data()?.baseUnit !== body.baseUnit) throw new IngredientError("Ese ingrediente ya existe con otra unidad base.", 409); return; }
      tx.create(ref, { name, baseUnit: body.baseUnit, createdAt: Date.now(), createdBy: actor.uid });
    });
    await auditLog({ action: "accounting.change", actor: { uid: actor.uid, email: actor.email || actor.uid }, summary: "Creó un ingrediente para cálculo de costos" });
    return { id };
  }
  if (body.action !== "link" || !["entry", "bill"].includes(String(body.sourceType)) || !validId(body.sourceId) || !Number.isInteger(body.lineIndex) || Number(body.lineIndex) < 0 || Number(body.lineIndex) >= 150 || !Number.isInteger(body.version) || Number(body.version) < 0 || (body.ingredientId !== null && !validId(body.ingredientId))) throw new IngredientError("Vínculo de ingrediente inválido.");
  if (body.ingredientId !== null && (typeof body.content !== "number" || typeof body.contentUnit !== "string" || !Object.hasOwn(CONTENT_UNITS, body.contentUnit))) throw new IngredientError("Revisa el contenido y la unidad de la presentación.");
  const id = hash(JSON.stringify([body.sourceType, body.sourceId, body.lineIndex]));
  await db.runTransaction(async tx => {
    const packagingLink = await tx.get(db.doc(`costPackagingLinks/${id}`));
    if (body.ingredientId !== null && packagingLink.data()?.materialId) throw new IngredientError("Esta línea ya está vinculada a packaging. Quita ese vínculo antes de usarla como ingrediente.", 409);
    const linkRef = db.doc(`costIngredientLinks/${id}`), sourceRef = db.doc(`${body.sourceType === "entry" ? "accountingEntries" : "accountingBills"}/${body.sourceId}`);
    const snapshots = await tx.getAll(linkRef, sourceRef, ...(body.ingredientId ? [db.doc(`costIngredients/${body.ingredientId}`)] : []));
    const old = snapshots[0].data(), source = snapshots[1].data(), ingredient = snapshots[2]?.data();
    if (body.perPackage !== undefined && typeof body.perPackage !== "boolean") throw new IngredientError("Revisa el precio por paquete.");
    const perPackage = !!body.ingredientId && (body.perPackage ?? (old?.ingredientId === body.ingredientId && old?.perPackage === true));
    if (old && !!old.perPackage === perPackage && old.ingredientId === body.ingredientId && (body.ingredientId === null || (old.content === body.content && old.contentUnit === body.contentUnit))) return;
    if ((old?.version || 0) !== body.version) throw new IngredientError("Este vínculo cambió. Actualiza antes de volver a guardarlo.", 409);
    if (body.ingredientId !== null) {
      const active = source && (body.sourceType === "entry" ? source.kind === "expense" && source.origin === "manual" && !source.reversedBy && !source.reversalOf : source.direction === "payable" && !source.cancelledAt);
      if (!active || !source.invoice || !ingredient) throw new IngredientError("La factura o el ingrediente ya no están disponibles.", 409);
      try { ingredientCost(source.invoice as PurchaseInvoice, Number(body.lineIndex), body.content as number, body.contentUnit as keyof typeof CONTENT_UNITS, ingredient.baseUnit as BaseUnit, perPackage); }
      catch (e) { throw new IngredientError((e as Error).message); }
    }
    tx.set(linkRef, { perPackage, sourceType: body.sourceType, sourceId: body.sourceId, lineIndex: body.lineIndex, ingredientId: body.ingredientId, content: body.ingredientId ? body.content : 0, contentUnit: body.ingredientId ? body.contentUnit : "unit", version: (old?.version || 0) + 1, updatedAt: Date.now(), updatedBy: actor.uid });
  });
  await auditLog({ action: "accounting.change", actor: { uid: actor.uid, email: actor.email || actor.uid }, summary: body.ingredientId ? "Vinculó una compra con un ingrediente y su presentación" : "Quitó el vínculo de costo de una compra" });
  return { id };
}
