// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ user: null as null | { uid: string; email: string; emailVerified: boolean; reload: () => Promise<void>; getIdToken: () => Promise<string> }, signup: vi.fn(), signin: vi.fn() }));
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: mocks.user, isGuest: false, loading: false, signUpEmail: mocks.signup, signInEmail: mocks.signin, signInGoogle: vi.fn(), logout: vi.fn() }) }));
vi.mock('@/context/I18nContext', () => ({ useI18n: () => ({ locale: 'es' }) }));
vi.mock('firebase/auth', () => ({ sendEmailVerification: vi.fn() }));
vi.mock('@/lib/imageCompress', () => ({ compressImage: async (f: File) => f }));
import SocioPage from '@/app/socio/page';
import { SOCIO_DRAFT_KEY } from '../socioDraft';
const fields = { name: 'Maria Lopez', club: 'Test Club', memberCode: 'TST-123' };
const image = 'data:image/png;base64,aGVsbG8=';
let node: HTMLDivElement, root: Root;
const api = vi.fn(async (url: unknown) => new Response(JSON.stringify(String(url).includes('card-read') ? { fields, read: true } : { application: null, status: 'pending' })));
beforeEach(() => {
  mocks.user = null; mocks.signup.mockReset(); api.mockClear(); sessionStorage.clear(); vi.stubGlobal('fetch', api);
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.unstubAllGlobals(); });
const mount = async () => { await act(async () => root.render(createElement(SocioPage))); };
const click = async (text: string) => { const button = [...node.querySelectorAll('button')].find(b => b.textContent === text)!; expect(button).toBeTruthy(); await act(async () => button.click()); };
const setInput = async (type: string, value: string) => { await act(async () => { const input = node.querySelector(`input[type="${type}"]`)!; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); }); };
it('starts with photo and automatically advances to prefilled review after reading, without account or application creation', async () => {
  await mount(); expect(node.textContent).toContain('Empieza con tu carnet SOCIO'); expect(node.querySelector('input[type="email"]')).toBeNull();
  vi.stubGlobal('FileReader', class { result = image; onload: (() => void) | null = null; readAsDataURL() { this.onload?.(); } });
  const file = new File(['photo'], 'card.png', { type: 'image/png' });
  await act(async () => { const input = node.querySelector('input[type="file"]')!; Object.defineProperty(input, 'files', { value: [file] }); input.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(node.textContent).toContain('Tus datos, listos');
  expect([...node.querySelectorAll('input')].map(i => i.value)).toContain(fields.name);
  expect(api).toHaveBeenCalledTimes(1); expect(String(api.mock.calls[0][0])).toBe('/api/members/card-read');
  expect(JSON.parse(sessionStorage.getItem(SOCIO_DRAFT_KEY)!).fields).toEqual(fields);
});
it('restores a draft, does not ask for the name twice, and uses it when creating the account', async () => {
  sessionStorage.setItem(SOCIO_DRAFT_KEY, JSON.stringify({ image, fields, savedAt: Date.now() })); await mount();
  await click('Estos son mis datos · Continuar');
  expect(node.textContent).toContain('Guárdalo en tu cuenta'); expect(node.querySelector('input[autocomplete="name"]')).toBeNull();
  await setInput('email', 'test@example.test'); await setInput('password', 'test-password');
  await act(async () => node.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(mocks.signup).toHaveBeenCalledWith(fields.name, 'test@example.test', 'test-password');
});
it('never submits an unverified account or labels a pending application as approved', async () => {
  mocks.user = { uid: 'test', email: 'test@example.test', emailVerified: false, reload: async () => {}, getIdToken: async () => 'token' };
  sessionStorage.setItem(SOCIO_DRAFT_KEY, JSON.stringify({ image, fields, savedAt: Date.now() })); await mount();
  await click('Estos son mis datos · Continuar'); await click('Ya verifiqué mi correo · Enviar carnet');
  expect(api).not.toHaveBeenCalled(); expect(node.textContent).toContain('Verifica tu correo');
  mocks.user.emailVerified = true; await click('Ya verifiqué mi correo · Enviar carnet');
  expect(node.textContent).toContain('Tu membresía está pendiente de revisión'); expect(node.textContent).not.toContain('Ya estás verificado');
  expect(sessionStorage.getItem(SOCIO_DRAFT_KEY)).toBeNull();
});
