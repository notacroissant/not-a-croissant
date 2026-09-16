# Ingredients and purchase costs

Open Contabilidad → Ingredientes y costos. Create an ingredient with a fixed base dimension (grams, milliliters or units). Choose a registered supplier invoice line and explicitly confirm the content of each purchased unit. For two 50 lb bags enter 50 lb per bag; for one case of six 1-liter bottles enter six liters per case.

Cost = recorded invoice line amount / (recorded purchased quantity × confirmed content per purchased unit × conversion factor). Values stay unrounded internally; the UI displays USD per base unit to six decimals. Pounds and weight ounces convert to grams. US gallons and US fluid ounces convert to milliliters. Dozens convert to units. There is no weight-to-volume conversion.

The value excludes invoice-level shipping, taxes and discounts that are not included in the line amount, and production losses, labor and overhead. It is a purchase-cost reference, not a recipe margin or inventory valuation.

The server reads invoice quantity and amount from the saved accounting record, never from client-supplied money. Only active manually posted expense invoices and payable invoice records qualify. Bill-payment copies, reversed expenses, cancelled bills, charges and unread drafts are excluded. A cancelled source disappears from cost history on the next accounting refresh. History is ordered by invoice date, not link creation date; same-date ties are flagged with all purchases shown.

Ingredient names are idempotent under normalized case/whitespace. Base dimension is immutable. Each invoice line has one editable link, with version checks against concurrent changes. Repeated identical submissions are harmless. Removing a link creates a versioned tombstone and retains the accounting record. Changes are audited. Both endpoints require administrator authentication, and writes are rate-limited. Collections costIngredients and costIngredientLinks remain server-only under existing Firestore deny-by-default rules.

Current bounds: 1,000 ingredients and 10,000 links per read; incomplete results show a warning. Invoice source availability follows the accounting read bounds and its completeness warning. No initial business prices or ingredients are seeded. The public demo permits previewing conversions only and never persists data.

This phase provides ingredients, packaging conversion and traceable purchase history. Recipe costing, supplier auto-matching and overhead allocation are subsequent work.
