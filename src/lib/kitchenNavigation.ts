import { validKitchenDate, type KitchenStage } from "./kitchen";
export type KitchenView = "production" | "orders";
export type KitchenFilter = KitchenStage | "all" | "undated" | "late" | "new";
export interface KitchenLocation { date: string; view: KitchenView; filter: KitchenFilter }
const FILTERS = new Set<KitchenFilter>(["all", "review", "queued", "working", "ready", "transit", "done", "excluded", "undated", "late", "new"]);
export function readKitchenLocation(search: string): KitchenLocation {
  const params = new URLSearchParams(search);
  const date = params.get("date");
  const filter = params.get("filter") as KitchenFilter;
  return { date: validKitchenDate(date) ? date : "", view: params.get("view") === "orders" ? "orders" : "production", filter: FILTERS.has(filter) ? filter : "all" };
}
