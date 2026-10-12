// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import PayPage from "@/app/app/pay/page";
import { t } from "../i18n";
import { publicStoreConfig } from "../storeConfig";

const mocks = vi.hoisted(() => ({
  read: vi.fn(), push: vi.fn(), token: vi.fn(async () => "token"), upload: vi.fn(async () => {}), locale: "es" as "es" | "en", search: "order=pay-order",
  payments: [] as Array<{ clientSecret: string; totalCents: number; returnUrl: string; onSuccess: () => void }>,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(mocks.search), useRouter: () => ({ push: mocks.push }) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => createElement("a", { href }, children) }));
vi.mock("next/dynamic", () => ({ default: () => (props: typeof mocks.payments[number]) => {
  mocks.payments.push(props);
  return createElement("div", { "data-card-total": props.totalCents, "data-card-secret": props.clientSecret, "data-return-url": props.returnUrl }, "Card payment");
} }));
vi.mock("firebase/firestore", () => ({ doc: (_db: unknown, _collection: string, id: string) => id, getDoc: mocks.read }));
vi.mock("@/lib/firebase/client", () => ({ db: {} }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ getToken: mocks.token }) }));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => ({ locale: mocks.locale, t: (key: Parameters<typeof t>[1], vars?: Record<string, string | number>) => t(mocks.locale, key, vars) }) }));
vi.mock("@/components/useStoreConfig", () => ({ useStoreConfig: () => ({ ...publicStoreConfig(), cardFeePct: 3 }) }));
vi.mock("@/components/portal/useZelleUpload", () => ({ useZelleUpload: () => mocks.upload }));

const order = { id: "pay-order", orderNum: "TEST-1", totalCents: 3000, cardFeeCents: 0, deliveryFeeCents: 0, fulfillment: "pickup", paymentStatus: "pending", paymentMethod: "zelle" };
const snapshot = (value: typeof order & { checkoutMode?: string } = order) => ({ id: value.id, exists: () => true, data: () => value });
let host: HTMLDivElement, root: Root;
const createObjectURL = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
const revokeObjectURL = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
beforeEach(() => {
  vi.clearAllMocks(); mocks.locale = "es"; mocks.search = "order=pay-order"; mocks.payments = [];
  mocks.read.mockReset().mockResolvedValue(snapshot()); mocks.token.mockReset().mockResolvedValue("token"); mocks.upload.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:test-proof") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn());
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals();
  if (createObjectURL) Object.defineProperty(URL, "createObjectURL", createObjectURL); else Reflect.deleteProperty(URL, "createObjectURL");
  if (revokeObjectURL) Object.defineProperty(URL, "revokeObjectURL", revokeObjectURL); else Reflect.deleteProperty(URL, "revokeObjectURL");
});
const render = () => act(async () => root.render(createElement(PayPage)));
const button = (key: Parameters<typeof t>[1]) => Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(b => b.textContent?.includes(t(mocks.locale, key)))!;
const respond = (value: Record<string, unknown>, status = 200) => vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify(value), { status }));
async function openSecondOrder() {
  mocks.search = "order=other-order";
  mocks.read.mockResolvedValue(snapshot({ ...order, id: "other-order", orderNum: "TEST-2", totalCents: 5000 }));
  await render();
}

it.each(["es", "en"] as const)("uses the server amount through card → Zelle → card in %s", async locale => {
  mocks.locale = locale;
  await render();
  respond({ method: "card", clientSecret: "test", totalCents: 3090, cardFeeCents: 90 });
  await act(async () => button("pay.payCard").click());
  expect(host.querySelector("[data-card-total]")?.getAttribute("data-card-total")).toBe("3090");
  expect(host.textContent).toContain("$30.90");
  await act(async () => button("pay.changeMethod").click());
  respond({ method: "zelle", totalCents: 3000, cardFeeCents: 0 });
  await act(async () => button("pay.payZelle").click());
  const instructions = host.querySelector('section[aria-label]')!;
  expect(instructions.textContent).toContain("$30.00");
  expect(Array.from(instructions.querySelectorAll("input")).map(input => input.value)).toContain("TEST-1");
  expect(host.textContent).not.toContain("$30.90");
  await act(async () => button("pay.changeMethod").click());
  respond({ method: "card", clientSecret: "test-new", totalCents: 3090, cardFeeCents: 90 });
  await act(async () => button("pay.payCard").click());
  expect(host.querySelector("[data-card-total]")?.getAttribute("data-card-total")).toBe("3090");
});

