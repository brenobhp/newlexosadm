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
function pageHarness(bodyPresent = false) {
  const listeners = new Map<string, Set<(event: any) => void>>();
  const domListeners = new Map<string, () => void>();
  const document: any = {
    body: bodyPresent ? { appendChild: vi.fn() } : null,
    getElementById: () => null,
    createElement: () => ({ style: {} }),
    addEventListener: (type: string, fn: () => void) => domListeners.set(type, fn),
  };
  class XHR {
    open = function() {};
    setRequestHeader = function() {};
    send = function() {};
  }
  // Real prototype methods are needed for the monkey patches.
  XHR.prototype.open = function() {};
  XHR.prototype.setRequestHeader = function() {};
  XHR.prototype.send = function() {};
  const originalFetch = vi.fn().mockResolvedValue({ ok: true, status: 200, statusText: "OK", text: async () => "{}" });
  const window: any = {
    location: { href: `${EMPODERA}/customers` }, fetch: originalFetch,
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
  return { window, context, document, domListeners, originalFetch, events, loadBridge, dispatch, XHR };
}
function backgroundHarness({ stored = {}, tabs = [{ id: 7, url: `${EMPODERA}/customers`, active: true }],
  response = { received: true, hasAuth: true, hasToken: true, authorization: "[REMOVIDO:CREDENCIAL]", token: "test-token" },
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
        if (delayRestore && keys.includes("ba360_empodera_headers")) restore = () => cb(result);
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
    setTimeout, clearTimeout, setInterval, clearInterval, URL, AbortController, fetch: vi.fn() });
  vm.runInContext(source("background.js"), context);
  const listener = runtime.onMessage.addListener.mock.calls[0][0];
  const message = (data: any, sender: any = {}) => new Promise<any>(resolve => listener(data, sender, resolve));
  const recover = () => vm.runInContext("recoverEmpoderaAuth()", context) as Promise<any>;
  return { context, chrome, storage, sent, recover, message, restore: () => restore?.() };
}

