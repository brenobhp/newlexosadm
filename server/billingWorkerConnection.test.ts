import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = (name: string) => readFileSync(new URL(`../extensions/totvs/${name}`, import.meta.url), 'utf8');
const SUPPORT = 'https://suporte.totvs.com';
const ADM = 'https://adm.test';
function response(data: any, status = 200, extra: any = {}) {
  const text = typeof data === 'string' ? data : JSON.stringify(data);
  return { ok: status >= 200 && status < 300, status, type: 'basic', url: '',
    headers: new Headers({ 'content-type': typeof data === 'string' ? 'text/html' : 'application/json' }),
    text: async () => text, json: async () => JSON.parse(text),
    arrayBuffer: async () => new TextEncoder().encode(text).buffer, ...extra };
}
const identity = () => response({ content: { id: 42, login: 'fixture-user', isActive: true }, message: { type: 'INFO' } });
const manualState = (extra: any = {}) => ({ type: 'faturamento', status: 'paused', requestId: 'old', jobId: 'job-old',
  runId: 'run-old', appUrl: ADM, clients: ['T1'], originalClients: ['T1'], totalClients: 1,
  dateFrom: '20260901', dateTo: '20260930', useFallback: false, index: 0, successCount: 0, errorCount: 0,
  inFlight: null, pause: { source: 'manual', autoResume: false }, ...extra });
