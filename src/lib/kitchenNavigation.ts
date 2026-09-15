import { isTimeSlot, type SlotFilter } from './serviceSchedule';
import { validKitchenDate, type KitchenStage } from "./kitchen";
export type KitchenView = "production" | "orders";
export type KitchenFilter = KitchenStage | "active" | "all" | "undated" | "late" | "new";
export interface KitchenLocation { date: string; view: KitchenView; filter: KitchenFilter; slot: SlotFilter }
const FILTERS = new Set<KitchenFilter>(["active", "all", "review", "queued", "working", "ready", "transit", "done", "excluded", "undated", "late", "new"]);
export function readKitchenLocation(search: string): KitchenLocation {
  const params = new URLSearchParams(search);
  const date = params.get("date");
  const filter = params.get("filter") as KitchenFilter;
  const slot = params.get('slot');
  return { slot: isTimeSlot(slot) || slot === 'unassigned' ? slot : 'all', date: validKitchenDate(date) ? date : "", view: params.get("view") === "production" ? "production" : "orders", filter: FILTERS.has(filter) ? filter : "active" };
}
