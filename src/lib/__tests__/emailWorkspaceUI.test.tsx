// @vitest-environment jsdom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyCampaignContent, emptyCampaignStats, type EmailCampaign, type CampaignListResponse } from "../emailCampaign";
import type { SubscribersPage } from "../newsletter";
const auth = vi.hoisted(() => ({ getToken: vi.fn(async () => "admin-session") }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("next/dynamic", () => ({ default: () => () => createElement("p", null, "Plantillas e historial") }));
vi.mock("@/components/ui/Sheet", () => ({ default: ({ open, title, children, footer, onClose }: { open: boolean; title: ReactNode; children: ReactNode; footer: ReactNode; onClose: () => void }) => open ? createElement("section", { role: "dialog" }, createElement("h2", null, title), createElement("button", { onClick: onClose }, "Cerrar"), children, footer) : null }));
import EmailWorkspace from "@/components/admin/email/EmailWorkspace";
import Campaigns from "@/components/admin/email/Campaigns";
import Subscribers from "@/components/admin/email/Subscribers";
import type { EmailRequest } from "@/components/admin/email/emailClient";

let host: HTMLDivElement, root: Root;
let campaigns: Map<string, EmailCampaign>, list: CampaignListResponse, subscriberPage: SubscribersPage;
const id = "12345678-1234-4234-8234-123456789abc";
const actions = { list: vi.fn(), save: vi.fn(), preview: vi.fn() };
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
const requestMock = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (url.includes("/subscribers")) return response(subscriberPage);
  if (url === "/api/admin/email/preview") return response({ subject: "Preview", html: '<html><body><a href="https://example.invalid">A safe preview</a></body></html>' });
  if (url === "/api/admin/email/campaigns" && init?.method === "POST") {
    const body = JSON.parse(String(init.body));
    const campaign: EmailCampaign = { ...body, version: (campaigns.get(body.id)?.version ?? 0) + 1, status: "draft", createdAt: Date.now(), updatedAt: Date.now(), scheduledAt: null, startedAt: null, completedAt: null, buildComplete: false, stats: emptyCampaignStats(), error: null };
    campaigns.set(campaign.id, campaign); return response({ campaign });
  }
  if (url.startsWith("/api/admin/email/campaigns/")) {
    const campaign = campaigns.get(url.split("/").at(-1)!.split("?")[0]);
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      const next = { ...campaign!, status: body.action === "schedule" ? "scheduled" : "preparing", scheduledAt: body.scheduledAt ?? null, version: campaign!.version + 1 } as EmailCampaign;
      campaigns.set(next.id, next); return response({ campaign: next });
    }
    return response({ campaign, recipients: [], nextCursor: null, stats: campaign!.stats, statsComplete: campaign!.buildComplete });
  }
  return response({ ...list, campaigns: [...campaigns.values()] });
};
const visible = (element: Element) => !element.closest("[hidden]");
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find(item => visible(item) && item.textContent === label)!;
const field = (label: string) => {
  const parent = [...document.querySelectorAll<HTMLLabelElement>("label")].find(item => visible(item) && item.textContent?.startsWith(label));
  const input = parent?.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input,textarea,select");
  if (!input) throw new Error(`Missing field: ${label}`);
  return input;
};
async function click(label: string) { await act(async () => button(label).click()); }
async function change(label: string, value: string) {
  const input = field(label);
  await act(async () => {
    const prototype = input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
const posts = () => vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "POST");
async function mount() { await act(async () => root.render(createElement(EmailWorkspace, { correosActions: actions }))); }
async function fillDraft() {
  await click("Nueva campaña"); await change("Nombre interno", "Horneada de noviembre");
  await change("Asunto · español", "Medialunas este finde"); await change("Mensaje · español", "Pide tu caja para compartir.");
  await click("English"); await change("Subject · English", "Medialunas this weekend"); await change("Message · English", "Order your box to share.");
}
function savedCampaign(): EmailCampaign {
  const content = emptyCampaignContent();
  content.es.subject = "Novedad"; content.es.message = "Mensaje"; content.en.subject = "News"; content.en.message = "Message";
  return { id, name: "Campaña guardada", audience: "all", content, status: "draft", version: 4, createdAt: 1793059200000, updatedAt: 1793059200000, scheduledAt: null, startedAt: null, completedAt: null, buildComplete: false, stats: emptyCampaignStats(), error: null };
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  window.history.replaceState(null, "", "/app/admin?s=email");
  campaigns = new Map();
  list = { campaigns: [], nextCursor: null, overview: { totalCampaigns: 0, activeCampaigns: 0, stats: emptyCampaignStats(), countsComplete: true }, health: { providerConfigured: true, webhookConfigured: false, cronConfigured: true, lastRunAt: null, lastError: null, providerReadAccess: null, scheduleIntervalMinutes: 5 } };
  subscriberPage = { rows: [], nextCursor: null, total: 4, counts: { active: 3, pending: 1, unsubscribed: 0, suppressed: 0, es: 2, en: 2 }, activeByLocale: { es: 1, en: 2 }, countsComplete: true, scanned: 4 };
  vi.stubGlobal("fetch", vi.fn(requestMock));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("email workspace", () => {
  it("loads only read endpoints and explains acceptance separately from delivery", async () => {
    list.overview.stats.sent = 18; list.overview.stats.delivered = 15;
    await mount();
    expect(posts()).toHaveLength(0);
    expect([...host.querySelectorAll('nav[aria-label="Vistas de email"] button')].map(item => item.textContent)).toEqual(["Resumen", "Campañas", "Suscriptores", "Automáticos"]);
    expect(host.textContent).toContain("Incluidas dentro de los aceptados");
    expect(host.textContent).toContain("1 español · 2 inglés");
    await click("Automáticos"); expect(host.textContent).toContain("Plantillas e historial"); expect(posts()).toHaveLength(0);
  });

  it("keeps both language drafts when closing the editor and changing views", async () => {
    await mount(); await fillDraft(); await click("Cerrar");
    await click("Resumen"); await click("Campañas"); await click("Continuar borrador");
    expect(field("Subject · English").value).toBe("Medialunas this weekend");
    await click("Español"); expect(field("Asunto · español").value).toBe("Medialunas este finde");
    expect(posts()).toHaveLength(0);
    await click("Guardar borrador");
    const saved = JSON.parse(String(posts()[0][1]?.body));
    expect(saved.id).toMatch(/^[a-f0-9-]{36}$/); expect(saved.content.en.message).toBe("Order your box to share.");
    expect(posts()).toHaveLength(1);
  });

  it("renders an isolated preview without sending and requires a separate final confirmation", async () => {
    await mount(); await fillDraft(); await click("Vista previa");
    const preview = host.querySelector("iframe")!;
    expect(preview.getAttribute("sandbox")).toBe(""); expect(preview.getAttribute("srcdoc")).toContain("A safe preview");
    expect(posts().map(([url]) => url)).toEqual(["/api/admin/email/preview"]);
    await click("Volver a editar"); await click("Revisar envío");
    expect(button("Confirmar y enviar").disabled).toBe(true);
    expect(posts().map(([url]) => url)).not.toContain(expect.stringMatching(/\/campaigns\/.+/));
    expect(host.textContent).toContain("3 suscriptores activos");
    await act(async () => (document.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    await click("Confirmar y enviar");
    const send = posts().find(([url]) => String(url).startsWith("/api/admin/email/campaigns/"))!;
    expect(JSON.parse(String(send[1]?.body))).toEqual({ action: "start", expectedVersion: 1 });
    expect(host.textContent).toContain("Preparando destinatarios");
  });

  it("does not turn unavailable counts into zero or authorize an incomplete audience", async () => {
    campaigns.set(id, savedCampaign()); subscriberPage.countsComplete = false;
    await mount(); await click("Campañas"); await click("Ver campaña"); await click("Revisar envío");
    expect(host.textContent).toContain("Al menos 3 suscriptores activos");
    await act(async () => (document.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    expect(button("Confirmar y enviar").disabled).toBe(true);
    expect(host.textContent).toContain("recuento de destinatarios está incompleto");
    expect(posts()).toHaveLength(0);
  });

  it("uses New York wall time for scheduling even when the browser clock is UTC", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-10-26T20:00:00Z"));
    campaigns.set(id, savedCampaign());
    await mount(); await click("Campañas"); await click("Ver campaña"); await click("Revisar envío");
    await change("Cuándo enviar", "scheduled"); await change("Fecha y hora de Nueva York", "2026-11-04T10:30");
    await act(async () => (document.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    await click("Confirmar programación");
    const send = posts().find(([url]) => String(url).endsWith(id))!;
    expect(JSON.parse(String(send[1]?.body))).toEqual({ action: "schedule", expectedVersion: 4, scheduledAt: Date.parse("2026-11-04T15:30:00Z") });
  });

  it("keeps an uncertain send review open and checks state with GET before retrying", async () => {
    campaigns.set(id, savedCampaign());
    vi.mocked(fetch).mockImplementation(async (url, init) => String(url).endsWith(id) && init?.method === "POST" ? response({ error: "Respuesta interrumpida. Comprueba el estado." }, 503) : requestMock(url, init));
    await mount(); await click("Campañas"); await click("Ver campaña"); await click("Revisar envío");
    await act(async () => (document.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    await click("Confirmar y enviar");
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    expect(host.textContent).toContain("Respuesta interrumpida");
    await click("Comprobar estado de la campaña");
    expect(posts()).toHaveLength(1); expect(button("Confirmar y enviar").disabled).toBe(true);
  });

  it("shows failed metrics as unavailable and can retry without a send", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(response({ error: "Servicio no disponible" }, 503));
    await mount(); expect(host.querySelector('[role="alert"]')?.textContent).toContain("Servicio no disponible");
    expect(host.textContent).toContain("—"); await click("Actualizar");
    expect(host.querySelector('[role="alert"]')).toBeNull(); expect(posts()).toHaveLength(0);
  });
});

describe("subscribers", () => {
  it("paginates an empty filtered page and requires confirmation before a manual unsubscribe", async () => {
    let page = { ...subscriberPage, rows: [], nextCursor: "opaque-next" } as SubscribersPage;
    const api = vi.fn(async (_path: string, options?: { body?: unknown }) => options?.body ? { ok: true } : page) as unknown as EmailRequest;
    await act(async () => root.render(createElement(Subscribers, { request: api, visible: true, onChanged: vi.fn() })));
    expect(button("Siguiente").disabled).toBe(false);
    expect(host.textContent).toContain("No hay coincidencias en esta página");
    expect(host.textContent).toContain("Continúa con Siguiente");
    expect(host.textContent).not.toContain("No hay suscriptores con estos filtros");
    page = { ...subscriberPage, rows: [{ id: "sofia%40example.invalid", email: "sofia@example.invalid", locale: "es", status: "active", createdAt: 1793059200000, updatedAt: null, confirmedAt: 1793059200000, unsubscribedAt: null, consentVersion: "v1", consentSource: "website", legacy: false, suppressionReason: null }], nextCursor: null };
    await click("Siguiente"); await click("Dar de baja");
    expect(vi.mocked(api).mock.calls.filter(([, options]) => options?.body)).toHaveLength(0);
    await click("Confirmar baja");
    expect(vi.mocked(api).mock.calls.find(([, options]) => options?.body)?.[1]?.body).toEqual({ action: "unsubscribe", id: "sofia%40example.invalid" });
    expect(host.textContent).toContain("está de baja de las campañas");
  });
});

it("never processes a queued campaign merely by opening its report", async () => {
  const campaign = { ...savedCampaign(), status: "sending" as const };
  const api = vi.fn(async () => ({ campaign, recipients: [], nextCursor: null, stats: campaign.stats, statsComplete: false })) as unknown as EmailRequest;
  await act(async () => root.render(createElement(Campaigns, { request: api, response: { ...list, campaigns: [campaign] }, visible: true, newDraftNonce: 0, selectedCampaignId: id, onChanged: vi.fn() })));
  expect(vi.mocked(api).mock.calls.every(([, options]) => !options?.body)).toBe(true);
  expect(host.textContent).toContain("Continuar procesamiento");
});

it("follows panel-search navigation to automatics while the email workspace is already mounted", async () => {
  await mount();
  await act(async () => {
    window.history.pushState(null, "", "/app/admin?s=email#automaticos");
    window.dispatchEvent(new Event("nac-panel-navigation"));
  });
  expect(button("Automáticos").getAttribute("aria-current")).toBe("page");
  expect(posts()).toHaveLength(0);
});

it("blocks a second save and closing while a save is pending, then preserves edits on failure", async () => {
  await mount(); await fillDraft();
  let finish: (value: Response) => void = () => {};
  vi.mocked(fetch).mockImplementation((url, init) => String(url) === "/api/admin/email/campaigns" && init?.method === "POST"
    ? new Promise(resolve => { finish = resolve; }) : requestMock(url, init));
  const save = button("Guardar borrador");
  await act(async () => { save.click(); save.click(); button("Cerrar").click(); });
  expect(posts()).toHaveLength(1);
  await click("Cerrar"); expect(host.querySelector('[role="dialog"]')).not.toBeNull();
  expect(field("Subject · English").disabled).toBe(true);
  await act(async () => finish(response({ error: "No se pudo guardar el borrador." }, 503)));
  expect(field("Subject · English").value).toBe("Medialunas this weekend");
  expect(button("Guardar borrador").disabled).toBe(false);
  expect(host.textContent).toContain("No se pudo guardar el borrador");
});

it("uses pending recipients to measure progress without counting later bounces twice", async () => {
  const campaign = { ...savedCampaign(), status: "sending" as const, buildComplete: true, stats: { ...emptyCampaignStats(), total: 100, queued: 20, sent: 80, failed: 5 } };
  const api = vi.fn(async () => ({ campaign, recipients: [], nextCursor: null, stats: campaign.stats, statsComplete: true })) as unknown as EmailRequest;
  await act(async () => root.render(createElement(Campaigns, { request: api, response: { ...list, campaigns: [campaign] }, visible: true, newDraftNonce: 0, selectedCampaignId: id, onChanged: vi.fn() })));
  expect(host.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("80");
});