describe("Empodera extension auth v5.9.6", () => {
  it("injects both Empodera scripts before the SPA starts, without broader permissions", () => {
    const manifest = JSON.parse(source("manifest.json"));
    expect(manifest.version).toBe("5.9.6");
    for (const script of manifest.content_scripts.filter((s: any) => s.matches.includes(`${EMPODERA}/*`))) {
      expect(script.run_at).toBe("document_start");
    }
    expect(manifest.permissions).not.toContain("webRequest");
  });
  it("does not need document.body to capture the initial Request headers", async () => {
    const h = pageHarness();
    expect(h.loadBridge).not.toThrow();
    await h.window.fetch(new Request(API, { headers: { Authorization: "[REMOVIDO:CREDENCIAL]", Token: "token-a" } }));
    expect(h.events.at(-1)).toEqual({ authorization: "[REMOVIDO:CREDENCIAL]", token: "token-a" });
    expect(h.document.body).toBeNull();
    h.document.body = { appendChild: vi.fn() };
    h.domListeners.get("DOMContentLoaded")!();
    expect(h.document.body.appendChild).toHaveBeenCalledOnce();
  });
  it("respects init.headers overriding Request.headers", async () => {
    const h = pageHarness(); h.loadBridge();
    await h.window.fetch(new Request(API, { headers: { Authorization: "[REMOVIDO:CREDENCIAL]" } }), {
      headers: new Headers({ authorization: "[REMOVIDO:CREDENCIAL]", "x-access-token": "[REMOVIDO:CREDENCIAL]" }),
    });
    expect(h.events.at(-1)).toEqual({ authorization: "[REMOVIDO:CREDENCIAL]", token: "token-b" });
  });
  it("captures XHR headers case-insensitively", () => {
    const h = pageHarness(); h.loadBridge();
    const xhr: any = Object.create(h.XHR.prototype);
    xhr.open("GET", API); xhr.setRequestHeader("AUTHORIZATION", "Bearer xhr");
    xhr.setRequestHeader("X-Token", "xhr-token"); xhr.send();
    expect(h.events.at(-1)).toEqual({ authorization: "[REMOVIDO:CREDENCIAL]", token: "xhr-token" });
  });
  it("replays captured headers after a missed notification or reinjection", async () => {
    const h = pageHarness(); h.loadBridge();
    await h.window.fetch(API, { headers: { Authorization: "[REMOVIDO:CREDENCIAL]" } });
    const before = h.events.length;
    h.dispatch("__BA360_EMPODERA_GET_STATUS__"); h.loadBridge();
    expect(h.events.length).toBe(before + 2);
    expect(h.events.at(-1).authorization).toBe("Bearer recovered");
  });
  it("does not capture foreign credentials or forward Empodera headers to another origin", async () => {
    const h = pageHarness(); h.loadBridge();
    await h.window.fetch("https://other.example/api/test", { headers: { Authorization: "[REMOVIDO:CREDENCIAL]" } });
    expect(h.events).toHaveLength(0);
    const count = h.originalFetch.mock.calls.length;
    h.dispatch("__BA360_EMPODERA_FETCH__", { id: "x", url: "https://other.example/api/test" });
    await Promise.resolve();
    expect(h.originalFetch).toHaveBeenCalledTimes(count);
  });
  it("queries live headers instead of trusting empty worker memory", async () => {
    const h = backgroundHarness();
    const status = await h.message({ type: "BA360_CHECK_EMPODERA_AUTH" });
    expect(status.hasAuth).toBe(true); expect(status.hasTab).toBe(true);
    expect(h.sent[0].msg.type).toBe("EMPODERA_CHECK_AUTH");
    expect(h.storage.ba360_empodera_headers.authorization).toBe("Bearer test-auth");
    expect(status).not.toHaveProperty("authorization"); expect(status).not.toHaveProperty("token");
  });
  it("awaits storage restoration and preserves a newer capture received during startup", async () => {
    const h = backgroundHarness({ stored: { ba360_empodera_headers: { authorization: "[REMOVIDO:CREDENCIAL]" } }, delayRestore: true });
    const pending = h.recover();
    expect(h.sent).toHaveLength(0);
    await h.message({ type: "EMPODERA_STORE_HEADERS", authorization: "[REMOVIDO:CREDENCIAL]" }, { tab: { id: 7, url: API } });
    h.restore();
    expect(vm.runInContext("empoderaAuthHeaders.authorization", h.context)).toBe("fresh");
    expect((await pending).hasAuth).toBe(true);
    expect(h.storage.ba360_empodera_headers.authorization).toBe("Bearer test-auth");
  });
  it("replaces an obsolete tab ID with a valid Empodera tab", async () => {
    const h = backgroundHarness({ stored: { ba360_empodera_tab: 999 } });
    expect((await h.recover()).hasAuth).toBe(true);
    expect(h.storage.ba360_empodera_tab).toBe(7);
    expect(h.sent[0].id).toBe(7);
  });
  it("reinjects both scripts when the content receiver was lost", async () => {
    const h = backgroundHarness({ missingReceiver: true });
    expect((await h.recover()).hasAuth).toBe(true);
    expect(h.chrome.scripting.executeScript).toHaveBeenCalledTimes(2);
    expect(h.sent).toHaveLength(2);
  });
  it("does not label stale persisted headers as captured when the live page has none", async () => {
    const h = backgroundHarness({ stored: { ba360_empodera_headers: { authorization: "[REMOVIDO:CREDENCIAL]" } },
      response: { received: true, hasAuth: false, hasToken: false, authorization: null, token: null } });
    const status = await h.recover();
    expect(status.hasAuth).toBe(false); expect(status.error).toContain("F5");
  });
  it("does not claim authentication without an open Empodera tab", async () => {
    const h = backgroundHarness({ tabs: [], stored: { ba360_empodera_headers: { authorization: "[REMOVIDO:CREDENCIAL]" } } });
    const status = await h.recover(); expect(status.hasAuth).toBe(false); expect(status.hasTab).toBe(false);
  });
  it("rejects header updates sent from non-Empodera pages", async () => {
    const h = backgroundHarness();
    expect((await h.message({ type: "EMPODERA_STORE_HEADERS", authorization: "[REMOVIDO:CREDENCIAL]" },
      { tab: { id: 9, url: "https://adm.lexos.com.br/contratos" } })).success).toBe(false);
    expect(h.storage.ba360_empodera_headers).toBeUndefined();
  });
  it("relays a live auth snapshot from MAIN world to the worker", async () => {
    const h = pageHarness(); h.loadBridge();
    await h.window.fetch(API, { headers: { authorization: "[REMOVIDO:CREDENCIAL]", token: "relay-token" } });
    let listener: any;
    const chrome = { runtime: { sendMessage: vi.fn().mockResolvedValue({ success: true }),
      onMessage: { addListener: (fn: any) => { listener = fn; } } } };
    (h.context as any).chrome = chrome;
    vm.runInContext(source("empodera-content.js"), h.context);
    const response = await new Promise<any>(resolve => listener({ type: "EMPODERA_CHECK_AUTH" }, {}, resolve));
    expect(response).toMatchObject({ hasAuth: true, authorization: "[REMOVIDO:CREDENCIAL]", token: "relay-token" });
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "EMPODERA_STORE_HEADERS" }));
  });
  it("starts the client import only after recovering live authentication", async () => {
    const h = backgroundHarness({ stored: { ba360_token: "app-token", ba360_app_url: "https://adm.lexos.com.br" } });
    vm.runInContext("startClientesJob = async () => ({ success: true, jobId: 'test-job' })", h.context);
    const result = await h.message({ type: "BA360_START_CLIENTES" });
    expect(result).toEqual({ success: true, jobId: "test-job" });
    expect(h.sent[0].msg.type).toBe("EMPODERA_CHECK_AUTH");
  });
  it("does not start a client import when the live page has no captured authentication", async () => {
    const h = backgroundHarness({ stored: { ba360_token: "app-token", ba360_app_url: "https://adm.lexos.com.br" },
      response: { received: true, hasAuth: false, authorization: null } });
    (h.context as any).startSpy = vi.fn();
    vm.runInContext("startClientesJob = startSpy", h.context);
    const result = await h.message({ type: "BA360_START_CLIENTES" });
    expect(result.success).toBe(false); expect(result.error).toContain("F5");
    expect((h.context as any).startSpy).not.toHaveBeenCalled();
  });
});
