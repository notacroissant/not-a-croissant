"use client";

export function FulfillmentButton({
  active,
  onClick,
  title,
  sub,
  disabled = false,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  title: React.ReactNode;
  sub: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      // No background of its own: the sliding thumb behind it is the selection,
      // and an opaque one here would simply cover it up.
      className="nac-seg-item"
      aria-pressed={active}
      style={{
        borderRadius: 12,
        padding: 13,
        textAlign: "center",
        fontSize: 12.5,
        fontWeight: 700,
        color: active ? "var(--cream)" : "rgb(var(--ink-rgb) / .7)",
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {title}
      <div style={{ fontWeight: 400, fontSize: 10.5, opacity: 0.75, marginTop: 2 }}>{sub}</div>
    </button>
  );
}

export function PaymentRow({
  active,
  onClick,
  icon,
  label,
  hint,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  hint: string;
}) {
  return (
    <button
      onClick={onClick}
      type="button"
      aria-pressed={active}
      className="btn quick-payment-choice"
      style={{
        background: "#fff",
        border: `2px solid ${active ? "var(--terracotta)" : "var(--line)"}`,
        borderRadius: 14,
        padding: "13px 16px",
        display: "flex",
        alignItems: "center",
        gap: 12,
        fontSize: 13.5,
        flex: "none",
        color: active ? "var(--terracotta)" : "var(--ink)",
      }}
    >
      <span style={{ display: "flex" }}>{icon}</span>
      <span style={{ flex: 1, fontWeight: 600, textAlign: "left", color: "var(--ink)" }}>
        {label}
      </span>
      <span style={{ fontSize: 11.5, color: "var(--text-faint)" }}>{hint}</span>
    </button>
  );
}
