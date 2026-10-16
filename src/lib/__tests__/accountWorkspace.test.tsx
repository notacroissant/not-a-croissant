// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { UserRole } from "../types";
import AccountPage from "@/app/app/account/page";
import TabBar from "@/components/portal/TabBar";

const state = vi.hoisted(() => ({ role: "admin" as UserRole, locale: "es", profileReady: true, update: vi.fn(), replace: vi.fn(), logout: vi.fn(), setLocale: vi.fn() }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: { uid: "test", email: "team@example.test" }, profile: state.profileReady ? { role: state.role, name: "Test", email: "team@example.test", phone: "123", defaultPickup: "Keep this pickup" } : null, loading: false, isGuest: false, logout: state.logout }) }));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => ({ locale: state.locale, t: (key: string) => key, setLocale: state.setLocale }) }));
vi.mock("@/lib/firebase/client", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({ doc: () => "users/test", updateDoc: (...args: unknown[]) => state.update(...args) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: state.replace }), usePathname: () => "/app/account" }));
vi.mock("next/link", () => ({ default: ({ href, children, prefetch: _prefetch, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { prefetch?: boolean }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/lib/format", () => ({ formatAddress: () => "Saved address" }));
vi.mock("@/components/portal/GuestOrderNotice", () => ({ default: () => null }));

let root: Root, host: HTMLDivElement;
beforeEach(() => {
  vi.clearAllMocks(); state.role = "admin"; state.locale = "es"; state.profileReady = true;
  state.update.mockResolvedValue(undefined); state.logout.mockResolvedValue(undefined);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const render = async () => { await act(async () => root.render(<><AccountPage /><TabBar /></>)); };
const hrefs = () => [...host.querySelectorAll("a")].map(a => a.getAttribute("href"));

it("puts admin tasks in the account and mobile navigation without purchase controls", async () => {
  await render();
  expect(hrefs()).toContain("/app/admin?s=whatsapp"); expect(hrefs()).toContain("/app/admin?s=pedidos");
  expect(hrefs()).toContain("/app/admin?s=pagos"); expect(hrefs()).toContain("/app/obrador");
  expect(hrefs()).toContain("/app/driver"); expect(hrefs()).not.toContain("/app/orders");
  expect(host.textContent).not.toContain("account.subTitle"); expect(host.textContent).not.toContain("Dirección de entrega");
  expect(host.querySelector('nav[aria-label="Navegación de trabajo"] a[aria-current="page"]')?.getAttribute("href")).toBe("/app/account");
});
it("keeps the customer account and navigation focused on purchasing", async () => {
  state.role = "customer"; await render();
  expect(hrefs()).toContain("/app/orders"); expect(hrefs()).not.toContain("/app/admin");
  expect(host.textContent).toContain("account.subTitle"); expect(host.textContent).toContain("Dirección de entrega");
});
it.each(["editor", "kitchen", "driver"] as const)("shows only the appropriate work destinations for %s", async role => {
  state.role = role; await render();
  expect(hrefs()).not.toContain("/app/admin?s=pagos"); expect(hrefs()).not.toContain("/app/admin?s=equipo");
  expect(hrefs()).not.toContain("/app/admin?s=whatsapp"); expect(hrefs()).not.toContain("/app/orders");
  if (role === "editor") expect(hrefs()).toContain("/app/admin?s=pagina");
  else expect(hrefs()).toContain(role === "kitchen" ? "/app/obrador" : "/app/driver");
});
it("does not clear saved purchase preferences when staff edit their profile", async () => {
  await render();
  await act(async () => [...host.querySelectorAll("button")].find(b => b.textContent === "common.edit")!.click());
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(state.update).toHaveBeenCalledWith("users/test", { name: "Test", phone: "123" });
});
it("waits for the role rather than flashing customer actions", async () => {
  state.profileReady = false; await render();
  expect(host.textContent).toContain("Cargando tu cuenta"); expect(hrefs()).not.toContain("/app/orders");
});
it("renders staff actions in English and preserves language settings", async () => {
  state.locale = "en"; await render();
  expect(host.textContent).toContain("Your workspace"); expect(host.textContent).toContain("Pending payments");
  await act(async () => [...host.querySelectorAll("button")].find(b => b.textContent === "Español")!.click());
  expect(state.update).toHaveBeenCalledWith("users/test", { locale: "es" }); expect(state.setLocale).toHaveBeenCalledWith("es");
});
