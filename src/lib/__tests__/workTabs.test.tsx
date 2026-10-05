// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import WorkTabs from '@/components/admin/WorkTabs';

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const items = [
  { key: 'text', label: 'Textos', content: <input aria-label="Borrador" defaultValue="" /> },
  { key: 'photo', label: 'Fotos', content: <input aria-label="Foto" type="file" /> },
];

it('loads a task on demand and preserves unfinished edits when returning', async () => {
  await act(async () => root.render(<WorkTabs label="Contenido" items={items} />));
  expect(host.querySelector('[aria-label="Foto"]')).toBeNull();
  const draft = host.querySelector('input')!; draft.value = 'Texto sin guardar';
  const tabs = host.querySelectorAll<HTMLButtonElement>('[role="tab"]');
  await act(async () => tabs[1].click());
  expect(host.querySelector('[aria-label="Foto"]')).toBeTruthy();
  expect(draft.closest('[role="tabpanel"]')?.hasAttribute('hidden')).toBe(true);
  await act(async () => tabs[0].click());
  expect(host.querySelector('input')).toBe(draft);
  expect(draft.value).toBe('Texto sin guardar');
  expect(draft.closest('[role="tabpanel"]')?.hasAttribute('hidden')).toBe(false);
});

it('supports keyboard navigation and prevents hiding a task while it is busy', async () => {
  await act(async () => root.render(<WorkTabs label="Contenido" items={items} />));
  const tabs = host.querySelectorAll<HTMLButtonElement>('[role="tab"]');
  await act(async () => tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })));
  expect(document.activeElement).toBe(tabs[1]);
  expect(tabs[1].getAttribute('aria-selected')).toBe('true');
  await act(async () => root.render(<WorkTabs disabled label="Contenido" items={items} />));
  await act(async () => tabs[0].click());
  expect(tabs[0].disabled).toBe(true);
  expect(tabs[1].getAttribute('aria-selected')).toBe('true');
});