function deferred<T = any>() { let resolve!: (v: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }
async function flush() { for (let i = 0; i < 40; i++) await Promise.resolve(); }
async function until(predicate: () => boolean) { for (let i = 0; i < 100 && !predicate(); i++) await flush(); expect(predicate()).toBe(true); }

function harness(options: { stored?: any; fetch?: any; get?: any; download?: any } = {}) {
  const storage: any = { ba360cfg: { token: 'fixture-token', appUrl: ADM }, ...structuredClone(options.stored || {}) };
  const writes: any[] = [];
  let listener: any, alarm: any;
  const chrome: any = { runtime: { lastError: null, onMessage: { addListener: (fn: any) => { listener = fn; } } },
    alarms: { create: vi.fn(), onAlarm: { addListener: (fn: any) => { alarm = fn; } } },
    cookies: { getAll: vi.fn(async () => [{ name: '_hjSession_analytics' }, { name: 'JSESSIONID' }]) },
    storage: { local: {
      get: (keys: string[], cb: any) => { const value = Object.fromEntries(keys.map(k => [k, structuredClone(storage[k])]));
        if (options.get?.(keys, cb, value)) return; cb(value); },
      set: (value: any, cb: any) => { const copy = structuredClone(value); Object.assign(storage, copy); writes.push(copy); cb?.(); },
      remove: (keys: string[], cb: any) => { for (const k of keys) delete storage[k]; cb?.(); },
    } }, tabs: { onRemoved: { addListener: vi.fn() }, get: vi.fn(), query: vi.fn(), sendMessage: vi.fn() },
    scripting: { executeScript: vi.fn() } };
  const fetch = vi.fn(options.fetch || (async (url: string, opts: any) => {
    const body = opts?.body?.startsWith('{') ? JSON.parse(opts.body) : {};
    if (url.includes('getCurrent')) return identity();
    if (url.includes('create-job')) return response({ success: true, jobId: body.jobId, runId: body.runId });
    if (url.includes('complete-job')) return response({ success: true, status: body.paused ? 'paused' : 'completed', pendingCount: 0 });
    if (url.includes('receive-results')) return response({ success: true, confirmed: true, status: 'success' });
    if (url.includes('/heartbeat')) return response({ success: true, status: 'running' });
    if (url.includes('job-state')) return response({ runId: storage.ba360_job_state.runId, status: 'running', clients: [{ code: 'T1', status: 'pending' }] });
    if (url.includes('createCustomerSession')) return response({ content: 'SUCCESS' });
    if (url.includes('generateBillingReport')) return response('<?xml version="1.0"?><Workbook><Worksheet><Table></Table></Worksheet></Workbook>', 200,
      { headers: new Headers({ 'content-type': 'application/xml' }) });
    return response({ content: { cabecalho: [] } });
  }));
  const context: any = vm.createContext({ chrome, fetch, console: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
    setTimeout, clearTimeout, setInterval, clearInterval, AbortController, Blob, Headers, URL, URLSearchParams,
    TextDecoder, Uint32Array, Date, Math, crypto: { getRandomValues: (v: any) => { v[0] = 123; v[1] = 456; return v; } } });
  context.self = context;
  context.importScripts = (file: string) => vm.runInContext(source(file), context);
  vm.runInContext(source('background.js'), context);
  const download = options.download || vi.fn(async () => ({ success: true, rows: [] }));
  if (options.download !== null) { context.fixtureDownload = download; vm.runInContext('downloadForClient = fixtureDownload', context); }
  const message = (msg: any) => new Promise<any>(resolve => listener(msg, {}, resolve));
  const start = (id = 'request1') => message({ type: 'GENERATE_BATCH_WITH_CONFIG', requestId: id, clients: ['T1'], dateFrom: '20260901', dateTo: '20260930', useFallback: false });
  const resume = (id = 'request2') => message({ type: 'RESUME_FATURAMENTO_WITH_CONFIG', requestId: id, appUrl: ADM,
    plan: { jobId: 'job-old', runId: 'new-run', clients: ['T1'], totalClients: 1, dateFrom: '20260901', dateTo: '20260930', useFallback: false } });
  const evaluate = (code: string) => vm.runInContext(code, context);
  return { storage, writes, fetch, chrome, context, download, message, start, resume, evaluate,
    alarm: () => alarm({ name: 'ba360-keepalive' }) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('Worker billing authenticated connection', () => {
  it.each([
    ['public HTML with analytics/JSESSIONID', response('<!DOCTYPE html><html>Portal público</html>')],
    ['login HTML even labelled JSON', response('<HTML><form id="login"><input type="password"></form></HTML>', 200, { headers: new Headers({ 'content-type': 'application/json' }) })],
    ['login redirect', response({}, 302)],
    ['opaque SSO redirect', response({}, 0, { type: 'opaqueredirect' })],
    ['followed SSO', response({ content: { id: 42, login: 'fixture' } }, 200, { url: 'https://sso.test/login' })],
    ['same-origin login redirect', response({ content: { id: 42, login: 'fixture' } }, 200, { url: `${SUPPORT}/portal/login` })],
    ['empty object', response({})],
    ['anonymous identity', response({ content: { id: 42, login: 'anonymous' } })],
    ['inactive user', response({ content: { id: 42, login: 'fixture', isActive: false } })],
    ['HTTP401', response({}, 401)],
    ['HTTP403', response({}, 403)],
  ])('fails closed: %s', async (_label, reply) => {
    const h = harness({ fetch: vi.fn(async () => reply) });
    const result = await h.message({ type: 'CHECK_TOTVS_SESSION' });
    expect(result).toMatchObject({ loggedIn: false, validated: false });
    expect(result.checkedAt).toBeTypeOf('number');
    expect(h.chrome.cookies.getAll).not.toHaveBeenCalled();
    const attempt = await h.start();
    expect(attempt).toMatchObject({ success: false, paused: true });
    expect(h.fetch.mock.calls.every(([url]: any) => url.includes('getCurrent'))).toBe(true);
    expect(h.download).not.toHaveBeenCalled();
  });

  it('positive current-user evidence needs neither cookies nor Empodera', async () => {
    const h = harness();
    expect(await h.message({ type: 'CHECK_TOTVS_SESSION' })).toMatchObject({ loggedIn: true, validated: true, reason: 'authenticated_user' });
    const [url, opts]: any = h.fetch.mock.calls[0];
    expect(url).toBe(`${SUPPORT}/api/public/2.0/users/getCurrent`);
    expect(opts).toMatchObject({ credentials: 'include', redirect: 'manual', cache: 'no-store' });
    expect(h.chrome.tabs.get).not.toHaveBeenCalled();
    expect(h.chrome.cookies.getAll).not.toHaveBeenCalled();
  });

  it.each([3, '3'])('accepts documented REST getCurrent content without optional flags (id %s)', async id => {
    const h = harness({ fetch: vi.fn(async () => response({ content: { id, login: 'login.login' }, message: { type: 'INFO' } })) });
    expect(await h.message({ type: 'CHECK_TOTVS_SESSION' })).toMatchObject({ loggedIn: true, validated: true });
  });

  it.each(['headers', 'body'])('validation bounds %s to 8 seconds, even transport ignoring signal', async stage => {
    const pending = deferred();
    const h = harness({ fetch: vi.fn(async () => stage === 'headers' ? pending.promise : response({}, 200, { arrayBuffer: () => pending.promise })) });
    const check = h.message({ type: 'CHECK_TOTVS_SESSION' });
    await vi.advanceTimersByTimeAsync(8000);
    expect(await check).toMatchObject({ loggedIn: false, validated: false, reason: 'validation_timeout' });
    pending.resolve(stage === 'headers' ? identity() : new TextEncoder().encode(JSON.stringify({ content: { id: 42, login: 'fixture' } })).buffer);
    await flush();
  });

  it('installed/configured is not logged in and no job is created without session', async () => {
    const h = harness({ fetch: vi.fn(async () => response('<html>Suporte</html>')) });
    expect(await h.message({ type: 'GET_STORED_CONFIG' })).toMatchObject({ token: 'fixture-token', appUrl: ADM });
    expect(await h.start()).toMatchObject({ success: false, paused: true });
    expect(h.storage.ba360_job_state).toBeUndefined();
  });
});

describe('Worker billing cancellation and durable restart', () => {
  it('legacy stop before jobId does not poison subsequent new attempt', async () => {
    const gate = deferred(); let held = false;
    const h = harness({ get: (keys: string[], cb: any, value: any) => {
      if (keys.includes('ba360cfg') && !held) { held = true; gate.promise.then(() => cb(value)); return true; } return false;
    } });
    const old = h.start(undefined as any); await until(() => held);
    expect(await h.message({ type: 'ABORT_GENERATION' })).toMatchObject({ success: true, status: 'paused', jobId: null }); gate.resolve(null);
    expect(await old).toMatchObject({ aborted: true });
    const next = h.start('new'); await until(() => h.download.mock.calls.length === 1);
    await vi.advanceTimersByTimeAsync(800);
    expect(await next).toMatchObject({ success: true });
  });

  it('manual stop on paused job preserves inFlight and suppresses stale running storage', async () => {
    const s = manualState({ pause: { source: 'network', autoResume: true, nextRetryAt: 0 },
      inFlight: { clientCode: 'T1', records: [{ product: 'fixture' }], error: null } });
    const h = harness({ stored: { ba360_job_state: s } }); await flush();
    expect(await h.message({ type: 'ABORT_GENERATION', jobId: s.jobId, requestId: 'old' })).toMatchObject({ success: true, status: 'paused', serverPaused: true });
    h.context.staleState = { ...s, status: 'running', pause: null };
    await h.evaluate('saveJobState(staleState)');
    expect(h.storage.ba360_job_state).toMatchObject({ status: 'paused', pause: { source: 'manual', autoResume: false },
      inFlight: { clientCode: 'T1', records: [{ product: 'fixture' }] } });
    h.fetch.mockClear(); await h.alarm(); await flush(); expect(h.fetch).not.toHaveBeenCalled();
  });

  it('pending create after ABORT times out at 25s, no retries and no downloads', async () => {
    const h = harness();
    h.fetch.mockImplementation(async (url: string, opts: any) => {
      if (url.includes('getCurrent')) return identity();
      if (url.includes('create-job')) return new Promise((_resolve, reject) => opts.signal.addEventListener('abort', () => {
        const error = new Error('timeout'); error.name = 'AbortError'; reject(error);
      }));
      return response({ success: true, status: 'paused' });
    });
    const started = h.start(); await until(() => h.fetch.mock.calls.some(([url]: any) => url.includes('create-job')));
    const stopping = h.message({ type: 'ABORT_GENERATION', requestId: 'request1' });
    await vi.advanceTimersByTimeAsync(25000);
    expect(await stopping).toMatchObject({ success: true, status: 'paused' });
    expect(await started).toMatchObject({ aborted: true });
    expect(h.storage.ba360_job_state).toMatchObject({ creationPending: true, pause: { source: 'manual', autoResume: false } });
    expect(h.fetch.mock.calls.filter(([url]: any) => url.includes('create-job'))).toHaveLength(1);
    expect(h.download).not.toHaveBeenCalled();
  });

  it('stop during config preparation before jobId rejects old continuation and permits a new job', async () => {
    const gate = deferred(); let paused = false;
    const h = harness({ get: (keys: string[], cb: any, value: any) => {
      if (keys.includes('ba360cfg') && !paused) { paused = true; gate.promise.then(() => cb(value)); return true; } return false;
    } });
    const started = h.start();
    await until(() => paused);
    expect(await h.message({ type: 'ABORT_GENERATION', requestId: 'request1' })).toMatchObject({ success: true, status: 'paused', jobId: null });
    expect(h.storage.ba360_billing_stop).toMatchObject({ source: 'manual', autoResume: false, requestId: 'request1' });
    gate.resolve(null);
    expect(await started).toMatchObject({ aborted: true, jobId: null });
    expect(h.fetch).not.toHaveBeenCalled();
    const next = h.start('fresh'); await until(() => h.download.mock.calls.length === 1);
    await vi.advanceTimersByTimeAsync(800);
    expect(await next).toMatchObject({ success: true, requestId: 'fresh' });
  });

  it('stop during validation cancels immediately and late positive response cannot create', async () => {
    const gate = deferred();
    const h = harness({ fetch: vi.fn(() => gate.promise) });
    const started = h.start(); await until(() => h.fetch.mock.calls.length === 1);
    await h.message({ type: 'ABORT_GENERATION', requestId: 'request1' });
    expect(await started).toMatchObject({ aborted: true });
    gate.resolve(identity()); await flush();
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(h.storage.ba360_job_state).toBeUndefined();
  });

  it('stop pending create keeps ACK, pauses/completes manual and never downloads', async () => {
    const gate = deferred(); let createdBody: any;
    const h = harness();
    h.fetch.mockImplementation(async (url: string, opts: any) => {
      if (url.includes('getCurrent')) return identity();
      if (url.includes('create-job')) { createdBody = JSON.parse(opts.body); return gate.promise; }
      return response({ success: true, status: 'paused' });
    });
    const started = h.start(); await until(() => !!createdBody);
    expect(await h.message({ type: 'GET_CURRENT_JOB_ID', jobType: 'faturamento', requestId: 'request1' })).toMatchObject({ jobId: createdBody.jobId });
    const rejected = await h.start('duplicate'); expect(rejected.success).toBe(false);
    let stopAcknowledged = false;
    const stopping = h.message({ type: 'ABORT_GENERATION', jobId: createdBody.jobId, requestId: 'request1' }).then(result => { stopAcknowledged = true; return result; });
    await flush(); expect(stopAcknowledged).toBe(false);
    gate.resolve(response({ success: true, jobId: createdBody.jobId, runId: createdBody.runId }));
    expect(await stopping).toMatchObject({ success: true, status: 'paused', serverPaused: true });
    expect(await started).toMatchObject({ aborted: true });
    expect(h.storage.ba360_job_state).toMatchObject({ creationPending: false, status: 'paused', pause: { source: 'manual', autoResume: false } });
    expect(h.fetch.mock.calls.some(([url]: any) => url.includes('complete-job'))).toBe(true);
    expect(h.download).not.toHaveBeenCalled();
    const restarted = harness({ stored: h.storage }); await flush(); await restarted.alarm(); await flush();
    expect(restarted.fetch).not.toHaveBeenCalled();
  });

  it('stop after create cancels live download and preserves manual pause', async () => {
    let signal: AbortSignal | undefined;
    const download = vi.fn((_c, _from, _to, _retries, s: AbortSignal) => { signal = s; return new Promise((_resolve, reject) => s.addEventListener('abort', () => reject(new Error('cancelled')))); });
    const h = harness({ download });
    const started = h.start(); await until(() => !!signal);
    await h.message({ type: 'ABORT_GENERATION', requestId: 'request1', jobId: h.storage.ba360_job_state.jobId });
    expect(signal!.aborted).toBe(true);
    expect(await started).toMatchObject({ paused: true, authSource: 'manual' });
    expect(h.storage.ba360_job_state.pause).toMatchObject({ source: 'manual', autoResume: false });
    expect(h.fetch.mock.calls.some(([url]: any) => url.includes('receive-results'))).toBe(false);
  });

  it('stale ABORT requestId never cancels a newer attempt', async () => {
    const gate = deferred(); const h = harness({ download: vi.fn(() => gate.promise) });
    const started = h.start('new'); await until(() => h.download.mock.calls.length === 1);
    expect(await h.message({ type: 'ABORT_GENERATION', requestId: 'old' })).toMatchObject({ ignored: true });
    expect(h.evaluate('billingAttempt.cancelled')).toBe(false);
    gate.resolve({ success: true, rows: [] }); await flush(); await vi.advanceTimersByTimeAsync(800);
    expect(await started).toMatchObject({ success: true });
  });

  it('real download aborts during network/backoff without second request', async () => {
    const h = harness({ download: null });
    h.context.controller = new AbortController();
    h.fetch.mockResolvedValue(response({}, 503));
    const download = h.evaluate("downloadForClient('T1','20260901','20260930',99,controller.signal)");
    await until(() => h.fetch.mock.calls.length === 1); await flush();
    h.context.controller.abort();
    await expect(download).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(120000);
    expect(h.fetch).toHaveBeenCalledTimes(1);
  });

  it('real download cancels stalled headers even fetch ignores signal', async () => {
    const h = harness({ download: null, fetch: vi.fn(() => new Promise(() => {})) });
    h.context.controller = new AbortController();
    const promise = h.evaluate("downloadForClient('T1','20260901','20260930',3,controller.signal)");
    await until(() => h.fetch.mock.calls.length === 1); h.context.controller.abort();
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(h.fetch).toHaveBeenCalledTimes(1);
  });

  it.each([response({}, 401), response('<HTML>Login</HTML>'), response({}, 302)])('session loss pauses globally: no per-client errors', async reply => {
    const h = harness({ download: null });
    h.fetch.mockImplementation(async (url: string, opts: any) => {
      if (url.includes('getCurrent')) return identity();
      if (url.includes('create-job')) { const b = JSON.parse(opts.body); return response({ success: true, jobId: b.jobId, runId: b.runId }); }
      if (url.includes('complete-job')) return response({ success: true, status: 'paused' });
      if (url.includes('/heartbeat')) return response({ success: true, status: 'running' });
      return reply;
    });
    expect(await h.message({ type: 'GENERATE_BATCH_WITH_CONFIG', requestId: 'many', clients: Array.from({ length: 3000 }, (_, i) => `T${i}`), dateFrom: '20260901', dateTo: '20260930' })).toMatchObject({ paused: true, authSource: 'totvs_session' });
    expect(h.storage.ba360_job_state).toMatchObject({ index: 0, inFlight: null, errorCount: 0, pause: { autoResume: false } });
    expect(h.fetch.mock.calls.filter(([url]: any) => url.includes('createCustomerSession'))).toHaveLength(1);
    await h.alarm(); await flush();
    expect(h.fetch.mock.calls.some(([url]: any) => url.includes('receive-results'))).toBe(false);
  });

  it('sessionFailed after bounded retries pauses all clients, never fallback/error ledger', async () => {
    const h = harness({ download: null }); const original = h.fetch.getMockImplementation()!;
    h.fetch.mockImplementation(async (url: string, opts: any) => url.includes('createCustomerSession') ? response({}, 503) : original(url, opts));
    const started = h.start(); await until(() => h.fetch.mock.calls.some(([u]: any) => u.includes('createCustomerSession')));
    await vi.advanceTimersByTimeAsync(20000);
    expect(await started).toMatchObject({ paused: true, authSource: 'totvs_connection' });
    expect(h.fetch.mock.calls.filter(([url]: any) => url.includes('createCustomerSession'))).toHaveLength(3);
    expect(h.fetch.mock.calls.some(([url]: any) => /receive-results|nextPayment|\/header/.test(url))).toBe(false);
  });

  it('known client error with valid session is ACKed once and following client still imports', async () => {
    const h = harness({ download: null }); const original = h.fetch.getMockImplementation()!;
    h.fetch.mockImplementation(async (url: string, opts: any) => {
      if (url.includes('createCustomerSession') && opts.body.includes('INVALID')) {
        return response({ content: 'ERROR', message: { type: 'ERROR', message: 'Cliente não localizado' } });
      }
      if (url.includes('receive-results')) return response({ success: true, confirmed: true, status: JSON.parse(opts.body).error ? 'error' : 'success' });
      return original(url, opts);
    });
    const started = h.message({ type: 'GENERATE_BATCH_WITH_CONFIG', requestId: 'business', clients: ['INVALID', 'VALID'],
      dateFrom: '20260901', dateTo: '20260930', useFallback: true });
    await until(() => h.fetch.mock.calls.some(([url]: any) => url.includes('receive-results')));
    await vi.advanceTimersByTimeAsync(5000);
    expect(await started).toMatchObject({ success: true });
    const sent = h.fetch.mock.calls.filter(([url]: any) => url.includes('receive-results')).map(([, options]: any) => JSON.parse(options.body));
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({ clientCode: 'INVALID', records: [], error: 'Cliente não localizado' });
    expect(sent[1]).toMatchObject({ clientCode: 'VALID', error: null });
    expect(h.fetch.mock.calls.filter(([url]: any) => url.includes('getCurrent'))).toHaveLength(2);
    expect(h.fetch.mock.calls.some(([url]: any) => /nextPayment|\/header/.test(url))).toBe(false);
  });

  it('known client message is not ACKed when revalidation detects logout', async () => {
    const h = harness({ download: null }); const original = h.fetch.getMockImplementation()!; let probes = 0;
    h.fetch.mockImplementation(async (url: string, opts: any) => {
      if (url.includes('getCurrent')) return ++probes === 1 ? identity() : response({}, 401);
      if (url.includes('createCustomerSession')) return response({ content: 'ERROR', message: { type: 'ERROR', message: 'Cliente não localizado' } });
      return original(url, opts);
    });
    expect(await h.start()).toMatchObject({ paused: true, authSource: 'totvs_session' });
    expect(h.fetch.mock.calls.some(([url]: any) => url.includes('receive-results'))).toBe(false);
    expect(h.storage.ba360_job_state).toMatchObject({ index: 0, errorCount: 0 });
  });

  it('fallback lost session aborts at header without iterating thousands of invoices', async () => {
    const h = harness({ download: null }); h.fetch.mockResolvedValue(response('<html><form id="login"></form></html>'));
    const pending = h.evaluate("fallbackNFConsulta('T1','20260901','20260930','https://adm.test')");
    await vi.advanceTimersByTimeAsync(300);
    expect(await pending).toMatchObject({ expired: true, sessionFailed: true });
    expect(h.fetch).toHaveBeenCalledTimes(1);
  });

  it('fallback preparation is cancelable', async () => {
    const h = harness({ download: null }); h.context.controller = new AbortController();
    const pending = h.evaluate("fallbackNFConsulta('T1','20260901','20260930','https://adm.test',controller.signal)");
    h.context.controller.abort(); await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it('manual paused job never resumes on alarm/startup; explicit new plan can resume selectively', async () => {
    const s = manualState({ inFlight: { clientCode: 'T1', records: [{ product: 'fixture' }], error: null } });
    const h = harness({ stored: { ba360_job_state: s, ba360_billing_stop: { jobId: s.jobId, runId: s.runId, requestId: 'old' } } });
    await flush(); await h.alarm(); await flush(); expect(h.fetch).not.toHaveBeenCalled();
    const resumed = h.resume(); await until(() => h.fetch.mock.calls.some(([url]: any) => url.includes('receive-results')));
    await vi.advanceTimersByTimeAsync(800);
    expect(await resumed).toMatchObject({ success: true, requestId: 'request2' });
    expect(h.download).not.toHaveBeenCalled();
    expect(h.fetch.mock.calls.filter(([url]: any) => url.includes('receive-results'))).toHaveLength(1);
  });

  it('startup running job rechecks session and pauses once without downloading', async () => {
    const h = harness({ stored: { ba360_job_state: manualState({ status: 'running', pause: null }) }, fetch: vi.fn(async () => response('<html>public</html>')) });
    await until(() => h.storage.ba360_job_state.pause?.source === 'totvs_session'); await flush();
    const count = h.fetch.mock.calls.length; await h.alarm(); await flush();
    expect(h.fetch.mock.calls.length).toBe(count); expect(h.download).not.toHaveBeenCalled();
  });

  it('network auto-resume ends after three cycles with persistent manual-retry instruction', async () => {
    const h = harness({ stored: { ba360_job_state: manualState({ pause: { source: 'network', autoResume: true, nextRetryAt: 0 } }) } });
    h.fetch.mockImplementation(async (url: string) => url.includes('getCurrent') ? identity() : response({}, 503));
    for (let cycle = 0; cycle < 3; cycle++) {
      await h.alarm(); await flush(); await vi.advanceTimersByTimeAsync(4000); await flush();
      if (cycle < 2) await vi.advanceTimersByTimeAsync(30000);
    }
    expect(h.storage.ba360_job_state).toMatchObject({ networkResumeAttempts: 3, status: 'paused', pause: { source: 'network', autoResume: false, nextRetryAt: null } });
    const count = h.fetch.mock.calls.length; await vi.advanceTimersByTimeAsync(60000); await h.alarm(); await flush();
    expect(h.fetch.mock.calls.length).toBe(count);
  });

  it('GET_CURRENT_JOB_ID excludes historical/paused/non-billing and mismatched request IDs', async () => {
    const h = harness({ stored: { ba360_job_state: manualState() } });
    expect(await h.message({ type: 'GET_CURRENT_JOB_ID' })).toMatchObject({ jobId: null });
    h.storage.ba360_job_state = { type: 'contratos', jobId: 'contract-history', status: 'completed' };
    expect(await h.message({ type: 'GET_CURRENT_JOB_ID', jobType: 'faturamento', requestId: 'request1' })).toMatchObject({ jobId: null });
    h.storage.ba360_job_state = null;
    const gate = deferred(); h.context.fixtureDownload = vi.fn(() => gate.promise); h.evaluate('downloadForClient = fixtureDownload');
    const running = h.start(); await until(() => h.storage.ba360_job_state?.status === 'running');
    expect(await h.message({ type: 'GET_CURRENT_JOB_ID', jobType: 'faturamento', requestId: 'old' })).toMatchObject({ jobId: null });
    const stopping = h.message({ type: 'ABORT_GENERATION', requestId: 'request1' }); gate.resolve({ success: false });
    expect(await stopping).toMatchObject({ status: 'paused' });
    await running;
    expect(await h.message({ type: 'GET_CURRENT_JOB_ID', requestId: 'request1' })).toMatchObject({ jobId: null });
  });
});

describe('Worker v5.9.14 download diagnostics and invariants', () => {
  it('matrix path is unique even for same client, attempt and timestamp; code cannot inject a path', () => {
    vi.setSystemTime(new Date('2026-12-07T14:00:00Z'));
    const h = harness();
    const paths = Array.from({ length: 5 }, () => h.evaluate("billingDownloadPath('T1', 1)"));
    expect(new Set(paths).size).toBe(5);
    expect(paths.every(path => /^\/customer-portal-wdgt-self-service-business\/api\/rest\/cst\/generateBillingReportPlatDig;r=T1-1-[a-z0-9]+$/.test(path))).toBe(true);
    h.context.unsafeCode = '../T1;evil=?token=SECRET';
    const safe = h.evaluate('billingDownloadPath(unsafeCode, 2)');
    expect(safe).not.toContain('..');
    expect(safe).not.toContain('?');
    expect(safe.match(/;r=/g)).toHaveLength(1);
  });

  it('download GET uses matrix path while period, headers and byte-first parsing remain unchanged', async () => {
    const h = harness({ download: null });
    const pending = h.evaluate("downloadForClient('T1','20261101','20261130',3)");
    await vi.advanceTimersByTimeAsync(500);
    expect(await pending).toMatchObject({ success: true, rows: [] });
    const [rawUrl, options]: any = h.fetch.mock.calls.find(([url]: any) => url.includes('generateBillingReport'))!;
    const url = new URL(rawUrl);
    expect(url.pathname).toMatch(/generateBillingReportPlatDig;r=T1-1-[a-z0-9]+$/);
    expect(url.searchParams.get('ini')).toBe('20261101');
    expect(url.searchParams.get('end')).toBe('20261130');
    expect([...url.searchParams.keys()]).toEqual(['ini', 'end']);
    expect(options).toMatchObject({ method: 'GET', credentials: 'include', redirect: 'manual',
      headers: { Accept: '*/*', 'X-Requested-With': 'XMLHttpRequest' } });
  });

  it('defers rejected download immediately, preserving original name/message and timing', async () => {
    const h = harness({ download: null, fetch: vi.fn(async (url: string) => {
      if (url.includes('createCustomerSession')) return response({ content: 'SUCCESS' });
      return new Promise((_resolve, reject) => setTimeout(() => reject(new TypeError('Failed to fetch')), 17));
    }) });
    const pending = h.evaluate("downloadForClient('T1','20261101','20261130',3)");
    await vi.advanceTimersByTimeAsync(517);
    expect(await pending).toMatchObject({ success: false, errorKind: 'network', retryable: true,
      diagnostics: [{ name: 'TypeError', message: 'Failed to fetch', stage: 'download', attempt: 1, elapsedMs: 17, transportStage: 'headers' }] });
    await vi.advanceTimersByTimeAsync(20000);
    expect(h.fetch).toHaveBeenCalledTimes(2);
  });

  it('identifies rejected body separately from headers, including HTTP status', async () => {
    const h = harness({ download: null, fetch: vi.fn(async (url: string) => url.includes('createCustomerSession')
      ? response({ content: 'SUCCESS' })
      : response('', 200, { arrayBuffer: async () => { throw new TypeError('Body stream truncated'); } })) });
    const pending = h.evaluate("downloadForClient('T1','20261101','20261130',3)");
    await vi.advanceTimersByTimeAsync(500);
    expect(await pending).toMatchObject({ success: false, errorKind: 'network', diagnostics: [
      { name: 'TypeError', message: 'Body stream truncated', stage: 'download', attempt: 1, transportStage: 'body', status: 200 },
    ] });
    expect(h.fetch).toHaveBeenCalledTimes(2);
  });

  it.each(['headers', 'body'])('bounds stalled download %s to 60s without classifying logout', async stage => {
    const h = harness({ download: null, fetch: vi.fn(async (url: string) => {
      if (url.includes('createCustomerSession')) return response({ content: 'SUCCESS' });
      return stage === 'headers' ? new Promise(() => {}) : response('', 200, { arrayBuffer: () => new Promise(() => {}) });
    }) });
    const pending = h.evaluate("downloadForClient('T1','20261101','20261130',3)");
    await vi.advanceTimersByTimeAsync(60500);
    const result = await pending;
    expect(result).toMatchObject({ success: false, errorKind: 'timeout', retryable: true,
      diagnostics: [{ name: 'TimeoutError', stage: 'download', transportStage: stage, attempt: 1, elapsedMs: 60000 }] });
    expect(result.expired).toBeUndefined();
    expect(result.sessionFailed).toBeUndefined();
    expect(h.fetch).toHaveBeenCalledTimes(2);
  });

  it('returns permanent no-report HTTP500/400 on first call without network defer or retry', async () => {
    const h = harness({ download: null, fetch: vi.fn(async (url: string) => url.includes('createCustomerSession')
      ? response({ content: 'SUCCESS' })
      : response('Erro ao processar o download: HTTP Status Code (400)', 500, { headers: new Headers({ 'content-type': 'text/plain' }) })) });
    const pending = h.evaluate("downloadForClient('T1','20261101','20261130',3)");
    await vi.advanceTimersByTimeAsync(500);
    const result = await pending;
    expect(result).toMatchObject({ success: false, retryable: false, errorKind: 'permanent',
      error: 'TOTVS não gerou ficha para o período (sem faturamento no período ou período recusado pelo portal).' });
    expect(result.expired).toBeUndefined();
    expect(result.sessionFailed).toBeUndefined();
    await vi.advanceTimersByTimeAsync(20000);
    expect(h.fetch).toHaveBeenCalledTimes(2);
  });

  it('keeps HTTP500 Cliente não localizado individual after positive getCurrent', async () => {
    const h = harness({ download: null, fetch: vi.fn(async (url: string) => url.includes('getCurrent') ? identity()
      : response({ content: 'ERROR', message: { type: 'ERROR', message: 'Cliente não localizado' } }, 500)) });
    const result = await h.evaluate("downloadForClient('MISSING','20261101','20261130',3)");
    expect(result).toEqual({ success: false, clientFailed: true, error: 'Cliente não localizado' });
    expect(h.fetch).toHaveBeenCalledTimes(2);
    expect(h.fetch.mock.calls.some(([url]: any) => url.includes('generateBillingReport'))).toBe(false);
  });

  it('scrubs URL/Bearer/JSON token/cookie and bounds diagnostic text', () => {
    const h = harness();
    h.context.fixtureError = new TypeError('Failed to fetch https://example.test/private Bearer BEARER_SECRET\n{"token":"JSON_SECRET"}\nCookie: sid=COOKIE_SECRET; other=OTHER_SECRET\n' + 'x'.repeat(800));
    const diag = h.evaluate("billingTransportDiagnostic(fixtureError, 'download', 1, Date.now())");
    expect(diag.name).toBe('TypeError');
    expect(diag.message.length).toBeLessThanOrEqual(400);
    expect(diag.message).not.toMatch(/URL_SECRET|BEARER_SECRET|JSON_SECRET|COOKIE_SECRET|OTHER_SECRET|example\.test/);
    expect(diag.message).toContain('Failed to fetch');
  });

  it('exposes only whitelisted activity without internal credentials', async () => {
    const h = harness({ stored: { ba360_job_state: manualState({ activity: {
      currentClient: 'T1', phase: 'retry_errors', queueIndex: 3, queueTotal: 10,
      reprocessedFailures: 4, totalFailures: 6, cycle: 2, updatedAt: Date.now(), token: 'PRIVATE', diagnostics: ['PRIVATE'],
    } }) } });
    const status = await h.message({ type: 'GET_STATUS' });
    expect(status.activity).toEqual({ currentClient: 'T1', phase: 'retry_errors', queueIndex: 3, queueTotal: 10,
      reprocessedFailures: 4, totalFailures: 6, cycle: 2, updatedAt: Date.now() });
    expect(JSON.stringify(status)).not.toContain('PRIVATE');
  });

  it('manual pause emits stable pauseId and readable message', async () => {
    const h = harness({ stored: { ba360_job_state: manualState() } });
    await h.message({ type: 'ABORT_GENERATION', jobId: 'job-old', requestId: 'old' });
    const first = h.fetch.mock.calls.filter(([url]: any) => url.includes('complete-job')).map(([, opts]: any) => JSON.parse(opts.body));
    expect(first[0]).toMatchObject({ reason: 'manual', message: 'Importação interrompida pelo usuário.', autoResume: false });
    expect(first[0].pauseId).toBeTypeOf('string');
    await h.message({ type: 'ABORT_GENERATION', jobId: 'job-old', requestId: 'old' });
    const second = h.fetch.mock.calls.filter(([url]: any) => url.includes('complete-job')).map(([, opts]: any) => JSON.parse(opts.body));
    expect(second[1].pauseId).toBe(first[0].pauseId);
  });

  it('resumes TOTVS download cooldown after worker restart, using same runId and preserved retry counts', async () => {
    const clients = ['T1', 'T2', 'T3', 'T4', 'T5'];
    const failed = harness({ download: vi.fn(async () => ({ success: false, retryable: true, errorKind: 'network', error: 'Falha de rede no download TOTVS.' })) });
    const firstRun = failed.message({ type: 'GENERATE_BATCH_WITH_CONFIG', requestId: 'cooldown', clients,
      dateFrom: '20261101', dateTo: '20261130', useFallback: false });
    await vi.advanceTimersByTimeAsync(2000);
    expect(await firstRun).toMatchObject({ paused: true, authSource: 'totvs_download_network' });
    expect(failed.download).toHaveBeenCalledTimes(5);
    expect(failed.fetch.mock.calls.some(([url]: any) => url.includes('receive-results'))).toBe(false);
    const snapshot = structuredClone(failed.storage);
    const saved = snapshot.ba360_job_state;
    expect(saved.pause).toMatchObject({ source: 'totvs_download_network', autoResume: true });
    expect(saved.downloadRetryCounts).toEqual(Object.fromEntries(clients.map(code => [code, 1])));
    const resumed = harness({ stored: snapshot });
    const original = resumed.fetch.getMockImplementation()!;
    resumed.fetch.mockImplementation(async (url: string, opts: any) => url.includes('job-state')
      ? response({ runId: saved.runId, status: 'running', clients: clients.map(code => ({ code, status: 'pending' })),
        successCount: 0, errorCount: 0, pendingCount: 5, totalClients: 5, totalRecords: 0 })
      : original(url, opts));
    await resumed.alarm(); await flush();
    expect(resumed.download).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(30000);
    await resumed.alarm(); await flush();
    await vi.advanceTimersByTimeAsync(8000);
    expect(resumed.download).toHaveBeenCalledTimes(5);
    const heartbeats = resumed.fetch.mock.calls.filter(([url]: any) => url.includes('/heartbeat')).map(([, opts]: any) => JSON.parse(opts.body));
    expect(heartbeats.some((body: any) => body.autoResume === true && body.runId === saved.runId)).toBe(true);
    const completed = resumed.writes.map(write => write.ba360_job_state).filter(state => state?.activity?.phase === 'completed').at(-1);
    expect(completed?.runId).toBe(saved.runId);
    expect(completed?.downloadRetryCounts).toEqual(Object.fromEntries(clients.map(code => [code, 2])));
    expect(completed).toMatchObject({ activity: { phase: 'completed' }, successCount: 5, errorCount: 0 });
    expect(resumed.storage.ba360_job_state).toBeUndefined();
  });

  it('explicit new plan preserves same-job pause outbox and original run identity', async () => {
    const pause = { id: 'offline-pause', runId: 'run-old', source: 'network', message: 'ADM offline', at: Date.now() - 1000, autoResume: true };
    const h = harness({ stored: { ba360_job_state: manualState({ pendingPauseHistory: [pause], pauseHistory: [pause] }) } });
    const resumed = h.resume();
    await vi.advanceTimersByTimeAsync(1000);
    expect(await resumed).toMatchObject({ success: true });
    const heartbeats = h.fetch.mock.calls.filter(([url]: any) => url.includes('/heartbeat')).map(([, opts]: any) => JSON.parse(opts.body));
    expect(heartbeats.some((body: any) => body.runId === 'new-run' && body.pauseHistory?.some((event: any) => event.id === pause.id && event.runId === 'run-old'))).toBe(true);
  });

  it('explicit new plan drains same-job diagnostic outbox through the current run fence', async () => {
    const diagnostic = { jobId: 'job-old', runId: 'run-old', clientCode: 'T1', diagnosticId: 'offline-diagnostic', errorKind: 'network',
      diagnostics: [{ name: 'TypeError', message: 'Failed to fetch', stage: 'download', attempt: 1, elapsedMs: 180, at: Date.now() - 1000 }] };
    const h = harness({ stored: { ba360_job_state: manualState({ pendingDiagnostics: [diagnostic] }) } });
    const normal = h.fetch.getMockImplementation()!;
    h.fetch.mockImplementation(async (url: string, options: any) => {
      const body = options?.body?.startsWith('{') ? JSON.parse(options.body) : {};
      if (url.includes('/heartbeat') && body.runId !== 'new-run') return response({ error: 'runId obsoleto' }, 409);
      return normal(url, options);
    });
    const resumed = h.resume(); await vi.advanceTimersByTimeAsync(1000);
    expect(await resumed).toMatchObject({ success: true });
    const heartbeats = h.fetch.mock.calls.filter(([url]: any) => url.includes('/heartbeat')).map(([, opts]: any) => JSON.parse(opts.body));
    expect(heartbeats.find((body: any) => body.diagnosticId === diagnostic.diagnosticId)).toMatchObject({
      jobId: 'job-old', runId: 'new-run', clientCode: 'T1', diagnosticId: diagnostic.diagnosticId });
    expect(h.storage.ba360_job_state).toBeUndefined();
  });

  it('explicit plan never transfers an offline pause from a different job', async () => {
    const pause = { id: 'foreign-pause', runId: 'foreign-run', source: 'network', message: 'Outro job', at: Date.now() - 1000, autoResume: true };
    const h = harness({ stored: { ba360_job_state: manualState({ jobId: 'foreign-job', pendingPauseHistory: [pause], pauseHistory: [pause] }) } });
    const resumed = h.resume();
    await vi.advanceTimersByTimeAsync(1000);
    expect(await resumed).toMatchObject({ success: true });
    const bodies = h.fetch.mock.calls.filter(([, opts]: any) => opts?.body?.startsWith('{')).map(([, opts]: any) => JSON.parse(opts.body));
    expect(JSON.stringify(bodies)).not.toContain(pause.id);
  });
});
