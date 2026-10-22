import HelpTip from "@/components/ui/HelpTip";

export function PriceField({
  label,
  help,
  value,
  onChange,
  valid,
  placeholder,
  optional,
}: {
  label: string;
  help: string;
  value: string;
  onChange: (v: string) => void;
  valid: boolean;
  placeholder?: string;
  optional?: boolean;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span
        style={{
          flex: 1,
          fontSize: 12.5,
          color: "rgb(var(--ink-rgb) / .7)",
          display: "inline-flex",
          alignItems: "center",
          gap: 5,
        }}
      >
        {label}
        <HelpTip align="left" text={help} />
      </span>
      <span
        style={{
          fontSize: 14,
          fontWeight: 700,
          color: valid ? "var(--ink)" : "var(--terracotta)",
        }}
      >
        $
      </span>
      <input
        className="field"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        style={{
          maxWidth: 92,
          padding: "8px 10px",
          fontSize: 13.5,
          textAlign: "right",
          borderColor: valid ? undefined : "var(--terracotta)",
        }}
      />
      {optional && (
        <span style={{ fontSize: 10.5, color: "var(--text-faint)", width: 46 }}>
          opcional
        </span>
      )}
      {!optional && <span style={{ width: 46 }} />}
    </div>
  );
}
