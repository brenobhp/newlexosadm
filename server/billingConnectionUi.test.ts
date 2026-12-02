import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as connectionHelpers from "../client/src/lib/billingConnection";
import { sanitizeClientCodes } from "../shared/clientCode";
import type { BillingResumePlan } from "../shared/billingImport";

const pageSource = readFileSync(new URL("../client/src/pages/Totvs.tsx", import.meta.url), "utf8");
const recoverySource = readFileSync(new URL("../client/src/components/BillingImportRecovery.tsx", import.meta.url), "utf8");
const ast = ts.createSourceFile("Totvs.tsx", pageSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const functions = ast.statements.filter(ts.isFunctionDeclaration);
const componentSource = functions.filter(node => node.name?.text === "ImportacaoTab" ||
  !["TotvsPage", "FaturamentoContent", "FaturamentoTab"].includes(node.name?.text || "")).map(node => node.getText(ast)).join("\n");
const executable = ts.transpileModule(componentSource, { compilerOptions: {
  target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React,
} }).outputText + "\nglobalThis.renderBilling = ImportacaoTab;";

type Element = { type: any; props: any; children: any[] };
function flatten(tree: any): Element[] {
  if (!tree || typeof tree !== "object") return [];
  if (Array.isArray(tree)) return tree.flatMap(flatten);
  return [tree, ...(tree.children || []).flatMap(flatten)];
}
function text(tree: any): string {
  if (tree == null || typeof tree === "boolean") return "";
  if (typeof tree !== "object") return String(tree);
  return (Array.isArray(tree) ? tree : tree.children || []).map(text).join("");
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

/** Runs the real component's handlers/effects without network, DB or a browser login. */
function uiHarness(stored: Record<string, string> = {}) {
  let index = 0;
  let dirty = false;
  const slots: any[] = [];
  let scheduled: (() => void)[] = [];
  const listeners = new Set<(event: any) => void>();
  const storage = new Map(Object.entries(stored));
  let requestCounter = 0;
  const toast = { error: vi.fn(), warning: vi.fn(), info: vi.fn(), success: vi.fn() };
  const postMessage = vi.fn();
  const window: any = {
    postMessage, addEventListener: (_type: string, handler: any) => listeners.add(handler),
    removeEventListener: (_type: string, handler: any) => listeners.delete(handler),
    location: { origin: "https://app.example.test", href: "https://app.example.test/totvs" },
    open: vi.fn(), confirm: vi.fn(() => false),
  };
  const localStorage = { getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) };
  const useState = (initial: any) => {
    const key = index++;
    if (!(key in slots)) slots[key] = typeof initial === "function" ? initial() : initial;
    return [slots[key], (value: any) => {
      const next = typeof value === "function" ? value(slots[key]) : value;
      if (!Object.is(next, slots[key])) dirty = true;
      slots[key] = next;
    }];
  };
  const useRef = (initial: any) => {
    const key = index++;
    if (!(key in slots)) slots[key] = { current: initial };
    return slots[key];
  };
  const dependenciesChanged = (before: any[] | undefined, after: any[] | undefined) =>
    !before || !after || before.length !== after.length || before.some((value, key) => !Object.is(value, after[key]));
  const useMemo = (factory: () => any, deps: any[]) => {
    const key = index++;
    if (!slots[key] || dependenciesChanged(slots[key].deps, deps)) slots[key] = { deps, value: factory() };
    return slots[key].value;
  };
  const useEffect = (effect: () => any, deps: any[]) => {
    const key = index++;
    if (!slots[key] || dependenciesChanged(slots[key].deps, deps)) {
      const previous = slots[key];
      slots[key] = { deps };
      scheduled.push(() => { previous?.cleanup?.(); slots[key].cleanup = effect(); });
    }
  };
  const queryNames = ["getAllClientCodes", "getRecentContractClients", "getClientsByProduct", "getClientsOlderThan", "getAvailableProducts", "getActiveJob", "jobProgress", "listJobs"];
  const queries: Record<string, any> = Object.fromEntries(queryNames.map(name => [name,
    { data: name === "listJobs" ? [] : null, dataUpdatedAt: 0, isLoading: false, refetch: vi.fn().mockResolvedValue({}) }]));
  const stop = vi.fn().mockResolvedValue({ success: true });
  const prepare = vi.fn();
  const mutations: Record<string, any> = {
    stopJob: { mutateAsync: stop, isPending: false },
    prepareResume: { mutateAsync: prepare, isPending: false },
    deleteJob: { mutate: vi.fn(), isPending: false },
  };
  const invalidations = { importOverview: { invalidate: vi.fn().mockResolvedValue(undefined) },
    jobProgress: { invalidate: vi.fn().mockResolvedValue(undefined) } };
  const trpc: any = { totvs: Object.fromEntries([...queryNames.map(name => [name, { useQuery: (input: any, options: any) => {
    queries[name].input = input; queries[name].options = options; return queries[name];
  } }]),
    ...Object.keys(mutations).map(name => [name, { useMutation: () => mutations[name] }])]),
    useUtils: () => ({ totvs: invalidations }) };
  const stubNames = ast.statements.filter(ts.isImportDeclaration).flatMap(node => {
    const bindings = node.importClause?.namedBindings;
    return bindings && ts.isNamedImports(bindings) ? bindings.elements.map(entry => entry.name.text) : [];
  });
  const stubs = Object.fromEntries(stubNames.map(name => [name, name]));
  const context = vm.createContext({ ...stubs, ...connectionHelpers, sanitizeClientCodes,
    useState, useRef, useMemo, useCallback: (callback: any, deps: any[]) => useMemo(() => callback, deps), useEffect,
    trpc, window, localStorage, toast, crypto: { randomUUID: () => `request-${++requestCounter}` },
    Date, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval,
    fetch: vi.fn().mockRejectedValue(new Error("No real network allowed")),
    React: { createElement: (type: any, props: any, ...children: any[]) => ({ type, props: props || {}, children }) },
  });
  vm.runInContext(executable, context);
  let tree: Element;
  const render = () => {
    let count = 0;
    do {
      if (++count > 20) throw new Error("UI effect/render loop detected");
      dirty = false; index = 0; scheduled = [];
      tree = context.renderBilling();
      const effects = scheduled; scheduled = [];
      effects.forEach(effect => effect());
    } while (dirty);
    return tree;
  };
  const emit = (data: any) => { [...listeners].forEach(handler => handler({ source: window, data })); render(); };
  const button = (label: string) => {
    const found = flatten(tree).find(node => node.type === "Button" && text(node).trim() === label);
    if (!found) throw new Error(`Button not found: ${label}; ${text(tree)}`);
    return found;
  };
  const click = (label: string) => { const node = button(label); const result = node.props.onClick(); render(); return result; };
  const recovery = () => flatten(tree).find(node => node.type === "BillingImportRecovery")!;
  const openDetails = (jobId = storage.get("ba360_import_jobId") || "job-1") => {
    queries.listJobs.data = [{ id: jobId, status: "paused", totalRecords: 0, successCount: 0, errorCount: 0, startedAt: Date.now() }];
    render(); click("Ver detalhes"); return recovery();
  };
  const check = (version = "5.9.12", status: Record<string, unknown> = { loggedIn: true, validated: true }) => {
    click("Verificar conexão");
    const requestId = [...postMessage.mock.calls].reverse().find(([data]) => data.type === "BA360_CHECK_TOTVS_SESSION")?.[0].requestId;
    emit({ type: "BA360_EXTENSION_STATUS", installed: true, configured: true, version });
    emit({ type: "BA360_TOTVS_SESSION_STATUS", requestId, checkedAt: Date.now(), ...status });
    return requestId;
  };
  const selectClients = () => {
    flatten(tree).find(node => node.type === "textarea")!.props.onChange({ target: { value: "CODE01,CODE02" } }); render();
    click("Adicionar");
    const inputs = flatten(tree).filter(node => node.type === "Input" && node.props.type === "date");
    inputs[0].props.onChange({ target: { value: "2026-01-01" } });
    inputs[1].props.onChange({ target: { value: "2026-01-31" } }); render();
  };
  render();
  return { render, emit, click, button, check, selectClients, recovery, openDetails, queries, mutations, stop, prepare,
    postMessage, toast, window, storage, listeners, get tree() { return tree; }, text: () => text(tree) };
}

function wireActualExtension(h: ReturnType<typeof uiHarness>, options: { holdCreate?: boolean; holdStartProbe?: boolean; stored?: any } = {}) {
  const source = (file: string) => readFileSync(new URL(`../extensions/totvs/${file}`, import.meta.url), "utf8");
  const storage: any = { ba360cfg: { token: "fixture", appUrl: h.window.location.origin }, ...options.stored };
  const create = deferred<Response>(); const probe = deferred<Response>(); let probes = 0; let createBody: any;
  const json = (value: any) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
  const identity = () => json({ content: { id: 3, login: "login.login" }, message: { type: "INFO" } });
  const fetch = vi.fn(async (url: string, init: any) => {
    if (url.includes("getCurrent")) return ++probes > 1 && options.holdStartProbe ? probe.promise : identity();
    const body = init?.body ? JSON.parse(init.body) : {};
    if (url.includes("create-job")) { createBody = body; return options.holdCreate ? create.promise : json({ success: true, jobId: body.jobId, runId: body.runId }); }
    return json({ success: true, status: "paused" });
  });
  let workerListener: any;
  const chrome: any = { runtime: { lastError: null, onMessage: { addListener: (listener: any) => { workerListener = listener; } } },
    storage: { local: {
      get: (keys: string[], callback: any) => callback(Object.fromEntries(keys.map(key => [key, structuredClone(storage[key])]))),
      set: (value: any, callback: any) => { Object.assign(storage, structuredClone(value)); callback?.(); },
      remove: (keys: string[], callback: any) => { keys.forEach(key => delete storage[key]); callback?.(); },
    } }, alarms: { create: vi.fn(), onAlarm: { addListener: vi.fn() } },
    tabs: { onRemoved: { addListener: vi.fn() } }, scripting: {}, cookies: { getAll: vi.fn() } };
  const quiet = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };
  const context: any = vm.createContext({ chrome, fetch, console: quiet, AbortController, Blob, Headers, URL, URLSearchParams,
    TextDecoder, Uint32Array, Date, Math, crypto: { getRandomValues: (bytes: any) => { bytes[0] = 1; bytes[1] = 2; return bytes; } },
    setTimeout, clearTimeout, setInterval, clearInterval });
  context.self = context; context.importScripts = (file: string) => vm.runInContext(source(file), context);
  vm.runInContext(source("background.js"), context);
  const download = vi.fn(async () => ({ success: true, rows: [] }));
  context.fixtureDownload = download; vm.runInContext("downloadForClient = fixtureDownload", context);
  const bridgeChrome = { runtime: { lastError: null, sendMessage: (message: any, callback: any) => workerListener(message, {}, callback) } };
  h.postMessage.mockImplementation(data => { void Promise.resolve().then(() => h.emit(data)); });
  vm.runInContext(source("app-bridge.js"), vm.createContext({ chrome: bridgeChrome, window: h.window, URL,
    document: {}, console: quiet, setTimeout, clearTimeout, setInterval, clearInterval }));
  const flush = async () => { for (let i = 0; i < 100; i++) await Promise.resolve(); h.render(); };
  return { storage, fetch, download, create, probe, flush, identity, json, get createBody() { return createBody; } };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-02T13:00:00Z")); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });
const plan: BillingResumePlan = { jobId: "job-1", runId: "run-new", clients: ["CODE02"], dateFrom: "20260101", dateTo: "20260131",
  useFallback: false, totalClients: 2, successCount: 1, errorCount: 1 };

 describe("billing connection helpers", () => {
  it("requires actual validated/fresh support-portal evidence, not installation/cookies", () => {
    const now = Date.now();
    const installed = { ...connectionHelpers.initialBillingConnection(), installed: true, configured: true, version: "5.9.12" };
    expect(connectionHelpers.billingConnectionReady(installed)).toBe(false);
    const legacy = connectionHelpers.billingSessionFromStatus({ loggedIn: true, validated: true }, "5.9.9", now);
    expect(legacy.reason).toBe("extension_outdated");
    const unvalidated = connectionHelpers.billingSessionFromStatus({ loggedIn: true }, "5.9.12", now);
    expect(unvalidated.status).toBe("unknown");
    const valid = connectionHelpers.billingSessionFromStatus({ loggedIn: true, validated: true }, "5.9.12", now);
    expect(connectionHelpers.billingConnectionReady({ ...installed, session: valid })).toBe(true);
    expect(connectionHelpers.billingConnectionReady({ ...installed, session: valid }, now + 45_001)).toBe(false);
    expect(connectionHelpers.billingSessionFromStatus({ loggedIn: true, validated: true, checkedAt: now - 50_000 }, "5.9.12", now).reason).toBe("stale_session");
    expect(connectionHelpers.billingExtensionSupported("5.9.12-beta")).toBe(false);
    expect(connectionHelpers.billingExtensionSupported("5.10.0")).toBe(true);
  });
  it("keeps TOTVS 401/login errors out of application-token setup and uses correct portal", () => {
    expect(connectionHelpers.billingErrorKind({ error: "TOTVS token inválido HTTP 401", errorSource: "totvs_session" })).toBe("totvs");
    expect(connectionHelpers.billingErrorKind({ error: "HTTP 401" })).toBe("other");
    expect(connectionHelpers.billingErrorKind({ error: "Credencial ADM expirada", authSource: "adm_token" })).toBe("app_token");
    expect(new URL(connectionHelpers.BILLING_PORTAL_URL).hostname).toBe("suporte.totvs.com");
    expect(recoverySource).not.toContain("prepareResume.useMutation");
  });
});

describe("real billing UI handlers", () => {
  it("installed/configured without login is not Connected; start and resume cannot run", async () => {
    const h = uiHarness({ ba360_import_jobId: "job-1" }); h.openDetails(); h.selectClients();
    h.check("5.9.12", { loggedIn: false, validated: false, reason: "login_required" });
    expect(h.text()).not.toContain("Conectada"); expect(h.button("Importar").props.disabled).toBe(true);
    h.click("Importar");
    await h.recovery().props.onRequestResume("job-1", "unfinished"); h.render();
    expect(h.prepare).not.toHaveBeenCalled();
    expect(h.postMessage.mock.calls.some(([message]) => message.type === "BA360_GENERATE_BATCH")).toBe(false);
    expect(flatten(h.tree).some(node => node.type === "Dialog" && node.props.open)).toBe(false);
    expect(flatten(h.tree).filter(node => node.type === "a" && /Portal/.test(text(node))).every(node => new URL(node.props.href).hostname === "suporte.totvs.com")).toBe(true);
  });
  it("old extension cannot claim validation and reports required update", () => {
    const h = uiHarness(); h.selectClients(); h.check("5.9.9");
    expect(h.text()).toContain("Atualize a extensão para 5.9.12");
    expect(h.button("Importar").props.disabled).toBe(true);
    h.click("Importar"); expect(h.text()).not.toContain("Conectada");
  });
  it("session timeout/bridge loss invalidates readiness; late status cannot resurrect it", () => {
    const h = uiHarness(); h.selectClients(); h.check(); expect(h.text()).toContain("Conectada");
    h.click("Verificar conexão");
    const requestId = h.postMessage.mock.calls.at(-1)![0].requestId;
    vi.advanceTimersByTime(15_001); h.render();
    expect(h.text()).toContain("Ponte da extensão sem resposta");
    h.emit({ type: "BA360_TOTVS_SESSION_STATUS", requestId, loggedIn: true, validated: true, checkedAt: Date.now() });
    expect(h.text()).not.toContain("Conectada");
    h.click("Verificar conexão");
    h.emit({ type: "BA360_EXTENSION_STATUS", installed: true, configured: true, version: "5.9.12" });
    h.emit({ type: "BA360_TOTVS_SESSION_STATUS", requestId, loggedIn: true, validated: true, checkedAt: Date.now() });
    expect(h.text()).not.toContain("Conectada");
    expect(h.listeners.size).toBe(1);
  });
  it("aborts during preparing without jobId, waits for confirmation, ignores foreign and late callbacks", () => {
    const h = uiHarness(); h.selectClients(); h.check(); h.click("Importar");
    const start = h.postMessage.mock.calls.at(-1)![0]; expect(start.requestId).toBeTruthy();
    h.emit({ type: "BA360_JOB_STARTED", requestId: "other", jobId: "someone-else" });
    expect(h.storage.get("ba360_import_jobId")).toBeUndefined();
    h.click("Parar");
    expect(h.postMessage.mock.calls.at(-1)![0]).toMatchObject({ type: "BA360_ABORT_GENERATION", requestId: start.requestId, jobId: null });
    expect(h.button("Parando...").props.disabled).toBe(true); expect(h.toast.info).not.toHaveBeenCalled();
    h.emit({ type: "BA360_ABORT_CONFIRMED", requestId: "other", success: true, status: "paused" });
    expect(h.text()).toContain("Parando");
    h.emit({ type: "BA360_ABORT_CONFIRMED", requestId: start.requestId, success: true, status: "paused" });
    expect(h.toast.info).toHaveBeenCalledOnce(); expect(h.button("Importar")).toBeTruthy();
    h.emit({ type: "BA360_GENERATE_RESULT", requestId: start.requestId, success: true, status: "completed" });
    expect(h.button("Importar")).toBeTruthy(); expect(h.stop).not.toHaveBeenCalled();
  });
  it("pauses only job proved to belong to canceled request; never reactivates generation", async () => {
    const h = uiHarness(); h.selectClients(); h.check(); h.click("Importar");
    const requestId = h.postMessage.mock.calls.at(-1)![0].requestId; h.click("Parar");
    h.emit({ type: "BA360_JOB_STARTED", requestId: "unrelated", jobId: "foreign-job" }); expect(h.stop).not.toHaveBeenCalled();
    h.emit({ type: "BA360_JOB_STARTED", requestId, jobId: "late-job" });
    await vi.advanceTimersByTimeAsync(0); h.render();
    expect(h.stop).toHaveBeenCalledWith({ jobId: "late-job" }); expect(h.button("Importar")).toBeTruthy();
    h.check(); h.click("Importar");
    h.emit({ type: "BA360_GENERATE_RESULT", requestId, jobId: "late-job", success: true, status: "completed" });
    expect(h.stop).toHaveBeenCalledTimes(1); expect(h.button("Parar")).toBeTruthy();
  });
  it("bridge abort failure falls back to current job through tRPC and never to another history job", async () => {
    const h = uiHarness({ ba360_import_jobId: "job-1", ba360_import_active: "true" }); h.check();
    h.click("Parar");
    h.emit({ type: "BA360_ABORT_CONFIRMED", jobId: "foreign-job", success: true, status: "paused" });
    expect(h.toast.info).not.toHaveBeenCalled();
    vi.advanceTimersByTime(connectionHelpers.BILLING_ABORT_TIMEOUT_MS + 1); await vi.advanceTimersByTimeAsync(0); h.render();
    expect(h.stop).toHaveBeenCalledWith({ jobId: "job-1" });
    expect(h.text()).not.toContain("Conectada"); expect(h.storage.get("ba360_import_jobId")).toBe("job-1");
    expect(h.toast.info.mock.calls.at(-1)?.[0]).toContain("Pausa confirmada pelo servidor");
  });
  it("bridge failure before jobId shows error, not confirmed-stop toast, and allows retry", () => {
    const h = uiHarness(); h.selectClients(); h.check(); h.click("Importar"); h.click("Parar");
    vi.advanceTimersByTime(connectionHelpers.BILLING_ABORT_TIMEOUT_MS + 1); h.render();
    expect(h.text()).toContain("parada ainda não confirmada"); expect(h.button("Tentar parar").props.disabled).toBe(false);
    expect(h.toast.info).not.toHaveBeenCalled(); expect(h.stop).not.toHaveBeenCalled();
  });
  it("local pause with pending server ACK adopts the returned job and confirms it through tRPC", async () => {
    const h = uiHarness(); h.selectClients(); h.check(); h.click("Importar");
    const requestId = h.postMessage.mock.calls.at(-1)![0].requestId; h.click("Parar");
    h.emit({ type: "BA360_ABORT_CONFIRMED", requestId, jobId: "created-late", success: true, status: "paused", serverPaused: false });
    await vi.advanceTimersByTimeAsync(0); h.render();
    expect(h.stop).toHaveBeenCalledWith({ jobId: "created-late" });
    expect(h.button("Importar")).toBeTruthy();
    expect(h.storage.get("ba360_import_jobId")).toBe("created-late");
  });
  it("resume keeps period/fallback/runId, fences cached paused state and rejects late callbacks", async () => {
    const h = uiHarness({ ba360_import_jobId: "job-1" }); h.openDetails(); h.check(); h.prepare.mockResolvedValue(plan);
    h.queries.jobProgress.data = { jobId: "job-1", status: "paused", processedClients: 1, totalClients: 2, successCount: 1, errorCount: 1, totalRecords: 3 }; h.render();
    await h.recovery().props.onRequestResume("job-1", "unfinished"); h.render();
    const message = h.postMessage.mock.calls.at(-1)![0];
    expect(message).toMatchObject({ type: "BA360_RESUME_FATURAMENTO", plan }); expect(message.requestId).toBeTruthy();
    h.queries.jobProgress.dataUpdatedAt++; h.render(); expect(h.button("Parar")).toBeTruthy();
    h.emit({ type: "BA360_GENERATE_RESULT", requestId: "old-request", jobId: "job-1", success: true, status: "completed" });
    expect(h.button("Parar")).toBeTruthy(); expect(h.stop).not.toHaveBeenCalled();
  });
  it("resume login failure preserves job and never opens setup; pauses server fence before another resume", async () => {
    const h = uiHarness({ ba360_import_jobId: "job-1" }); h.openDetails(); h.check(); h.prepare.mockResolvedValue(plan);
    await h.recovery().props.onRequestResume("job-1", "unfinished"); h.render();
    const message = h.postMessage.mock.calls.at(-1)![0];
    const stopping = deferred<{ success: boolean }>(); h.stop.mockReturnValue(stopping.promise);
    h.emit({ type: "BA360_GENERATE_RESULT", requestId: message.requestId, jobId: "job-1", success: false,
      authSource: "totvs_session", error: "TOTVS token inválido HTTP 401" });
    expect(h.button("Parando...")).toBeTruthy(); expect(h.text()).toContain("Sessão TOTVS indisponível");
    expect(flatten(h.tree).some(node => node.type === "Dialog" && node.props.open)).toBe(false);
    await h.recovery().props.onRequestResume("job-1", "errors"); expect(h.prepare).toHaveBeenCalledTimes(1);
    stopping.resolve({ success: true }); await vi.advanceTimersByTimeAsync(0); h.render();
    expect(h.storage.get("ba360_import_jobId")).toBe("job-1"); expect(h.recovery().props.connectionReady).toBe(false);
  });
  it("download cooldown callback keeps monitoring and never converts resumed run to manual stop", async () => {
    const h = uiHarness({ ba360_import_jobId: "job-1" }); h.openDetails(); h.check("5.9.13"); h.prepare.mockResolvedValue(plan);
    await h.recovery().props.onRequestResume("job-1", "unfinished"); h.render();
    const message = h.postMessage.mock.calls.at(-1)![0];
    h.emit({ type: "BA360_GENERATE_RESULT", requestId: message.requestId, jobId: "job-1", success: false,
      paused: true, status: "paused", authSource: "totvs_download_network", autoResume: true, nextRetryAt: Date.now() + 30000 });
    expect(h.button("Parar")).toBeTruthy();
    expect(h.queries.jobProgress.options.refetchInterval).toBe(2000);
    expect(h.stop).not.toHaveBeenCalled();
    expect(h.postMessage.mock.calls.some(([data]) => data.type === "BA360_ABORT_GENERATION")).toBe(false);
    expect(h.text()).toContain("Conectada");
    h.queries.jobProgress.data = { jobId: "job-1", status: "paused", reason: "totvs_download_network", autoResume: true,
      processedClients: 1, totalClients: 2, successCount: 1, errorCount: 0, totalRecords: 3 };
    h.queries.jobProgress.dataUpdatedAt = Date.now() + 1; h.render();
    expect(h.button("Parar")).toBeTruthy();
    h.queries.jobProgress.data = { ...h.queries.jobProgress.data, status: "running", autoResume: false };
    h.render(); expect(h.button("Parar")).toBeTruthy();
    h.queries.jobProgress.data = { ...h.queries.jobProgress.data, status: "completed", processedClients: 2 };
    h.render(); expect(h.button("Importar")).toBeTruthy();
    expect(h.stop).not.toHaveBeenCalled();
  });
  it("exhausted cooldown stops monitoring without revoking run or reporting lost session", async () => {
    const h = uiHarness({ ba360_import_jobId: "job-1" }); h.openDetails(); h.check("5.9.13"); h.prepare.mockResolvedValue(plan);
    await h.recovery().props.onRequestResume("job-1", "unfinished"); h.render();
    const message = h.postMessage.mock.calls.at(-1)![0];
    h.emit({ type: "BA360_GENERATE_RESULT", requestId: message.requestId, jobId: "job-1", success: false,
      paused: true, status: "paused", authSource: "totvs_download_network", autoResume: false });
    expect(h.button("Importar")).toBeTruthy();
    expect(h.queries.jobProgress.options.refetchInterval).toBe(false);
    expect(h.stop).not.toHaveBeenCalled();
    expect(h.text()).toContain("Conectada");
    expect(h.toast.warning.mock.calls.at(-1)?.[0]).toContain("Limite de retomadas");
  });
  it("real activity prevents false stale warning with unchanged counts; heartbeat alone does not", async () => {
    const h = uiHarness({ ba360_import_jobId: "job-1", ba360_import_active: "true" });
    const update = (activityAt: number) => {
      h.queries.jobProgress.data = { jobId: "job-1", status: "running", processedClients: 920,
        totalClients: 3665, successCount: 559, errorCount: 361, totalRecords: 7939,
        lastActivityAt: activityAt, lastHeartbeatAt: Date.now() };
      h.queries.jobProgress.dataUpdatedAt = Date.now(); h.render();
    };
    update(Date.now());
    await vi.advanceTimersByTimeAsync(90000); update(Date.now());
    await vi.advanceTimersByTimeAsync(90000); update(Date.now());
    expect(h.text()).not.toContain("A importação parece travada");
    const lastActivity = Date.now();
    await vi.advanceTimersByTimeAsync(130001); update(lastActivity);
    expect(h.text()).toContain("A importação parece travada");
    update(Date.now());
    expect(h.text()).not.toContain("A importação parece travada");
    expect(h.stop).not.toHaveBeenCalled();
  });
  it("abort during asynchronous prepare prevents resume dispatch even after server plan arrives", async () => {
    const h = uiHarness({ ba360_import_jobId: "job-1" }); h.openDetails(); h.check();
    const preparation = deferred<BillingResumePlan>(); h.prepare.mockReturnValue(preparation.promise);
    const pending = h.recovery().props.onRequestResume("job-1", "unfinished"); h.render();
    h.click("Parar");
    preparation.resolve(plan); await pending; await vi.advanceTimersByTimeAsync(0); h.render();
    expect(h.postMessage.mock.calls.some(([message]) => message.type === "BA360_RESUME_FATURAMENTO")).toBe(false);
    expect(h.stop).toHaveBeenCalledWith({ jobId: "job-1" }); expect(h.button("Importar")).toBeTruthy();
  });
  it("running progress cached before resume cannot finish preparation or reopen a finished request", async () => {
    const h = uiHarness({ ba360_import_jobId: "job-1" }); h.openDetails(); h.check(); h.prepare.mockResolvedValue(plan);
    h.queries.jobProgress.data = { jobId: "job-1", status: "running", processedClients: 1, totalClients: 2, successCount: 1, errorCount: 1, totalRecords: 3 };
    h.queries.jobProgress.dataUpdatedAt = Date.now() - 1; h.render();
    await h.recovery().props.onRequestResume("job-1", "unfinished"); h.render();
    const requestId = h.postMessage.mock.calls.at(-1)![0].requestId;
    h.queries.jobProgress.data = { ...h.queries.jobProgress.data }; h.render();
    h.queries.jobProgress.data = { ...h.queries.jobProgress.data, status: "paused" }; h.render();
    expect(h.button("Parar")).toBeTruthy();
    h.emit({ type: "BA360_GENERATE_RESULT", requestId, jobId: "job-1", success: true, status: "completed" });
    h.queries.jobProgress.data = { ...h.queries.jobProgress.data, status: "running" };
    h.queries.jobProgress.dataUpdatedAt = Date.now() + 1; h.render();
    h.emit({ type: "BA360_JOB_STARTED", requestId, jobId: "job-1" });
    expect(h.button("Importar")).toBeTruthy();
  });
  it("active history cannot redirect abort or resume to another job and late active lookup cannot replace preparation", async () => {
    const h = uiHarness({ ba360_import_jobId: "job-1", ba360_import_active: "true" }); h.check();
    h.queries.listJobs.data = [{ id: "foreign-job", status: "paused", errorCount: 1, startedAt: Date.now() }]; h.render();
    expect(h.button("Ver detalhes").props.disabled).toBe(true);
    await h.recovery().props.onRequestResume("foreign-job", "unfinished");
    expect(h.prepare).not.toHaveBeenCalled(); h.click("Parar");
    expect(h.postMessage.mock.calls.at(-1)![0].jobId).toBe("job-1");
    const preparing = uiHarness(); preparing.selectClients(); preparing.check(); preparing.click("Importar");
    preparing.queries.getActiveJob.data = { jobId: "foreign-job", status: "running" }; preparing.render();
    expect(preparing.storage.get("ba360_import_jobId")).toBeUndefined();
    preparing.click("Parar"); expect(preparing.postMessage.mock.calls.at(-1)![0].jobId).toBeNull();
  });
});

describe("real worker → bridge → billing UI contract", () => {
  it("Stop before visible jobId waits for pending create ACK and then permits restart", async () => {
    const h = uiHarness(); h.selectClients(); const extension = wireActualExtension(h, { holdCreate: true });
    h.click("Verificar conexão"); await extension.flush(); expect(h.text()).toContain("Conectada");
    h.click("Importar"); await extension.flush(); expect(extension.createBody).toBeTruthy();
    expect(h.storage.get("ba360_import_jobId")).toBeUndefined();
    h.click("Parar"); await extension.flush(); expect(h.button("Parando...")).toBeTruthy();
    expect(h.toast.info).not.toHaveBeenCalled();
    extension.create.resolve(extension.json({ success: true, jobId: extension.createBody.jobId, runId: extension.createBody.runId }));
    await extension.flush();
    expect(h.button("Importar")).toBeTruthy(); expect(h.toast.info).toHaveBeenCalledOnce();
    expect(h.stop).not.toHaveBeenCalled(); expect(extension.download).not.toHaveBeenCalled();
    expect(extension.storage.ba360_job_state).toMatchObject({ status: "paused", pause: { source: "manual", autoResume: false } });
    const confirmed = h.postMessage.mock.calls.find(([data]) => data.type === "BA360_ABORT_CONFIRMED")![0];
    expect(confirmed).toMatchObject({ success: true, status: "paused", serverPaused: true });
  });

  it("Stop during session probe without jobId is confirmed and late login cannot create a job", async () => {
    const h = uiHarness(); h.selectClients(); const extension = wireActualExtension(h, { holdStartProbe: true });
    h.click("Verificar conexão"); await extension.flush(); h.click("Importar"); await extension.flush();
    h.click("Parar"); await extension.flush();
    expect(h.button("Importar")).toBeTruthy(); expect(h.toast.info).toHaveBeenCalledOnce(); expect(h.stop).not.toHaveBeenCalled();
    extension.probe.resolve(extension.identity()); await extension.flush();
    expect(extension.createBody).toBeUndefined(); expect(extension.download).not.toHaveBeenCalled();
  });

  it("Stop after worker restart pauses an already selected job through the real protocol", async () => {
    const h = uiHarness({ ba360_import_jobId: "job-old", ba360_import_active: "true", ba360_import_requestId: "request-old" });
    const extension = wireActualExtension(h, { stored: { ba360_job_state: { type: "faturamento", status: "paused", jobId: "job-old",
      requestId: "request-old", runId: "run-old", appUrl: h.window.location.origin, pause: { source: "network", autoResume: true } } } });
    h.click("Parar"); await extension.flush();
    expect(h.button("Importar")).toBeTruthy(); expect(h.toast.info).toHaveBeenCalledOnce(); expect(h.stop).not.toHaveBeenCalled();
    expect(extension.fetch.mock.calls.some(([url]) => url.includes("complete-job"))).toBe(true);
    expect(extension.storage.ba360_job_state.pause.source).toBe("manual");
  });
});

describe("billing history detail selection", () => {
  it("saved inactive job does not mount details or fetch progress until explicit View details", () => {
    const h = uiHarness({ ba360_import_jobId: "job-1" });
    expect(h.recovery()).toBeUndefined(); expect(h.queries.jobProgress.options.enabled).toBe(false);
    h.check(); expect(h.recovery()).toBeUndefined();
    expect(h.postMessage.mock.calls.some(([message]) => message.type === "BA360_GENERATE_BATCH" || message.type === "BA360_RESUME_FATURAMENTO")).toBe(false);
    h.openDetails(); expect(h.recovery().props.jobId).toBe("job-1"); expect(h.queries.jobProgress.options.enabled).toBe(true);
    h.recovery().props.onClose(); h.render();
    expect(h.recovery()).toBeUndefined(); expect(h.queries.jobProgress.options.enabled).toBe(false);
    expect(h.storage.get("ba360_import_jobId")).toBe("job-1");
    expect(h.stop).not.toHaveBeenCalled(); expect(h.mutations.deleteJob.mutate).not.toHaveBeenCalled();
  });

  it("viewing a completed historical job does not show a new import completion toast", () => {
    const h = uiHarness({ ba360_import_jobId: "job-1" });
    h.queries.jobProgress.data = { jobId: "job-1", status: "completed", errorCount: 0, successCount: 2, totalRecords: 9 };
    h.queries.jobProgress.dataUpdatedAt = Date.now(); h.render(); h.openDetails();
    expect(h.toast.success).not.toHaveBeenCalled(); expect(h.toast.warning).not.toHaveBeenCalled();
    expect(h.queries.listJobs.refetch).not.toHaveBeenCalled();
    expect(h.recovery().props.isGenerating).toBe(false);
  });

  it("an active import retains details and Close cannot hide it until stop confirmation", () => {
    const h = uiHarness({ ba360_import_jobId: "job-1", ba360_import_active: "true" }); h.check();
    expect(h.recovery().props.isGenerating).toBe(true); h.recovery().props.onClose(); h.render();
    expect(h.recovery()).toBeTruthy(); h.click("Parar");
    h.emit({ type: "BA360_ABORT_CONFIRMED", jobId: "job-1", success: true, status: "paused", serverPaused: true });
    h.recovery().props.onClose(); h.render();
    expect(h.recovery()).toBeUndefined(); expect(h.storage.get("ba360_import_jobId")).toBe("job-1");
  });
});
