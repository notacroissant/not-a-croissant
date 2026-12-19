"use client";

import WorkTabs from "@/components/admin/WorkTabs";
import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import HelpTip from "@/components/ui/HelpTip";
import Icon, { IconLabel } from "@/components/ui/Icon";
import SiteMediaConfig from "@/components/admin/SiteMediaConfig";
import TextosTab, { type TextActions } from "@/components/admin/TextosTab";
import PruebaCalendario, { type VeredictoUI } from "@/components/admin/PruebaCalendario";
import { DEFAULT_DELIVERY_FEE_CENTS } from "@/lib/fees";
import { DEFAULT_INVOICE_DAYS, invoiceDaysFrom } from "@/lib/invoice";
import BackupStatus from "@/components/admin/BackupStatus";
import { useConfigTienda } from "@/components/admin/useConfigTienda";
import type { BizConfig } from "@/lib/bizConfig";

type SettingsNav = { anchor?: string; onTab?: (anchor: string) => void };
function BusinessConfig({
  anchor, onTab,
  config,
  onSave,
  extras,
}: {
  config: BizConfig;
  extras: React.ReactNode;
  onSave: (patch: Record<string, unknown>) => Promise<boolean>;
} & SettingsNav) {
  const [recipient, setRecipient] = useState(config.zelleRecipient);
  const [name, setName] = useState(config.zelleName);
  const [pickups, setPickups] = useState(config.pickupPoints.join("\n"));
  const [maxDozens, setMaxDozens] = useState(
    config.maxDozensPerDay ? String(config.maxDozensPerDay) : "",
  );
  const [deliveryFee, setDeliveryFee] = useState(
    String((config.deliveryFeeCents ?? DEFAULT_DELIVERY_FEE_CENTS) / 100),
  );
  const [cardFee, setCardFee] = useState(config.cardFeePct ? String(config.cardFeePct) : "");
  const [invoiceDays, setInvoiceDays] = useState(
    String(config.invoiceDaysUntilDue ?? DEFAULT_INVOICE_DAYS),
  );
  const [closedMessage, setClosedMessage] = useState(config.closedMessage);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const joined = config.pickupPoints.join("|");
  useEffect(() => {
    setRecipient(config.zelleRecipient);
    setName(config.zelleName);
    setPickups(config.pickupPoints.join("\n"));
    setMaxDozens(config.maxDozensPerDay ? String(config.maxDozensPerDay) : "");
    setDeliveryFee(String((config.deliveryFeeCents ?? DEFAULT_DELIVERY_FEE_CENTS) / 100));
    setCardFee(config.cardFeePct ? String(config.cardFeePct) : "");
    setInvoiceDays(String(config.invoiceDaysUntilDue ?? DEFAULT_INVOICE_DAYS));
    setClosedMessage(config.closedMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    config.zelleRecipient,
    config.zelleName,
    joined,
    config.maxDozensPerDay,
    config.deliveryFeeCents,
    config.invoiceDaysUntilDue,
    config.closedMessage,
  ]);

  async function save() {
    setBusy(true);
    setSaved(false);
    try {
      const ok = await onSave({
        zelleRecipient: recipient.trim(),
        zelleName: name.trim(),
        pickupPoints: pickups
          .split(/[\n,]/)
          .map((s) => s.trim())
          .filter(Boolean),
        maxDozensPerDay: Math.max(0, Math.floor(Number(maxDozens)) || 0),
        deliveryFeeCents: Math.max(0, Math.round((Number(deliveryFee) || 0) * 100)),
        cardFeePct: Math.max(0, Math.min(10, Number(cardFee) || 0)),
        invoiceDaysUntilDue: invoiceDaysFrom(invoiceDays),
        closedMessage: closedMessage.trim(),
      });
      if (ok) {
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ padding: 16, display: "grid", gap: 16 }}>
      <WorkTabs
        label="Ajustes del negocio"
        activeKey={onTab ? anchor === "copias" ? "soporte" : anchor === "entrega" || anchor === "capacidad" ? anchor : "cobros" : undefined}
        onSelect={key => onTab?.(key === "soporte" ? "copias" : key === "cobros" ? "" : key)}
        initial={
          typeof window !== "undefined" && window.location.hash === "#copias"
            ? "soporte"
            : undefined
        }
        items={[
          {
            key: "cobros",
            label: "Cobros",
            content: (
              <>
                {" "}
                {/* Cobros */}
                <CfgGroup
                  label={
                    <IconLabel name="card" size={14}>
                      Cobros
                    </IconLabel>
                  }
                  hint="Datos que ve el cliente al pagar por Zelle."
                >
                  <CfgField label="Zelle · correo o teléfono">
                    <input
                      className="field"
                      value={recipient}
                      onChange={(e) => setRecipient(e.target.value)}
                      placeholder="pagos@notacroissant.com"
                    />
                  </CfgField>
                  <CfgField label="Zelle · titular">
                    <input
                      className="field"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Not a Croissant"
                    />
                  </CfgField>
                  <CfgField
                    label={
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        Recargo por tarjeta (%, 0 = sin recargo)
                        <HelpTip
                          align="left"
                          text="Se suma este % al total SOLO cuando pagan con tarjeta/Apple/Google (Zelle nunca lo paga) y se muestra como línea aparte antes de pagar. Ojo: las reglas de Visa/Mastercard no permiten recargos en tarjetas de DÉBITO y NY exige mostrarlo claro — muchos negocios prefieren dejarlo en 0 e incentivar Zelle."
                        />
                      </span>
                    }
                  >
                    <input
                      className="field"
                      inputMode="decimal"
                      value={cardFee}
                      onChange={(e) => setCardFee(e.target.value)}
                      placeholder="0"
                      style={{ maxWidth: 110 }}
                    />
                  </CfgField>

                  <CfgField
                    label={
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        Plazo de las facturas (días)
                        <HelpTip
                          align="left"
                          text="Cuántos días tiene un cliente para pagar una factura que le mandas por Stripe desde un pedido. 0 = vence el mismo día. Los métodos de pago que verá (tarjeta, transferencia) NO se ponen aquí: son los que tengas configurados en tu cuenta de Stripe."
                        />
                      </span>
                    }
                  >
                    <input
                      className="field"
                      inputMode="numeric"
                      value={invoiceDays}
                      onChange={(e) => setInvoiceDays(e.target.value)}
                      placeholder={String(DEFAULT_INVOICE_DAYS)}
                      style={{ maxWidth: 110 }}
                    />
                  </CfgField>
                </CfgGroup>
              </>
            ),
          },
          {
            key: "entrega",
            label: "Entrega",
            content: (
              <>
                {" "}
                {/* Entrega */}
                <CfgGroup
                  label={
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <Icon name="truck" size={14} />
                      Entrega{" "}
                      <HelpTip
                        align="left"
                        text="Los puntos de retiro que ve el cliente (uno por línea) y el costo de envío que se suma a los pedidos de delivery. Costo 0 = envío gratis."
                      />
                    </span>
                  }
                  hint="Puntos de retiro y costo de envío."
                >
                  <CfgField label="Puntos de retiro (uno por línea)">
                    <textarea
                      className="field"
                      value={pickups}
                      onChange={(e) => setPickups(e.target.value)}
                      rows={2}
                      placeholder="Williamsburg&#10;Astoria"
                      style={{ width: "100%", resize: "vertical" }}
                    />
                  </CfgField>
                  <CfgField label="Costo de delivery (USD, 0 = gratis)">
                    <div style={{ display: "flex", alignItems: "center", gap: 6, maxWidth: 140 }}>
                      <span style={{ fontWeight: 700, color: "var(--text-faint)" }}>$</span>
                      <input
                        className="field"
                        inputMode="decimal"
                        value={deliveryFee}
                        onChange={(e) => setDeliveryFee(e.target.value)}
                        placeholder="10"
                      />
                    </div>
                  </CfgField>
                </CfgGroup>
              </>
            ),
          },
          {
            key: "capacidad",
            label: "Capacidad y cierre",
            content: (
              <>
                {" "}
                {/* Producción */}
                <CfgGroup
                  label={
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <Icon name="flame" size={14} />
                      Producción{" "}
                      <HelpTip
                        align="left"
                        text="Tope de docenas que aceptas por día. Cuando se llega al tope, la tienda deja de tomar pedidos para ese día. 0 = sin límite."
                      />
                    </span>
                  }
                  hint="Tope de docenas que puedes hornear por día."
                >
                  <CfgField label="Máx. docenas por día (0 = sin límite)">
                    <input
                      className="field"
                      inputMode="numeric"
                      value={maxDozens}
                      onChange={(e) => setMaxDozens(e.target.value)}
                      placeholder="0"
                      style={{ maxWidth: 120 }}
                    />
                  </CfgField>
                </CfgGroup>
                {/* Tienda cerrada */}
                <CfgGroup
                  label={
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <Icon name="moon" size={14} />
                      Tienda cerrada{" "}
                      <HelpTip
                        align="left"
                        text="Este mensaje se le muestra al cliente cuando cierras la tienda (por vacaciones, etc.). Para cerrarla, abre Operaciones › Calendario y reparto."
                      />
                    </span>
                  }
                  hint="Se muestra a los clientes cuando cierras la tienda desde Calendario y reparto."
                >
                  <CfgField label="Mensaje">
                    <textarea
                      className="field"
                      value={closedMessage}
                      onChange={(e) => setClosedMessage(e.target.value)}
                      rows={2}
                      placeholder="Estamos cerrados por vacaciones. Volvemos el 15."
                      style={{ width: "100%", resize: "vertical" }}
                    />
                  </CfgField>
                </CfgGroup>
              </>
            ),
          },
          { key: "soporte", label: "Integraciones y copias", content: extras },
        ]}
      />
      <button
        onClick={save}
        className="btn btn-terracotta"
        disabled={busy}
        style={{ padding: 13, fontSize: 14 }}
      >
        {busy ? "Guardando…" : saved ? "✓ Guardado" : "Guardar ajustes del negocio"}
      </button>
    </div>
  );
}

function CfgGroup({
  label,
  hint,
  children,
}: {
  label: React.ReactNode;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 9,
        paddingTop: 12,
        borderTop: "1px solid rgb(var(--ink-rgb) / .08)",
      }}
    >
      <div>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--ink)" }}>{label}</div>
        {hint && (
          <div style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 2 }}>{hint}</div>
        )}
      </div>
      {children}
    </div>
  );
}

