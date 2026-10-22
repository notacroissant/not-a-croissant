// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAccountingData } from "@/components/admin/accounting/useAccountingData";
import {
  DEFAULT_ACCOUNTS,
  defaultLedgerConfig,
  type AccountingData,
} from "../accounting";

const auth = vi.hoisted(() => ({ user: { getIdToken: async () => "token" } }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));
const data = (): AccountingData => ({
  config: { ...defaultLedgerConfig(), lastSyncAt: 1 },
  accounts: DEFAULT_ACCOUNTS,
  entries: [],
  bills: [],
  statements: [],
  issues: [],
  receivables: [],
  complete: true,
});
const response = (value: unknown, ok = true) => ({
  ok,
  json: async () => value,
});
let host: HTMLDivElement,
  root: Root,
  state: ReturnType<typeof useAccountingData>;
const request = vi.fn();
function Probe({
  demoData,
  costsOnly = false,
}: {
  demoData?: AccountingData;
  costsOnly?: boolean;
}) {
  state = useAccountingData(demoData, costsOnly);
  return null;
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", request);
  request.mockReset().mockResolvedValue(response(data()));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const mount = async (props = {}) => {
  await act(async () => root.render(<Probe {...props} />));
};

it("loads with authentication and blocks all network mutations in demo mode", async () => {
  await mount({ demoData: data() });
  let result: boolean | undefined;
  await act(async () => {
    result = await state.run({ action: "entry" });
    await state.load(true);
  });
  expect(result).toBe(false);
  expect(state.error).toContain("datos ficticios");
  expect(request).not.toHaveBeenCalled();
});

it("reuses a failed mutation key on retry and rotates it after success", async () => {
  await mount();
  expect(request.mock.calls[0][1].headers.Authorization).toBe("Bearer token");
  const bodies: Record<string, unknown>[] = [];
  request.mockImplementation(async (_url, init) => {
    if (init.method === "GET") return response(data());
    bodies.push(JSON.parse(init.body));
    return bodies.length === 1
      ? response({ error: "Retry" }, false)
      : response({ id: "saved" });
  });
  const body = { action: "entry", amountCents: 1200 };
  await act(async () => {
    expect(await state.run(body)).toBe(false);
  });
  await act(async () => {
    expect(await state.run(body)).toBe(true);
  });
  await act(async () => {
    expect(await state.run(body)).toBe(true);
  });
  expect(bodies[0].requestId).toEqual(bodies[1].requestId);
  expect(bodies[2].requestId).not.toEqual(bodies[1].requestId);
});

it("changes the retry key when the user changes the mutation", async () => {
  await mount();
  request.mockResolvedValue(response({ error: "Retry" }, false));
  await act(async () => {
    await state.run({ action: "entry", amountCents: 100 });
  });
  const first = JSON.parse(request.mock.calls.at(-1)![1].body).requestId;
  await act(async () => {
    await state.run({ action: "entry", amountCents: 200 });
  });
  expect(JSON.parse(request.mock.calls.at(-1)![1].body).requestId).not.toBe(
    first,
  );
});

it("shares a lock across mutation, duplicate clicks and refresh", async () => {
  await mount();
  let release!: (value: ReturnType<typeof response>) => void;
  request.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  let pending!: Promise<boolean>;
  await act(async () => {
    pending = state.run({ action: "entry" });
  });
  expect(state.busy).toBe(true);
  const count = request.mock.calls.length;
  await act(async () => {
    expect(await state.run({ action: "entry" })).toBe(false);
    await state.load(true);
  });
  expect(request).toHaveBeenCalledTimes(count);
  await act(async () => {
    release(response({ id: "saved" }));
    expect(await pending).toBe(true);
  });
  expect(state.busy).toBe(false);
});

it("distinguishes a saved mutation from a failed subsequent refresh", async () => {
  await mount();
  request
    .mockResolvedValueOnce(response({ id: "saved" }))
    .mockRejectedValueOnce(new Error("Offline"));
  const onSaved = vi.fn();
  await act(async () => {
    expect(await state.run({ action: "entry" }, onSaved)).toBe(true);
  });
  expect(state.error).toContain("El movimiento se guardó");
  expect(onSaved).not.toHaveBeenCalled();
  expect(state.busy).toBe(false);
});

it("passes refreshed data and the saved id to correction handlers", async () => {
  await mount();
  const refreshed = data(),
    onSaved = vi.fn();
  request
    .mockResolvedValueOnce(response({ id: "draft-id" }))
    .mockResolvedValueOnce(response(refreshed));
  await act(async () => {
    await state.run({ action: "correct-invoice" }, onSaved);
  });
  expect(onSaved).toHaveBeenCalledWith(refreshed, "draft-id");
  expect(state.notice).toContain("Borrador de corrección preparado");
});

it.each([false, true])(
  "keeps background sync separate from costs-only mode (%s)",
  async (costsOnly) => {
    vi.useFakeTimers();
    await mount({ costsOnly });
    request.mockClear();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });
    if (costsOnly) expect(request).not.toHaveBeenCalled();
    else
      expect(request).toHaveBeenCalledWith(
        "/api/admin/accounting",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ action: "sync" }),
        }),
      );
  },
);
