// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import GuestPromotionVerification from '@/components/portal/GuestPromotionVerification';
let host: HTMLDivElement, root: Root;
const token = vi.fn(async () => 'guest-token'), verified = vi.fn(), fetcher = vi.fn();
beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', fetcher); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it.each(['es', 'en'])('keeps the challenge across session rerenders, focuses the code and submits authenticated proof (%s)', async locale => {
  const render = () => root.render(<GuestPromotionVerification locale={locale} email="guest@example.com" token={token} onVerified={verified} />);
  fetcher.mockResolvedValueOnce({ ok: true, json: async () => ({ challengeId: 'abc' }) });
  await act(async () => render());
  await act(async () => host.querySelector('button')!.click());
  await act(async () => { await new Promise(r => setTimeout(r, 5)); });
  const input = host.querySelector('input')!;
  expect(document.activeElement).toBe(input);
  await act(async () => render());
  expect(host.querySelector('input')).toBe(input);
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '123456'); input.dispatchEvent(new Event('input', { bubbles: true })); });
  fetcher.mockResolvedValueOnce({ ok: true, json: async () => ({ verified: true }) });
  await act(async () => host.querySelectorAll('button')[1].click());
  expect(verified).toHaveBeenCalledOnce();
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({ action: 'verify', code: '123456', challengeId: 'abc' });
  expect(fetcher.mock.calls[1][1].headers.Authorization).toBe('Bearer guest-token');
});
it('retains the code after an error and exposes accessible feedback', async () => {
  fetcher.mockResolvedValueOnce({ ok: true, json: async () => ({ challengeId: 'abc' }) });
  await act(async () => root.render(<GuestPromotionVerification locale="es" email="guest@example.com" token={token} onVerified={verified} />));
  await act(async () => host.querySelector('button')!.click());
  fetcher.mockResolvedValueOnce({ ok: false, status: 429, json: async () => ({ error: 'Espera un minuto' }) });
  await act(async () => host.querySelector('button')!.click());
  expect(host.querySelector('[role="alert"]')?.textContent).toBe('Espera un minuto');
  expect(host.querySelector('input')?.getAttribute('aria-describedby')).toBe('guest-promotion-error');
  expect(verified).not.toHaveBeenCalled();
});