it("opens the confirmation when the order was paid in another tab", async () => {
  await render();
  respond({ ok: true, alreadyPaid: true });
  await act(async () => button("pay.payCard").click());
  expect(mocks.push).toHaveBeenCalledWith("/app/confirm?order=pay-order");
  expect(host.querySelector("[data-card-total]")).toBeNull();
});

it("copies the exact Zelle recipient and reference, with selectable fields if clipboard access fails", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  try {
    await render(); respond({ method: "zelle", totalCents: 3000, cardFeeCents: 0 });
    await act(async () => button("pay.payZelle").click());
    const region = host.querySelector('section[aria-label="Datos para la transferencia Zelle"]')!;
    const copyButtons = region.querySelectorAll<HTMLButtonElement>("button");
    await act(async () => copyButtons[0].click());
    expect(writeText).toHaveBeenLastCalledWith(publicStoreConfig().zelleRecipient);
    await act(async () => copyButtons[1].click());
    expect(writeText).toHaveBeenLastCalledWith("TEST-1");
    writeText.mockRejectedValueOnce(new Error("Clipboard unavailable"));
    await act(async () => copyButtons[1].click());
    expect(region.querySelector('[role="status"]')?.textContent).toContain("Selecciona");
    const reference = region.querySelectorAll("input")[1];
    await act(async () => reference.focus());
    expect(reference.readOnly).toBe(true);
    expect(reference.value.slice(reference.selectionStart!, reference.selectionEnd!)).toBe("TEST-1");
    expect(mocks.upload).not.toHaveBeenCalled();
  } finally {
    if (descriptor) Object.defineProperty(navigator, "clipboard", descriptor); else Reflect.deleteProperty(navigator, "clipboard");
  }
});

it("keeps the method chooser after a failed or incomplete payment response", async () => {
  await render();
  respond({ error: "El pedido cambió." }, 409);
  await act(async () => button("pay.payCard").click());
  expect(host.textContent).toContain("El pedido cambió.");
  expect(button("pay.payCard").disabled).toBe(false);
  respond({ clientSecret: "test" });
  await act(async () => button("pay.payCard").click());
  expect(host.textContent).toContain(t("es", "pay.startError"));
  expect(host.querySelector("[data-card-total]")).toBeNull();
});

it("distinguishes a read failure from a missing order and permits retry", async () => {
  mocks.read.mockRejectedValueOnce(new Error("Connection lost"));
  await render();
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(t("es", "pay.loadError"));
  expect(host.textContent).not.toContain(t("es", "pay.notFound"));
  await act(async () => button("pay.retry").click());
  expect(button("pay.payCard")).toBeDefined();
  expect(mocks.read).toHaveBeenCalledTimes(2);
});

it.each([
  { name: "card intent", body: { clientSecret: "secret-old-order", totalCents: 3090, cardFeeCents: 90 }, status: 200 },
  { name: "already paid result", body: { alreadyPaid: true }, status: 200 },
  { name: "error", body: { error: "Failure from the previous order" }, status: 409 },
])("ignores a late $name from order A while order B is starting payment", async ({ body, status }) => {
  let finishFirst!: (response: Response) => void, finishSecond!: (response: Response) => void;
  vi.mocked(fetch).mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }));
  await render();
  await act(async () => button("pay.payCard").click());
  const firstSignal = vi.mocked(fetch).mock.calls[0][1]!.signal!;
  expect(firstSignal.aborted).toBe(false);
  await openSecondOrder();
  expect(firstSignal.aborted).toBe(true);
  expect(host.textContent).toContain("TEST-2"); expect(host.textContent).toContain("$50.00");
  expect(button("pay.payCard").disabled).toBe(false);
  vi.mocked(fetch).mockImplementationOnce(() => new Promise(resolve => { finishSecond = resolve; }));
  await act(async () => button("pay.payCard").click());
  await act(async () => finishFirst(new Response(JSON.stringify(body), { status })));
  expect(button("pay.payCard").disabled).toBe(true); // Old finally must not unlock B.
  expect(host.querySelector("[data-card-secret]")).toBeNull();
  expect(host.textContent).not.toContain("Failure from the previous order");
  expect(mocks.push).not.toHaveBeenCalled();
  await act(async () => finishSecond(new Response(JSON.stringify({ clientSecret: "secret-new-order", totalCents: 5150, cardFeeCents: 150 }))));
  const card = host.querySelector("[data-card-secret]")!;
  expect(card.getAttribute("data-card-secret")).toBe("secret-new-order");
  expect(card.getAttribute("data-card-total")).toBe("5150");
  expect(card.getAttribute("data-return-url")).toContain("/app/confirm?order=other-order");
});

