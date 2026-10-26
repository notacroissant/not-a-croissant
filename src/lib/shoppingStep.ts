"use client";
import { useSyncExternalStore } from "react";
import type { ShoppingStep } from "./funnel";
let step: ShoppingStep = "details";
const listeners = new Set<() => void>();
export function setShoppingStep(value: ShoppingStep) {
  if (step === value) return;
  step = value; listeners.forEach(listener => listener());
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export function useShoppingStep() { return useSyncExternalStore(subscribe, () => step, () => "details" as ShoppingStep); }
