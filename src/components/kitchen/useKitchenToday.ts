"use client";
import { useEffect, useState } from "react";
import { kitchenDate } from "@/lib/kitchen";

/** Every operational screen rolls over at midnight in New York. */
export function useKitchenToday() {
  const [today, setToday] = useState("");
  useEffect(() => {
    const update = () => setToday(kitchenDate());
    update();
    const timer = setInterval(update, 30000);
    return () => clearInterval(timer);
  }, []);
  return today;
}
