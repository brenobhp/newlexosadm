import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = (name: string) => readFileSync(new URL(`../extensions/totvs/${name}`, import.meta.url), "utf8");
const EMPODERA = "https://empodera.totvs.com";
const API = `${EMPODERA}/api/area/vtex/customers-data/search/details`;
class CustomEventMock {
  constructor(public type: string, public options: { detail?: any } = {}) {}
  get detail() { return this.options.detail; }
}
function pageHarness(bodyPresent = false, localToken?: string) {
  const listeners = new Map<string, Set<(event: any) => void>>();
  const domListeners = new Map<string, () => void>();
  const local = new Map<string, string>(localToken ? [["empoderaToken", localToken]] : []);
  const elements = new Map<string, any>();
  const appendChild = vi.fn((element: any) => { if (element.id) elements.set(element.id, element); });
  const document: any = {
    body: bodyPresent ? { appendChild } : null,
    getElementById: (id: string) => elements.get(id) || null,
    createElement: () => ({ style: {} }),
    addEventListener: (type: string, fn: () => void) => domListeners.set(type, fn),
  };
  class XHR {
    open = function() {};
    setRequestHeader = function() {};
    send = function() {};
  }
  XHR.prototype.open = function() {};
  XHR.prototype.setRequestHeader = function() {};
  XHR.prototype.send = function() {};
  const originalFetch = vi.fn().mockResolvedValue({ ok: true, status: 200, statusText: "OK", text: async () => "[]" });
  const window: any = {
    location: { href: `${EMPODERA}/customers` }, fetch: originalFetch,
    localStorage: {
      getItem: (key: string) => local.get(key) ?? null,
      setItem: (key: string, value: string) => local.set(key, value),
      removeItem: (key: string) => local.delete(key),
    },
    addEventListener: (type: string, fn: (event: any) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: (event: any) => void) => listeners.get(type)?.delete(fn),
    dispatchEvent: (event: any) => { for (const fn of [...(listeners.get(event.type) || [])]) fn(event); },
  };
  const context = vm.createContext({ window, document, Headers, Request, URL, XMLHttpRequest: XHR,
    CustomEvent: CustomEventMock, console: { log: vi.fn() }, setTimeout, clearTimeout });
  const events: any[] = [];
  window.addEventListener("__BA360_EMPODERA_AUTH_HEADERS__", (e: any) => events.push(e.detail));
  const loadBridge = () => vm.runInContext(source("empodera-bridge.js"), context);
  const dispatch = (type: string, detail?: any) => window.dispatchEvent(new CustomEventMock(type, { detail }));
  const bridgeFetch = (req: any) => new Promise<any>(resolve => {
    const handler = (event: any) => {
      if (event.detail.id !== req.id) return;
      window.removeEventListener("__BA360_EMPODERA_FETCH_RESULT__", handler);
      resolve(event.detail);
    };
    window.addEventListener("__BA360_EMPODERA_FETCH_RESULT__", handler);
    dispatch("__BA360_EMPODERA_FETCH__", req);
  });
  return { window, context, document, domListeners, originalFetch, events, loadBridge, dispatch, XHR, local, elements, bridgeFetch };
}
function backgroundHarness({ stored = {}, tabs = [{ id: 7, url: `${EMPODERA}/customers`, active: true }],
  response = { received: true, hasAuth: true, hasAuthorization: true, hasToken: true, authSource: "headers", version: "5.9.9" },
  missingReceiver = false, delayRestore = false }:
  { stored?: any; tabs?: any[]; response?: any; missingReceiver?: boolean; delayRestore?: boolean } = {}) {
  const storage: any = { ...stored };
  const runtime: any = { lastError: null, onMessage: { addListener: vi.fn() } };
  let restore: (() => void) | undefined;
  const sent: any[] = [];
  let injected = false;
  const chrome: any = {
    runtime, alarms: { create: vi.fn(), onAlarm: { addListener: vi.fn() } },
    storage: { local: {
      get: (keys: string[], cb: (value: any) => void) => {
        const result = Object.fromEntries(keys.map(k => [k, storage[k]]));
        if (delayRestore && keys.includes("ba360_empodera_tab")) restore = () => cb(result);
        else queueMicrotask(() => cb(result));
      },
      set: (data: any, cb?: () => void) => { Object.assign(storage, data); cb?.(); },
      remove: (keys: string[], cb?: () => void) => { for (const k of keys) delete storage[k]; cb?.(); },
    } },
    tabs: {
      get: (id: number, cb: (tab: any) => void) => {
        const tab = tabs.find(t => t.id === id);
        runtime.lastError = tab ? null : { message: "No tab with id" };
        cb(tab); runtime.lastError = null;
      },
      query: (_filter: any, cb: (tabs: any[]) => void) => cb(tabs),
      sendMessage: (id: number, msg: any, cb: (value: any) => void) => {
        sent.push({ id, msg });
        runtime.lastError = missingReceiver && !injected ? { message: "Receiving end does not exist" } : null;
        cb(runtime.lastError ? null : response); runtime.lastError = null;
      },
      onRemoved: { addListener: vi.fn() },
    },
    scripting: { executeScript: vi.fn().mockImplementation(async () => { injected = true; return []; }) },
  };
  const context = vm.createContext({ chrome, console: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
    setTimeout, clearTimeout, setInterval, clearInterval, URL, URLSearchParams, AbortController, fetch: vi.fn() });
  vm.runInContext(source("background.js"), context);
  const listener = runtime.onMessage.addListener.mock.calls[0][0];
  const message = (data: any, sender: any = {}) => new Promise<any>(resolve => listener(data, sender, resolve));
  const recover = () => vm.runInContext("recoverEmpoderaAuth()", context) as Promise<any>;
  return { context, chrome, storage, sent, recover, message, restore: () => restore?.() };
}

