"use client";
import { useCallback, useEffect, useLayoutEffect, useId, useRef, type ReactNode } from "react";
import Icon from "@/components/ui/Icon";
import { lockDocumentScroll } from "@/lib/browserScrollLock";
import styles from "./whatsappInbox.module.css";

/** A separate task surface: searching an order never compresses the conversation. */
export default function WhatsAppPanel({ open, title, onClose, children, footer, viewKey }: {
  open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; viewKey?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null), body = useRef<HTMLDivElement>(null), frame = useRef(0), titleId = useId();
  const revealField = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const active = document.activeElement as HTMLElement | null, container = body.current;
      if (!active || !container?.contains(active) || !active.matches("input,textarea,select")) return;
      const field = active.getBoundingClientRect(), bounds = container.getBoundingClientRect();
      if (field.bottom > bounds.bottom - 12) container.scrollTop += field.bottom - bounds.bottom + 12;
      else if (field.top < bounds.top + 12) container.scrollTop -= bounds.top - field.top + 12;
    });
  }, []);
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (!open) { if (node.open) node.close(); return; }
    const previous = document.activeElement as HTMLElement | null;
    const unlock = lockDocumentScroll();
    node.showModal();
    node.focus({ preventScroll: true });
    window.visualViewport?.addEventListener("resize", revealField);
    return () => {
      window.visualViewport?.removeEventListener("resize", revealField);
      cancelAnimationFrame(frame.current);
      if (node.open) node.close();
      unlock();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open, revealField]);
  useLayoutEffect(() => { if (open && body.current) body.current.scrollTop = 0; }, [open, viewKey]);
  return <dialog ref={dialog} className={styles.panel} aria-labelledby={titleId} tabIndex={-1}
    onCancel={e => { e.preventDefault(); onClose(); }}
    onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className={styles.panelFrame}>
      <header className={styles.panelHead}><h3 id={titleId}>{title}</h3><button type="button" className={styles.iconButton} aria-label="Cerrar panel" onClick={onClose}><Icon name="x" /></button></header>
      <div ref={body} className={styles.panelBody} data-whatsapp-panel-scroll onFocusCapture={revealField}>{open ? children : null}</div>
      {open && footer && <footer className={styles.panelFoot}>{footer}</footer>}
    </div>
  </dialog>;
}
