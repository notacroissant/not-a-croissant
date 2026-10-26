import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const state = vi.hoisted(() => ({ docs: new Map<string, Record<string, any>>(), ledger: vi.fn() }));
vi.mock('@/lib/firebase/admin', () => {
  const ref = (path: string) => ({ path, get: async () => snap(path), update: async (patch: object) => { state.docs.set(path, { ...state.docs.get(path), ...patch }); } });
  const snap = (path: string) => ({ exists: state.docs.has(path), data: () => state.docs.get(path) });
  return { adminDb: () => ({ doc: ref, runTransaction: async (callback: (tx: any) => Promise<unknown>) => callback({ getAll: async (...refs: { path: string }[]) => refs.map(r => snap(r.path)), set: (r: { path: string }, value: any) => state.docs.set(r.path, value), create: (r: { path: string }, value: any) => { if (state.docs.has(r.path)) throw new Error('exists'); state.docs.set(r.path, value); } }) }) };
});
vi.mock('../accountingServer', () => ({ accountingData: state.ledger }));
vi.mock('../ingredientCostsServer', () => ({ ingredientData: vi.fn() }));
vi.mock('../assistantTodayServer', () => ({ loadTodayFacts: vi.fn(async () => ({ facts: [{ id: 'today-orders', label: 'Pedidos hoy', value: '2', href: '/app/admin?s=pedidos' }], warnings: [] })) }));
vi.mock('../kitchenServer', () => ({ loadKitchen: vi.fn() }));
import { runAssistant, savedAssistantResult, assistantThread } from '../businessAssistantServer';
import { defaultLedgerConfig, DEFAULT_ACCOUNTS, ledgerToday } from '../accounting';
const request = { requestId: 'one', mode: 'query' as const, question: 'Gastos', from: '2026-09-01', to: '2026-09-17', recipeId: '', productId: '' };
const providerReply = (value: unknown) => new Response(JSON.stringify({ id: 'provider-chat', status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(value) }] }], usage: { input_tokens: 100, output_tokens: 30 } }));
beforeEach(() => {
  state.docs.clear(); state.ledger.mockClear(); vi.stubEnv('OPENAI_API_KEY', 'test-secret'); vi.stubEnv('OPENAI_MODEL', 'gpt-4.1-mini');
  state.ledger.mockResolvedValue({ config: defaultLedgerConfig(), accounts: DEFAULT_ACCOUNTS, entries: [], bills: [], statements: [], issues: [], receivables: [], complete: false });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ id: 'provider-1', status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify({ answer: 'El libro está incompleto.', factIds: ['expenses'], draft: null }) }] }], usage: { input_tokens: 100, output_tokens: 40 } }), { status: 200 })));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe('real provider contract and persistence', () => {
  it('uses Responses structured outputs, bounded server context and no provider storage', async () => {
    const result = await runAssistant(request, 'admin');
    const [url, options] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/responses');
    const payload = JSON.parse(options!.body as string);
    expect(payload.store).toBe(false); expect(payload.text.format.strict).toBe(true); expect(payload.max_output_tokens).toBe(1800);
    expect(payload.input).not.toContain('test-secret'); expect(payload.input).not.toContain('receiptUrl');
    expect(await savedAssistantResult(result.id, 'admin')).toEqual(result);
    expect(state.docs.get(`businessAssistantRuns/${result.id}`)?.usage.output_tokens).toBe(40);
    expect(await runAssistant(request, 'admin')).toEqual(result); expect(fetch).toHaveBeenCalledTimes(1);
    await expect(savedAssistantResult(result.id, 'another-admin')).rejects.toMatchObject({ status: 404 });
    await expect(runAssistant({ ...request, question: 'Changed' }, 'admin')).rejects.toMatchObject({ status: 409 });
  });
  it('does not call the provider without a key or after the daily cap', async () => {
    vi.stubEnv('OPENAI_API_KEY', ''); await expect(runAssistant(request, 'admin')).rejects.toThrow('falta activar'); expect(fetch).not.toHaveBeenCalled();
    vi.stubEnv('OPENAI_API_KEY', 'key'); state.docs.set(`rateLimits/assistant-day-${ledgerToday()}`, { count: 100 });
    await expect(runAssistant(request, 'admin')).rejects.toMatchObject({ status: 429 }); expect(fetch).not.toHaveBeenCalled();
  });
  it('keeps invalid model output for audit but never exposes it as a valid answer', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ id: 'bad', status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify({ answer: 'Invented', factIds: ['fake-id'], draft: null }) }] }] })));
    await expect(runAssistant(request, 'admin')).rejects.toThrow('No se pudo completar');
    const run = [...state.docs.entries()].find(([path]) => path.startsWith('businessAssistantRuns/'))!;
    expect(run[1].status).toBe('failed'); expect(run[1].rawOutput).toContain('fake-id');
    await expect(runAssistant(request, 'admin')).rejects.toMatchObject({ status: 409 }); expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('does not leak provider errors or retry billing automatically', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('PRIVATE ERROR', { status: 401 }));
    await expect(runAssistant(request, 'admin')).rejects.toThrow('clave o permisos');
    await expect(runAssistant(request, 'admin')).rejects.toMatchObject({ status: 409 }); expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('resolves follow-ups with owned server history, fresh facts and two bounded model calls', async () => {
    const first = await runAssistant(request, 'admin');
    vi.mocked(fetch).mockResolvedValueOnce(providerReply({ mode: 'query', from: '2026-09-07', to: '2026-09-13', needsBatches: false, recipeName: '', productName: '', clarification: null }));
    const next = await runAssistant({ ...request, requestId: 'two', mode: 'auto', parentId: first.id, question: '¿Y la semana pasada?' }, 'admin');
    expect(next.context).toEqual({ mode: 'query', from: '2026-09-07', to: '2026-09-13' });
    expect(next.question).toBe('¿Y la semana pasada?');
    const calls = vi.mocked(fetch).mock.calls;
    expect(calls).toHaveLength(3);
    const planning = JSON.parse(calls[1][1]!.body as string), answering = JSON.parse(calls[2][1]!.body as string);
    expect(JSON.parse(planning.input).history[0].question).toBe('Gastos');
    expect(JSON.parse(answering.input).facts.find((f: { id: string }) => f.id === 'period').value).toBe('2026-09-07 a 2026-09-13');
    expect((await assistantThread(next.id, 'admin')).turns.map(t => t.id)).toEqual([first.id, next.id]);
    await runAssistant({ ...request, requestId: 'two', mode: 'auto', parentId: first.id, question: '¿Y la semana pasada?' }, 'admin');
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(state.docs.get(`businessAssistantRuns/${next.id}`)?.planning.usage.output_tokens).toBe(30);
  });
  it('does not send another admin conversation to the model', async () => {
    const first = await runAssistant(request, 'admin');
    await expect(runAssistant({ ...request, requestId: 'two', mode: 'auto', parentId: first.id }, 'other-admin')).rejects.toMatchObject({ status: 404 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('answers clarification turns without consulting the ledger or making a second model call', async () => {
    state.ledger.mockClear();
    vi.mocked(fetch).mockResolvedValueOnce(providerReply({ mode: 'clarify', from: request.from, to: request.to, needsBatches: false, recipeName: '', productName: '', clarification: '¿Qué fecha quieres consultar?' }));
    const answer = await runAssistant({ ...request, mode: 'auto' }, 'admin');
    expect(answer.answer).toBe('¿Qué fecha quieres consultar?'); expect(answer.draft).toBeNull(); expect(answer.facts).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(1); expect(state.ledger).not.toHaveBeenCalled();
  });
  it('checks canonical expense writes instead of trusting conversation text', async () => {
    const categoryId = DEFAULT_ACCOUNTS.find(a => a.type === 'expense')!.id;
    vi.mocked(fetch).mockResolvedValueOnce(providerReply({ answer: 'Borrador', factIds: [], draft: { description: 'Cajas', amountCents: 3500, date: request.to, categoryId } }));
    const answer = await runAssistant({ ...request, mode: 'expense' }, 'admin');
    expect((await savedAssistantResult(answer.id, 'admin')).expenseRecorded).toBe(false);
    state.docs.set(`accountingRequests/ai_${answer.id}`, { result: { id: 'entry' } });
    expect((await savedAssistantResult(answer.id, 'admin')).expenseRecorded).toBe(true);
  });
});

it('today uses operational facts without loading accounting and rejects expense drafts', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(providerReply({ answer: 'Hay 2 pedidos hoy.', factIds: ['today-orders'], draft: null }));
  const result = await runAssistant({ ...request, mode: 'today' }, 'admin');
  expect(result.context).toEqual({ mode: 'today', from: ledgerToday(), to: ledgerToday() });
  expect(state.ledger).not.toHaveBeenCalled();
  const payload = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]!.body));
  expect(JSON.parse(payload.input).facts[0].id).toBe('today-orders');
  expect(payload.store).toBe(false);
});
it('does not read a WhatsApp draft as a business conversation', async () => {
  state.docs.set('businessAssistantRuns/wa', { uid: 'admin', kind: 'whatsapp-order', status: 'complete', result: {} });
  await expect(savedAssistantResult('wa', 'admin')).rejects.toMatchObject({ status: 404 });
});