function CfgField({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <label style={{ display: "block" }}>
      <div
        style={{
          fontSize: 11,
          fontWeight: 700,
          letterSpacing: ".05em",
          textTransform: "uppercase",
          color: "var(--text-faint)",
          marginBottom: 5,
        }}
      >
        {label}
      </div>
      {children}
    </label>
  );
}

export function NegocioTab({
  onSave, anchor, onTab,
}: {
  onSave: (patch: Record<string, unknown>) => Promise<boolean>;
} & SettingsNav) {
  const { cfg } = useConfigTienda();
  const { getToken } = useAuth();

  async function probar(fecha: string): Promise<VeredictoUI | null> {
    const token = await getToken();
    if (!token) return null;
    const res = await fetch("/api/admin/calendar/test", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ fecha }),
    });
    if (!res.ok) return null;
    return (await res.json().catch(() => null)) as VeredictoUI | null;
  }

  async function quitar(): Promise<string | null> {
    const token = await getToken();
    if (!token) return "No pudimos verificar tu sesión. Recarga la página.";
    const res = await fetch("/api/admin/calendar/test", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (res.ok && data.ok) return null;
    return data.error || "No se pudo quitar el evento de prueba.";
  }

  return (
    <BusinessConfig
      config={cfg}
      anchor={anchor} onTab={onTab}
      onSave={onSave}
      extras={
        <>
          <PruebaCalendario probar={probar} quitar={quitar} />
          <BackupStatus />
        </>
      }
    />
  );
}

export function PaginaTab({
  textActions,
  onSaveConfig,
}: {
  textActions: TextActions;
  onSaveConfig: (patch: Record<string, unknown>) => Promise<boolean>;
}) {
  return (
    <WorkTabs
      label="Editar contenido web"
      items={[
        { key: "textos", label: "Textos e idiomas", content: <TextosTab actions={textActions} /> },
        {
          key: "fotos",
          label: "Fotos y galería",
          content: <SiteMediaConfig onSave={onSaveConfig} />,
        },
      ]}
    />
  );
}
