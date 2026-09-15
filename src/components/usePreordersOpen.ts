"use client";
import { useStoreConfig } from "./useStoreConfig";

export function usePreordersOpen(): boolean {
  return useStoreConfig().preordersOpen;
}