it("does not start an old payment when its token resolves after changing orders", async () => {
  let finish!: (token: string) => void;
  mocks.token.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await render(); await act(async () => button("pay.payCard").click());
  await openSecondOrder();
  await act(async () => finish("old-token"));
  expect(fetch).not.toHaveBeenCalled(); expect(mocks.push).not.toHaveBeenCalled();
  expect(button("pay.payCard").disabled).toBe(false);
});

async function selectProof(name: string) {
  const file = new File(["synthetic receipt"], name, { type: "image/jpeg" });
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  return file;
}

it.each(["success", "failure"])("ignores an old proof upload %s and resets the selected receipt when changing orders", async result => {
  let finishFirst!: () => void, failFirst!: (error: Error) => void, finishSecond!: () => void;
  const zelleOrder = { ...order, checkoutMode: "zelle-link" };
  mocks.read.mockResolvedValue(snapshot(zelleOrder));
  mocks.upload.mockImplementationOnce(() => new Promise<void>((resolve, reject) => { finishFirst = resolve; failFirst = reject; }));
  await render();
  const firstFile = await selectProof("order-a.jpg");
  await act(async () => button("common.sendProof").click());
  expect(mocks.upload).toHaveBeenCalledWith("pay-order", firstFile);
  await openSecondOrder();
  expect(host.querySelector("img")).toBeNull();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test-proof");
  expect(button("pay.payZelle").disabled).toBe(false);
  respond({ method: "zelle", totalCents: 5000, cardFeeCents: 0 });
  await act(async () => button("pay.payZelle").click());
  expect(button("common.sendProof").disabled).toBe(true); // No receipt carried over.
  const secondFile = await selectProof("order-b.jpg");
  mocks.upload.mockImplementationOnce(() => new Promise<void>(resolve => { finishSecond = resolve; }));
  await act(async () => button("common.sendProof").click());
  expect(mocks.upload).toHaveBeenLastCalledWith("other-order", secondFile);
  await act(async () => { if (result === "success") finishFirst(); else failFirst(new Error("Failure from the previous receipt")); });
  expect(mocks.push).not.toHaveBeenCalled();
  expect(host.textContent).not.toContain("Failure from the previous receipt");
  const send = [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === t("es", "orders.uploading"));
  expect(send?.disabled).toBe(true);
  await act(async () => finishSecond());
  expect(mocks.push).toHaveBeenCalledExactlyOnceWith("/app/orders");
});

it("ignores a Stripe success callback from an order that is no longer open", async () => {
  await render(); respond({ clientSecret: "secret-old-order", totalCents: 3090, cardFeeCents: 90 });
  await act(async () => button("pay.payCard").click());
  const oldPayment = mocks.payments.at(-1)!;
  await openSecondOrder();
  await act(async () => oldPayment.onSuccess());
  expect(mocks.push).not.toHaveBeenCalled();
  respond({ clientSecret: "secret-new-order", totalCents: 5150, cardFeeCents: 150 });
  await act(async () => button("pay.payCard").click());
  await act(async () => mocks.payments.at(-1)!.onSuccess());
  expect(mocks.push).toHaveBeenCalledExactlyOnceWith("/app/confirm?order=other-order");
});


it("lets a guest replace a selected receipt without sending until they confirm", async () => {
  mocks.read.mockResolvedValue(snapshot({ ...order, checkoutMode: "zelle-link" }));
  await render();
  await selectProof("first.jpg");
  expect(mocks.upload).not.toHaveBeenCalled();
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  const openPicker = vi.spyOn(input, "click");
  await act(async () => button("checkout.changeImage").click());
  expect(openPicker).toHaveBeenCalledOnce();
  const replacement = await selectProof("replacement.jpg");
  await act(async () => button("common.sendProof").click());
  expect(mocks.upload).toHaveBeenCalledExactlyOnceWith("pay-order", replacement);
  expect(mocks.push).toHaveBeenCalledExactlyOnceWith("/app/orders");
});

it("preserves a valid receipt after cancelling the picker or selecting a non-image", async () => {
  mocks.read.mockResolvedValue(snapshot({ ...order, checkoutMode: "zelle-link" }));
  await render(); const selected = await selectProof("receipt.jpg");
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  for (const files of [[], [new File(["not a receipt"], "video.mp4", { type: "video/mp4" })]]) {
    Object.defineProperty(input, "files", { configurable: true, value: files });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    expect(button("common.sendProof").disabled).toBe(false);
    expect(host.querySelector("img")).not.toBeNull();
  }
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(t("es", "checkout.zelleImageOnly"));
  await act(async () => button("common.sendProof").click());
  expect(mocks.upload).toHaveBeenCalledExactlyOnceWith("pay-order", selected);
});
