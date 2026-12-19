"use client";
import { useCallback, useEffect, useState } from "react";
import { resolvePanelSection } from "@/lib/panelSearch";
import { PANEL_NAVIGATION_EVENT, type Section } from "@/lib/panelNav";

/** URL owns the current section; storage only supplies a default on return. */
export function usePanelNavigation(editor: boolean, uid?: string) {
  const [section, updateSection] = useState<Section>(editor ? "productos" : "hoy");
  const [anchor, setAnchor] = useState("");
  const [restoredFor, setRestoredFor] = useState("");
  const key = `nac-panel-section-v2-${uid ?? "anonymous"}`;
  useEffect(() => {
    if (!uid) return;
    function readAnchor() { setAnchor(window.location.hash.slice(1)); }
    function restore() {
      const url = new URL(window.location.href);
      let saved: string | null = null;
      try { saved = sessionStorage.getItem(key); } catch { /* optional */ }
      const requested = url.searchParams.get("s") ?? saved;
      const next = resolvePanelSection(requested, editor, url.hash);
      if (!editor && requested === "correos") url.hash = "automaticos";
      setAnchor(url.hash.slice(1));
      updateSection(next);
      setRestoredFor(`${uid}:${editor}`);
      url.searchParams.set("s", next);
      window.history.replaceState(null, "", url);
      try { sessionStorage.setItem(key, next); } catch { /* optional */ }
    }
    restore();
    window.addEventListener("popstate", restore);
    window.addEventListener("hashchange", readAnchor);
    window.addEventListener(PANEL_NAVIGATION_EVENT, readAnchor);
    return () => {
      window.removeEventListener("popstate", restore);
      window.removeEventListener("hashchange", readAnchor);
      window.removeEventListener(PANEL_NAVIGATION_EVENT, readAnchor);
    };
  }, [editor, key, uid]);
  const select = useCallback((value: Section, hash?: string) => {
    const next = resolvePanelSection(value, editor);
    const url = new URL(window.location.href);
    url.searchParams.set("s", next);
    url.hash = hash ?? "";
    if (url.href !== window.location.href) window.history.pushState(null, "", url);
    window.dispatchEvent(new Event(PANEL_NAVIGATION_EVENT));
    updateSection(next);
    try { sessionStorage.setItem(key, next); } catch { /* optional */ }
    if (hash) requestAnimationFrame(() => document.getElementById(hash)?.scrollIntoView({ block: "start" }));
  }, [editor, key]);
  return [section, select, !!uid && restoredFor === `${uid}:${editor}`, anchor] as const;
}