describe("Empodera extension auth v5.9.10", () => {
  it("injects both scripts before the SPA without adding host/API permissions", () => {
    const manifest = JSON.parse(source("manifest.json"));
    expect(manifest.version).toBe("5.9.10");
    for (const script of manifest.content_scripts.filter((s: any) => s.matches.includes(`${EMPODERA}/*`))) {
      expect(script.run_at).toBe("document_start");
    }
    expect(manifest.permissions).not.toContain("webRequest");
    expect(manifest.host_permissions).toHaveLength(5);
  });
  it("captures initial Request headers before document.body exists without exposing values", async () => {
    const h = pageHarness(); expect(h.loadBridge).not.toThrow();
    await h.window.fetch(new Request(API, { headers: { Authorization: "[REMOVIDO:CREDENCIAL]", Token: "token-secret" } }));
    expect(h.events.at(-1)).toMatchObject({ hasAuthorization: true, hasToken: true });
    expect(JSON.stringify(h.events)).not.toContain("request-secret");
    expect(JSON.stringify(h.events)).not.toContain("token-secret");
    expect(h.document.body).toBeNull();
    h.document.body = { appendChild: vi.fn() }; h.domListeners.get("DOMContentLoaded")!();
    expect(h.document.body.appendChild).toHaveBeenCalledOnce();
  });
  it("respects init.headers overriding Request.headers when making authenticated calls", async () => {
    const h = pageHarness(); h.loadBridge();
    await h.window.fetch(new Request(API, { headers: { Authorization: "[REMOVIDO:CREDENCIAL]" } }), {
      headers: new Headers({ authorization: "[REMOVIDO:CREDENCIAL]", "x-access-token": "[REMOVIDO:CREDENCIAL]" }),
    });
    await h.bridgeFetch({ id: "override", url: API });
    expect(h.originalFetch.mock.calls.at(-1)?.[1].headers).toMatchObject({ authorization: "[REMOVIDO:CREDENCIAL]", token: "token-new" });
  });
  it("captures XHR headers case-insensitively", () => {
    const h = pageHarness(); h.loadBridge();
    const xhr: any = Object.create(h.XHR.prototype);
    xhr.open("GET", API); xhr.setRequestHeader("AUTHORIZATION", "Bearer xhr");
    xhr.setRequestHeader("X-Token", "xhr-token"); xhr.send();
    expect(h.events.at(-1)).toMatchObject({ hasAuthorization: true, hasToken: true, authSource: "headers" });
  });
  it("replays auth presence after a missed notification/reinjection", async () => {
    const h = pageHarness(); h.loadBridge();
    await h.window.fetch(API, { headers: { Authorization: "[REMOVIDO:CREDENCIAL]" } });
    const before = h.events.length;
    h.dispatch("__BA360_EMPODERA_GET_STATUS__"); h.loadBridge();
    expect(h.events.length).toBe(before + 2); expect(h.events.at(-1).hasAuthorization).toBe(true);
  });
  it("ignores foreign credentials and never forwards the local token to another origin", async () => {
    const h = pageHarness(false, "local-secret"); h.loadBridge();
    const count = h.events.length;
    await h.window.fetch("https://other.example/api/test", { headers: { Authorization: "[REMOVIDO:CREDENCIAL]" } });
    expect(h.events).toHaveLength(count);
    const before = h.originalFetch.mock.calls.length;
    expect((await h.bridgeFetch({ id: "x", url: "https://other.example/api/test" })).ok).toBe(false);
    expect(h.originalFetch).toHaveBeenCalledTimes(before);
  });
  it("recognizes empoderaToken as the sole credential, without observing any API request", async () => {
    const h = pageHarness(false, "session-secret"); h.loadBridge();
    expect(h.events.at(-1)).toMatchObject({ hasToken: true, hasAuthorization: false, authSource: "localStorage", headersCount: 0 });
    await h.bridgeFetch({ id: "local", url: API });
    const options = h.originalFetch.mock.calls[0][1];
    expect(options.headers.token).toBe("session-secret"); expect(options.headers.authorization).toBeUndefined();
    expect(options.credentials).toBe("include"); expect(options.method).toBe("GET");
    expect(JSON.stringify(h.events)).not.toContain("session-secret");
  });
  it("supports quoted/local JSON token values and updates the token before every request", async () => {
    const h = pageHarness(false, JSON.stringify("token-a")); h.loadBridge();
    await h.bridgeFetch({ id: "a", url: API });
    expect(h.originalFetch.mock.calls.at(-1)?.[1].headers.token).toBe("token-a");
    h.local.set("empoderaToken", JSON.stringify({ accessToken: "[REMOVIDO:CREDENCIAL]" }));
    await h.bridgeFetch({ id: "b", url: API });
    expect(h.originalFetch.mock.calls.at(-1)?.[1].headers.token).toBe("token-b");
  });
  it("clears token-only auth on local logout without reusing historical credentials", async () => {
    const h = pageHarness(false, "local-secret"); h.loadBridge();
    await h.window.fetch(API, { headers: { token: "local-secret" } });
    h.local.delete("empoderaToken"); h.dispatch("__BA360_EMPODERA_GET_STATUS__");
    expect(h.events.at(-1).hasToken).toBe(false);
    await h.bridgeFetch({ id: "logout", url: API });
    expect(h.originalFetch.mock.calls.at(-1)?.[1].headers.token).toBeUndefined();
  });
  it("does not mistake missing, null, or object-only token storage for authentication", () => {
    for (const value of [undefined, "null", "undefined", "{}", "[]"]) {
      const h = pageHarness(false, value); h.loadBridge(); expect(h.events.at(-1).hasToken).toBe(false);
    }
  });
  it("retains explicit-header support when localStorage is unavailable", async () => {
    const h = pageHarness(); h.window.localStorage.getItem = () => { throw new Error("SecurityError"); };
    expect(h.loadBridge).not.toThrow();
    await h.window.fetch(API, { headers: { token: "header-token" } });
    expect(h.events.at(-1)).toMatchObject({ hasToken: true, authSource: "headers" });
  });
  it("only permits read-only API requests from the bridge", async () => {
    const h = pageHarness(false, "local-secret"); h.loadBridge();
    expect((await h.bridgeFetch({ id: "post", url: API, method: "POST" })).ok).toBe(false);
    expect((await h.bridgeFetch({ id: "page", url: `${EMPODERA}/a/vtex/v2/workplace` })).ok).toBe(false);
    expect(h.originalFetch).not.toHaveBeenCalled();
  });
  it("preserves HTTP 401 failures without converting them into successful/empty JSON", async () => {
    const h = pageHarness(); h.loadBridge();
    h.originalFetch.mockResolvedValueOnce({ ok: false, status: 401, statusText: "Unauthorized", text: async () => "Unauthorized" });
    expect(await h.bridgeFetch({ id: "401", url: API })).toMatchObject({ ok: false, status: 401, text: "Unauthorized" });
  });
  it("labels the page indicator as credential presence, not proven connectivity", () => {
    const h = pageHarness(true); h.loadBridge();
    expect(h.elements.get("adm-lexos-empodera-indicator").textContent).toContain("aguardando autenticação");
    h.local.set("empoderaToken", "secret"); h.dispatch("__BA360_EMPODERA_GET_STATUS__");
    expect(h.elements.get("adm-lexos-empodera-indicator").textContent).toContain("autenticação disponível");
  });
  it("recovers live presence without putting credentials in worker storage or public status", async () => {
    const h = backgroundHarness(); const status = await h.message({ type: "BA360_CHECK_EMPODERA_AUTH" });
    expect(status.hasAuth).toBe(true); expect(status.hasTab).toBe(true);
    expect(h.sent[0].msg.type).toBe("EMPODERA_CHECK_AUTH"); expect(h.storage.ba360_empodera_headers).toBeUndefined();
    expect(status).not.toHaveProperty("authorization"); expect(status).not.toHaveProperty("token");
  });
  it("accepts token-only live auth even with hasAuthorization=false", async () => {
    const h = backgroundHarness({ response: { received: true, hasAuth: true, hasAuthorization: false, hasToken: true,
      authSource: "localStorage", version: "5.9.9" } });
    expect(await h.recover()).toMatchObject({ hasAuth: true, hasAuthorization: false, hasToken: true, authSource: "localStorage" });
  });
  it("awaits tab restoration and removes credentials retained by older extension versions", async () => {
    const h = backgroundHarness({ stored: { ba360_empodera_headers: { authorization: "[REMOVIDO:CREDENCIAL]" } }, delayRestore: true });
    const pending = h.recover(); expect(h.sent).toHaveLength(0);
    h.restore(); expect((await pending).hasAuth).toBe(true); expect(h.storage.ba360_empodera_headers).toBeUndefined();
  });
  it("replaces an obsolete tab ID with a valid Empodera tab", async () => {
    const h = backgroundHarness({ stored: { ba360_empodera_tab: 999 } });
    expect((await h.recover()).hasAuth).toBe(true); expect(h.storage.ba360_empodera_tab).toBe(7); expect(h.sent[0].id).toBe(7);
  });
  it("reinjects both scripts when the content receiver was lost", async () => {
    const h = backgroundHarness({ missingReceiver: true }); expect((await h.recover()).hasAuth).toBe(true);
    expect(h.chrome.scripting.executeScript).toHaveBeenCalledTimes(2); expect(h.sent).toHaveLength(2);
  });
  it("does not trust stale storage when the live page has no credential", async () => {
    const h = backgroundHarness({ stored: { ba360_empodera_headers: { authorization: "[REMOVIDO:CREDENCIAL]" } },
      response: { received: true, hasAuth: false, hasAuthorization: false, hasToken: false } });
    const status = await h.recover(); expect(status.hasAuth).toBe(false); expect(status.error).toContain("5.9.10");
    expect(h.chrome.scripting.executeScript).not.toHaveBeenCalled();
  });
  it("does not claim authentication without an open Empodera tab", async () => {
    const h = backgroundHarness({ tabs: [], stored: { ba360_empodera_headers: { authorization: "[REMOVIDO:CREDENCIAL]" } } });
    expect(await h.recover()).toMatchObject({ hasAuth: false, hasTab: false });
  });
  it("rejects auth status updates from non-Empodera pages", async () => {
    const h = backgroundHarness();
    expect((await h.message({ type: "EMPODERA_AUTH_UPDATE", hasToken: true },
      { tab: { id: 9, url: "https://adm.lexos.com.br/contratos" } })).success).toBe(false);
  });
  it("starts client imports with token-only authentication", async () => {
    const h = backgroundHarness({ stored: { ba360_token: "app-token", ba360_app_url: "https://adm.lexos.com.br" },
      response: { received: true, hasAuth: true, hasAuthorization: false, hasToken: true, authSource: "localStorage" } });
    vm.runInContext("startClientesJob = async () => ({ success: true, jobId: 'test-job' })", h.context);
    expect(await h.message({ type: "BA360_START_CLIENTES" })).toEqual({ success: true, jobId: "test-job" });
  });
  it("does not start a client import when neither token nor authorization exists", async () => {
    const h = backgroundHarness({ stored: { ba360_token: "app-token", ba360_app_url: "https://adm.lexos.com.br" },
      response: { received: true, hasAuth: false, hasAuthorization: false, hasToken: false } });
    (h.context as any).startSpy = vi.fn(); vm.runInContext("startClientesJob = startSpy", h.context);
    expect((await h.message({ type: "BA360_START_CLIENTES" })).success).toBe(false);
    expect((h.context as any).startSpy).not.toHaveBeenCalled();
  });
  it("relays token-only readiness and makes the real bridge request end-to-end without credential events", async () => {
    const page = pageHarness(false, "user-session-secret"); const bg = backgroundHarness();
    let pageListener: any;
    (page.context as any).chrome = { runtime: {
      sendMessage: (data: any) => bg.message(data, { tab: { id: 7, url: API } }),
      onMessage: { addListener: (fn: any) => { pageListener = fn; } },
    } };
    page.loadBridge(); vm.runInContext(source("empodera-content.js"), page.context);
    bg.chrome.tabs.sendMessage = (_id: number, msg: any, cb: (response: any) => void) => pageListener(msg, {}, cb);
    expect(await bg.recover()).toMatchObject({ hasAuth: true, hasAuthorization: false, hasToken: true, authSource: "localStorage" });
    expect(await vm.runInContext("empoderaFetch(CLIENTES_API_URL)", bg.context)).toBe("[]");
    expect(page.originalFetch.mock.calls.at(-1)?.[1].headers.token).toBe("user-session-secret");
    expect(JSON.stringify(page.events)).not.toContain("user-session-secret");
    expect(JSON.stringify(bg.storage)).not.toContain("user-session-secret");
  });
  it("reproduces the contracts endpoint requiring Authorization plus Token", async () => {
    const h = pageHarness(false, "contract-session-token"); h.loadBridge();
    h.originalFetch.mockImplementation(async (_url: any, opts: any) => {
      const ok = opts.headers.token === "contract-session-token" && opts.headers.authorization === "Bearer contract-session-token";
      return { ok, status: ok ? 200 : 401, statusText: ok ? "OK" : "Unauthorized", text: async () => JSON.stringify(ok ? { total: 0, data: [] } : { error: "Unauthorized" }) };
    });
    expect(await h.bridgeFetch({ id: "contract", url: `${EMPODERA}/services/api/v1/contracts/T75282` })).toMatchObject({ ok: true, status: 200 });
    expect(JSON.stringify(h.events)).not.toContain("contract-session-token");
  });
  it("derives contracts Authorization from the current token after rotation, not stale capture", async () => {
    const h = pageHarness(false, "new-token"); h.loadBridge();
    await h.window.fetch(`${EMPODERA}/services/api/v1/contracts/T75282`, { headers: { authorization: "[REMOVIDO:CREDENCIAL]" } });
    await h.bridgeFetch({ id: "rotation", url: `${EMPODERA}/services/api/v1/contracts/T75282?contract_status=CANCELADO` });
    expect(h.originalFetch.mock.calls.at(-1)?.[1].headers).toMatchObject({ token: "new-token", authorization: "[REMOVIDO:CREDENCIAL]" });
  });
  it("does not duplicate an existing Bearer prefix in a stored token", async () => {
    const h = pageHarness(false, "Bearer stored-token"); h.loadBridge();
    await h.bridgeFetch({ id: "prefix", url: `${EMPODERA}/services/api/v1/contracts/T75282` });
    expect(h.originalFetch.mock.calls.at(-1)?.[1].headers.authorization).toBe("Bearer stored-token");
  });
  it("keeps customers Token-only and does not synthesize Authorization outside contracts", async () => {
    const h = pageHarness(false, "client-token"); h.loadBridge();
    await h.bridgeFetch({ id: "customers", url: API });
    expect(h.originalFetch.mock.calls.at(-1)?.[1].headers.token).toBe("client-token");
    expect(h.originalFetch.mock.calls.at(-1)?.[1].headers.authorization).toBeUndefined();
  });
  it("rejects invalid codes in fetchContratosCliente before any bridge or network call", async () => {
    const h = backgroundHarness();
    const spy = vi.fn(); (h.context as any).fetchSpy = spy;
    vm.runInContext("empoderaFetchJson = fetchSpy", h.context);
    for (const code of ["(vazio)", " (VAZIO) ", "", " ", null]) {
      (h.context as any).testCode = code;
      await expect(vm.runInContext("fetchContratosCliente(testCode)", h.context)).rejects.toThrow("Código T inválido");
    }
    expect(spy).not.toHaveBeenCalled();
  });
  it("does not create an import job when its list contains no valid code", async () => {
    const h = backgroundHarness();
    expect(await vm.runInContext("startContratosJob(['(vazio)', ' '], 'https://adm.lexos.com.br', 'test')", h.context)).toMatchObject({ success: false });
    expect((h.context as any).fetch).not.toHaveBeenCalled();
  });
  it("filters and deduplicates invalid selections before persisting a worker job", async () => {
    const h = backgroundHarness();
    (h.context as any).fetch.mockResolvedValue({ ok: true });
    vm.runInContext("runContratosLoop = async state => ({ clients: state.clients })", h.context);
    const result = await vm.runInContext("startContratosJob(['(vazio)', ' t75282 ', 'T75282', 'TDCLRT'], 'https://adm.lexos.com.br', 'test')", h.context);
    expect(Array.from(result.clients)).toEqual(["T75282", "TDCLRT"]);
    const payload = JSON.parse((h.context as any).fetch.mock.calls[0][1].body);
    expect(payload.totalClients).toBe(2);
    expect(payload.clientCodes).toEqual(["T75282", "TDCLRT"]);
    expect(Array.from(h.storage.ba360_job_state.clients)).toEqual(["T75282", "TDCLRT"]);
  });
  it("marks auth interruption as stopped and explains it instead of reporting completion", async () => {
    const h = backgroundHarness();
    (h.context as any).fetch.mockResolvedValue({ ok: true });
    vm.runInContext("sleep = async () => {}; fetchContratosCliente = async () => { throw new Error('HTTP 401 Unauthorized'); }; sendContratosResultsWithRetry = async () => true", h.context);
    const result = await vm.runInContext("runContratosLoop({ jobId:'test',clients:['T75282'],appUrl:'https://adm.lexos.com.br',token:'test',index:0,successCount:0,errorCount:0,totalRecords:0,sendFailures:0 })", h.context);
    expect(result).toMatchObject({ success: false, authExpired: true });
    expect(result.error).toContain("API de contratos do Empodera");
    const completion = (h.context as any).fetch.mock.calls.find((c: any[]) => c[0].endsWith('/complete-job'));
    expect(JSON.parse(completion[1].body).aborted).toBe(true);
  });
  it("does not expose the ADM token in the public extension-status message", () => {
    const app = source("app-bridge.js");
    const status = app.slice(app.indexOf('// Listen for extension status check requests'), app.indexOf('// Listen for TOTVS session check requests'));
    expect(status).not.toMatch(/token:\s*result/); expect(status).toContain("version: '5.9.10'");
  });
});
