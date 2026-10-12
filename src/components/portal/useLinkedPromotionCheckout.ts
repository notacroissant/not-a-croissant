"use client";
import { useEffect, useRef } from "react";
import { getPromotionLink, type PromotionLinkState } from "@/lib/promotionLinkClient";

/** Reuses the normal server validator. Never submits an order or grants a benefit. */
export function useLinkedPromotionCheckout(options: {
  promotion: PromotionLinkState; input: string; appliedCode?: string;
  validationKey: string; ready: boolean; busy: boolean;
  select: (code: string) => void; apply: () => Promise<void>;
}) {
  const latest = useRef(options); latest.current = options;
  const attempted = useRef<string | null>(null);
  const selected = useRef<string | null>(null);
  const { promotion, input, appliedCode, validationKey, ready, busy } = options;
  useEffect(() => {
    const code = promotion.code;
    if (!code) { attempted.current = null; selected.current = null; return; }
    if (selected.current !== code) {
      selected.current = code; attempted.current = null;
      latest.current.select(code);
      if (input.trim() !== code) return;
    }
    if (input.trim() !== code || !ready || busy || appliedCode === code) return;
    const key = JSON.stringify([code, promotion.expiresAt, validationKey]);
    if (attempted.current === key) return;
    // Coalesce quantity changes rather than consuming the rate limit per click.
    // Failed requests retry only after cart/account changes or explicit Retry.
    const timer = setTimeout(() => {
      const current = latest.current;
      if (getPromotionLink().code !== code || current.validationKey !== validationKey || current.input.trim() !== code || !current.ready || current.busy) return;
      attempted.current = key;
      void current.apply();
    }, 350);
    return () => clearTimeout(timer);
  }, [promotion.code, promotion.expiresAt, input, appliedCode, validationKey, ready, busy]);
}
