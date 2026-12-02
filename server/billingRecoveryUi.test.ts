import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import type { BillingImportOverview } from "../shared/billingImport";
import type { BillingImportRecoveryProps } from "../client/src/components/BillingImportRecovery";

// Only read the component under test. Its imports are replaced, never executed:
// no auth, application router, database, environment, browser or real network.
const source = readFileSync(new URL("../client/src/components/BillingImportRecovery.tsx", import.meta.url), "utf8");
const ast = ts.createSourceFile("BillingImportRecovery.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const body = ast.statements.filter(node => !ts.isImportDeclaration(node)).map(node => node.getText(ast)).join("\n");
const executable = ts.transpileModule(body, { compilerOptions: {
  target: ts.ScriptTarget.ES2020,
  module: ts.ModuleKind.CommonJS,
  jsx: ts.JsxEmit.React,
} }).outputText + "\nglobalThis.renderRecovery = BillingImportRecovery;";
const importedNames = ast.statements.filter(ts.isImportDeclaration).flatMap(node => {
  const bindings = node.importClause?.namedBindings;
  return bindings && ts.isNamedImports(bindings) ? bindings.elements.map(entry => entry.name.text) : [];
});

type Element = { type: any; props: any; children: any[] };
type QueryState = {
  data: BillingImportOverview | null | undefined;
  error: Error | null;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  dataUpdatedAt: number;
};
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
  const promise = new Promise<T>(yes => { resolve = yes; });
  return { promise, resolve };
}
function overview(overrides: Partial<BillingImportOverview> = {}): BillingImportOverview {
  return {
    jobId: "job-1", status: "paused", reason: null, resumable: true, canResume: true, stale: false,
    dateFrom: "20260101", dateTo: "20260131", useFallback: true,
    totalClients: 3, successCount: 1, errorCount: 1, pendingCount: 1, totalRecords: 4,
    lastHeartbeatAt: null,
    clients: [
      { code: "CODE01", name: "Cliente confirmado", status: "success", error: null, recordCount: 4, attempts: 1, updatedAt: null },
      { code: "CODE02", name: "Cliente pendente", status: "pending", error: null, recordCount: 0, attempts: 0, updatedAt: null },
      { code: "CODE03", name: "Cliente com falha", status: "error", error: "Falha sintética de coleta", recordCount: 0, attempts: 1, updatedAt: null },
    ],
    ...overrides,
  };
}

/** Executes every real component render, effect and handler with stable hook slots. */
function recoveryHarness(initialQuery: Partial<QueryState> = {}, initialProps: Partial<BillingImportRecoveryProps> = {}) {
  let index = 0;
  let dirty = false;
  let disposed = false;
  const slots: any[] = [];
  let scheduled: (() => void)[] = [];
  const dependenciesChanged = (before?: any[], after?: any[]) =>
    !before || !after || before.length !== after.length || before.some((value, key) => !Object.is(value, after[key]));
  const useState = (initial: any) => {
    const key = index++;
    if (!(key in slots)) {
      const slot: any = { value: typeof initial === "function" ? initial() : initial };
      slot.set = (value: any) => {
        const next = typeof value === "function" ? value(slot.value) : value;
        if (!Object.is(next, slot.value)) dirty = true;
        slot.value = next;
      };
      slots[key] = slot;
    }
    return [slots[key].value, slots[key].set];
  };
  const useRef = (initial: any) => {
    const key = index++;
    if (!(key in slots)) slots[key] = { current: initial };
    return slots[key];
  };
  const useMemo = (factory: () => any, deps: any[]) => {
    const key = index++;
    if (!slots[key] || dependenciesChanged(slots[key].deps, deps)) slots[key] = { deps, value: factory() };
    return slots[key].value;
  };
  const useEffect = (effect: () => any, deps: any[]) => {
    const key = index++;
    if (!slots[key] || dependenciesChanged(slots[key].deps, deps)) {
      const previous = slots[key];
      const next = { deps, cleanup: undefined as any };
      slots[key] = next;
      scheduled.push(() => { previous?.cleanup?.(); next.cleanup = effect(); });
    }
  };
  const props: BillingImportRecoveryProps = {
    jobId: "job-1", isGenerating: false, resumeBusy: false, resumePreparing: false,
    connectionReady: true, connectionMessage: "Verifique conexão TOTVS.",
    onRequestResume: vi.fn(), onVerifyConnection: vi.fn(), onClose: vi.fn(), ...initialProps,
  };
  const query: QueryState = {
    data: undefined, error: null, isLoading: true, isFetching: true, isError: false,
    dataUpdatedAt: 0, ...initialQuery,
  };
  const cancel = vi.fn().mockResolvedValue(undefined);
  const refetch = vi.fn(async () => {
    Object.assign(query, { error: null, isError: false, isLoading: !query.data, isFetching: true });
    dirty = true;
    return { data: query.data };
  });
  const queryCalls: { input: { jobId: string }; options: any }[] = [];
  const utils = { totvs: { importOverview: { cancel, invalidate: vi.fn().mockResolvedValue(undefined) } } };
  const trpc = {
    useUtils: () => utils,
    totvs: { importOverview: { useQuery: (input: { jobId: string }, options: any) => {
      queryCalls.push({ input, options });
      return { ...query, refetch };
    } } },
  };
  const context = vm.createContext({
    ...Object.fromEntries(importedNames.map(name => [name, name])),
    exports: {}, trpc, useState, useRef, useMemo, useEffect,
    useCallback: (callback: any, deps: any[]) => useMemo(() => callback, deps),
    useCanExport: () => true,
    React: { createElement: (type: any, elementProps: any, ...children: any[]): Element =>
      ({ type, props: elementProps || {}, children }) },
    toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
    navigator: { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } },
    Date, setTimeout, clearTimeout, setInterval, clearInterval,
    window: { setTimeout, clearTimeout },
    fetch: () => { throw new Error("Real network forbidden in recovery UI test"); },
  });
  vm.runInContext(executable, context);
  let tree: Element;
  const render = () => {
    if (disposed) throw new Error("Cannot render unmounted fixture");
    let count = 0;
    do {
      if (++count > 30) throw new Error("Recovery effect/render loop detected");
      dirty = false; index = 0; scheduled = [];
      tree = context.renderRecovery(props);
      const effects = scheduled; scheduled = [];
      effects.forEach(effect => effect());
    } while (dirty);
    return tree;
  };
  const button = (label: string | RegExp) => {
    const found = flatten(tree).find(node => node.type === "Button" &&
      (typeof label === "string" ? text(node).trim() === label : label.test(text(node).trim())));
    if (!found) throw new Error(`Button not found: ${label}; ${text(tree)}`);
    return found;
  };
  const click = (label: string | RegExp) => {
    const node = button(label);
    if (node.props.disabled) return;
    const result = node.props.onClick(); render(); return result;
  };
  const invoke = (label: string | RegExp) => { const result = button(label).props.onClick(); render(); return result; };
  const advance = (milliseconds: number) => { vi.advanceTimersByTime(milliseconds); render(); };
  const update = (nextQuery: Partial<QueryState> = {}, nextProps: Partial<BillingImportRecoveryProps> = {}) => {
    Object.assign(query, nextQuery); Object.assign(props, nextProps); render();
  };
  // JSX wraps retryDetails in `void`: drain cross-realm Promise continuations,
  // rather than awaiting the onClick return value (which is undefined).
  const flush = async () => { for (let turn = 0; turn < 12; turn++) await Promise.resolve(); if (!disposed) render(); };
  render();
  return {
    render, button, click, invoke, advance, update, flush, query, props, cancel, refetch,
    queryCalls, get options() { return queryCalls.at(-1)!.options; },
    get tree() { return tree; }, text: () => text(tree),
    get timeoutMs() { return context.exports.BILLING_DETAILS_TIMEOUT_MS; },
    hasSpinner: () => flatten(tree).some(node => node.type === "Loader2" && /animate-spin/.test(node.props.className || "")),
    hasTable: () => flatten(tree).some(node => node.type === "Table"),
    unmount: () => { slots.forEach(slot => slot?.cleanup?.()); disposed = true; },
  };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-02T13:00:00Z")); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });
const settled = { isLoading: false, isFetching: false };
const failure = new Error("Falha sintética ao consultar detalhes");
const unfinishedButton = /^Retomar pendentes e falhos/;
const errorsButton = /^Repetir somente erros/;

function expectRecoveryActions(h: ReturnType<typeof recoveryHarness>) {
  expect(h.button("Tentar novamente").props.disabled).not.toBe(true);
  expect(h.button("Fechar detalhes")).toBeDefined();
}
function expectResumeGuarded(h: ReturnType<typeof recoveryHarness>) {
  for (const label of [unfinishedButton, errorsButton]) {
    expect(h.button(label).props.disabled).toBe(true);
    h.invoke(label); // Handler must also reject calls, not merely disable DOM buttons.
  }
  expect(h.props.onRequestResume).not.toHaveBeenCalled();
}

describe("BillingImportRecovery: real component with isolated hooks", () => {
  it("exports a 20s deadline and opts out of retries with abort-on-unmount", () => {
    const h = recoveryHarness();
    expect(h.timeoutMs).toBe(20_000);
    expect(h.queryCalls.at(-1)!.input).toEqual({ jobId: "job-1" });
    expect(h.options).toMatchObject({ enabled: true, retry: false, trpc: { abortOnUnmount: true } });
    h.update({ ...settled, data: null }, { jobId: "" });
    expect(h.options.enabled).toBe(false);
  });

  it("shows initial loading, then explicit timeout at exactly 20s and cancels current query", () => {
    const h = recoveryHarness();
    expect(h.text()).toContain("Carregando detalhes");
    expect(h.hasSpinner()).toBe(true);
    expect(h.button("Fechar detalhes").props.disabled).toBe(false);
    h.advance(19_999);
    expect(h.hasSpinner()).toBe(true);
    expect(h.cancel).not.toHaveBeenCalled();
    h.advance(1);
    expect(h.hasSpinner()).toBe(false);
    expect(h.text()).toMatch(/demor|tempo|20 segundos|timeout/i);
    expect(h.cancel).toHaveBeenCalledWith({ jobId: "job-1" });
    expect(h.options.enabled).toBe(false);
    expectRecoveryActions(h);
    h.advance(60_000);
    expect(h.cancel).toHaveBeenCalledTimes(1);
    expect(h.refetch).not.toHaveBeenCalled();
    expect(h.props.onRequestResume).not.toHaveBeenCalled();
  });

  it("renders immediate query error without a spinner, even when isLoading remains true", () => {
    const h = recoveryHarness({ error: failure, isError: true, isLoading: true, isFetching: false });
    expect(h.text()).toMatch(/erro|falha|não foi possível/i);
    expect(h.hasSpinner()).toBe(false);
    expectRecoveryActions(h);
    h.advance(60_000);
    expect(h.cancel).not.toHaveBeenCalled();
    expect(h.refetch).not.toHaveBeenCalled();
    h.click("Fechar detalhes");
    expect(h.props.onClose).toHaveBeenCalledOnce();
  });

  it.each(["error", "timeout"] as const)("retry after %s cancels before refetch and starts a fresh 20s deadline", async kind => {
    const h = recoveryHarness(kind === "error" ? { error: failure, isError: true, ...settled } : {});
    if (kind === "timeout") h.advance(20_000);
    h.cancel.mockClear();
    h.click("Tentar novamente"); await h.flush();
    expect(h.cancel).toHaveBeenCalledOnce();
    expect(h.cancel).toHaveBeenCalledWith({ jobId: "job-1" });
    expect(h.refetch).toHaveBeenCalledOnce();
    expect(h.cancel.mock.invocationCallOrder[0]).toBeLessThan(h.refetch.mock.invocationCallOrder[0]);
    expect(h.options.enabled).toBe(true);
    expect(h.hasSpinner()).toBe(true);
    h.advance(19_999);
    expect(h.cancel).toHaveBeenCalledTimes(1);
    h.advance(1);
    expect(h.hasSpinner()).toBe(false);
    expect(h.cancel).toHaveBeenCalledTimes(2);
    expectRecoveryActions(h);
  });

  it.each([null, undefined])("settled data=%s shows unavailable, not a perpetual spinner", data => {
    const h = recoveryHarness({ data, ...settled });
    expect(h.text()).toMatch(/indispon[ií]ve/i);
    expect(h.hasSpinner()).toBe(false);
    expectRecoveryActions(h);
    h.advance(60_000);
    expect(h.cancel).not.toHaveBeenCalled();
  });

  it("does not time out when isLoading is true but there is no active fetch", () => {
    const h = recoveryHarness({ data: undefined, isLoading: true, isFetching: false });
    expect(h.text()).toMatch(/indispon[ií]ve/i);
    expect(h.hasSpinner()).toBe(false);
    h.advance(60_000);
    expect(h.cancel).not.toHaveBeenCalled();
  });

  it("data arriving before the deadline clears its timer and preserves table during refetch", () => {
    const h = recoveryHarness();
    h.advance(19_000);
    h.update({ data: overview(), ...settled });
    expect(h.hasTable()).toBe(true);
    h.update({ isFetching: true });
    h.advance(40_000);
    expect(h.hasTable()).toBe(true);
    expect(h.text()).toContain("CODE02");
    expect(h.cancel).not.toHaveBeenCalled();
    expect(h.options.enabled).toBe(true);
  });

  it("jobId switch ignores foreign data and fences the previous deadline", () => {
    const h = recoveryHarness();
    h.advance(15_000);
    h.update({ data: overview() }, { jobId: "job-2" });
    expect(h.hasTable()).toBe(false);
    expect(h.text()).not.toContain("CODE02");
    expect(h.hasSpinner()).toBe(true);
    h.advance(5_000);
    expect(h.hasSpinner()).toBe(true);
    expect(h.cancel).not.toHaveBeenCalled();
    h.advance(14_999);
    expect(h.hasSpinner()).toBe(true);
    h.advance(1);
    expect(h.hasSpinner()).toBe(false);
    expect(h.cancel).toHaveBeenCalledWith({ jobId: "job-2" });
    expect(h.cancel).not.toHaveBeenCalledWith({ jobId: "job-1" });
    expect(h.props.onRequestResume).not.toHaveBeenCalled();
  });

  it("jobId switch resets timeout and lets the new job load independently", () => {
    const h = recoveryHarness();
    h.advance(20_000);
    expect(h.options.enabled).toBe(false);
    h.update({ data: undefined, error: null, isError: false }, { jobId: "job-2" });
    expect(h.options.enabled).toBe(true);
    expect(h.hasSpinner()).toBe(true);
    h.advance(19_999);
    expect(h.cancel).toHaveBeenCalledTimes(1);
    h.update({ data: overview({ jobId: "job-2" }), ...settled });
    h.advance(1);
    expect(h.hasTable()).toBe(true);
    expect(h.cancel).toHaveBeenCalledTimes(1);
    h.click(unfinishedButton);
    expect(h.props.onRequestResume).toHaveBeenCalledWith("job-2", "unfinished");
  });

  it("ignores settled details for a different job instead of exposing resume or table", () => {
    const h = recoveryHarness({ data: overview({ jobId: "foreign-job" }), ...settled });
    expect(h.hasTable()).toBe(false);
    expect(h.text()).not.toContain("CODE02");
    expect(h.text()).toMatch(/indispon[ií]ve/i);
    expect(h.props.onRequestResume).not.toHaveBeenCalled();
  });

  it.each(["completed", "completed_with_errors", "paused", "stopped"])("status=%s stops polling", status => {
    const data = overview({ status });
    const h = recoveryHarness({ data, ...settled });
    expect(h.options.refetchInterval({ state: { data } })).toBe(false);
    expect(h.options.refetchInterval({ state: { data: null } })).toBe(false);
    expect(h.options.refetchInterval({ state: {} })).toBe(false);
    expect(h.hasTable()).toBe(true);
  });

  it("running polls every 2s, then stops as soon as the job completes", () => {
    const data = overview({ status: "running" });
    const h = recoveryHarness({ data, ...settled });
    expect(h.options.refetchInterval({ state: { data } })).toBe(2000);
    expect(h.options.refetchInterval({ state: { data: { ...data, jobId: "foreign-job" } } })).toBe(false);
    expect(h.options.refetchInterval({ state: { data, error: failure } })).toBe(false);
    expect(h.options.refetchIntervalInBackground).toBe(false);
    expect(h.text()).toContain("Acompanhando atualizações a cada 2 segundos");
    expectResumeGuarded(h);
    const completed = overview({ status: "completed", pendingCount: 0, errorCount: 0 });
    h.update({ data: completed });
    expect(h.options.refetchInterval({ state: { data: completed } })).toBe(false);
  });

  it("cached running data survives a query error with warning and resume disabled", () => {
    const data = overview({ status: "running", stale: true });
    const h = recoveryHarness({ data, ...settled });
    expect(h.button(unfinishedButton).props.disabled).toBe(false);
    h.update({ error: failure, isError: true });
    expect(h.hasTable()).toBe(true);
    expect(h.text()).toContain("CODE02");
    expect(h.text()).toContain("CODE03");
    expect(h.text()).toContain("Falha sintética de coleta");
    expect(h.text()).toMatch(/erro|falha|não foi possível/i);
    expect(flatten(h.tree).some(node => node.props.role === "alert" && /última consulta confirmada/.test(text(node)))).toBe(true);
    expect(h.options.refetchInterval({ state: { data, error: failure } })).toBe(false);
    expectRecoveryActions(h);
    expectResumeGuarded(h);
    h.advance(60_000);
    expect(h.cancel).not.toHaveBeenCalled();
  });

  it("cached paused details with a refetch error cannot resume through either real handler", () => {
    const h = recoveryHarness({ data: overview(), error: failure, isError: true, ...settled });
    expect(h.hasTable()).toBe(true);
    expectResumeGuarded(h);
  });

  it("late data after timeout remains visible but cannot reopen resume until retry", async () => {
    const h = recoveryHarness();
    h.advance(20_000);
    h.update({ data: overview(), ...settled });
    expect(h.hasTable()).toBe(true);
    expect(h.text()).toContain("CODE02");
    expect(h.options.enabled).toBe(false);
    expect(h.options.refetchInterval({ state: { data: overview({ status: "running" }) } })).toBe(false);
    expectRecoveryActions(h);
    expectResumeGuarded(h);
    h.click("Tentar novamente"); await h.flush();
    expectResumeGuarded(h);
    h.update(settled);
    expect(h.options.enabled).toBe(true);
    expect(h.button(unfinishedButton).props.disabled).toBe(false);
    h.click(unfinishedButton);
    expect(h.props.onRequestResume).toHaveBeenCalledWith("job-1", "unfinished");
  });

  it("healthy paused details dispatch the correct selective modes", () => {
    const h = recoveryHarness({ data: overview(), ...settled });
    h.click(unfinishedButton); h.click(errorsButton);
    expect(h.props.onRequestResume).toHaveBeenNthCalledWith(1, "job-1", "unfinished");
    expect(h.props.onRequestResume).toHaveBeenNthCalledWith(2, "job-1", "errors");
  });

  it.each(["isGenerating", "resumeBusy", "resumePreparing"] as const)("close is disabled while %s across loading, unavailable, error, details and timeout", busyProp => {
    const cases: Partial<QueryState>[] = [
      {}, { data: null, ...settled }, { error: failure, isError: true, ...settled },
      { data: overview(), ...settled },
    ];
    for (const state of cases) {
      const h = recoveryHarness(state, { [busyProp]: true });
      expect(h.button("Fechar detalhes").props.disabled).toBe(true);
      h.click("Fechar detalhes");
      h.invoke("Fechar detalhes");
      expect(h.props.onClose).not.toHaveBeenCalled();
      h.update({}, { [busyProp]: false });
      expect(h.button("Fechar detalhes").props.disabled).toBe(false);
      h.click("Fechar detalhes");
      expect(h.props.onClose).toHaveBeenCalledOnce();
      h.unmount();
    }
    const timed = recoveryHarness({}, { [busyProp]: true });
    timed.advance(20_000);
    expect(timed.button("Fechar detalhes").props.disabled).toBe(true);
    timed.update({}, { [busyProp]: false });
    timed.click("Fechar detalhes");
    expect(timed.props.onClose).toHaveBeenCalledOnce();
  });

  it("unmount clears the initial deadline without late query cancellation", () => {
    const h = recoveryHarness();
    h.advance(19_000); h.unmount();
    vi.advanceTimersByTime(60_000);
    expect(h.cancel).not.toHaveBeenCalled();
    expect(h.props.onClose).not.toHaveBeenCalled();
  });

  it("pending retry cancellation cannot refetch after unmount", async () => {
    const h = recoveryHarness({ error: failure, isError: true, ...settled });
    const cancellation = deferred<void>();
    h.cancel.mockReturnValueOnce(cancellation.promise);
    h.click("Tentar novamente");
    await h.flush();
    expect(h.refetch).not.toHaveBeenCalled();
    h.unmount();
    cancellation.resolve(undefined);
    await h.flush();
    expect(h.cancel).toHaveBeenCalledWith({ jobId: "job-1" });
    expect(h.refetch).not.toHaveBeenCalled();
    expect(h.props.onRequestResume).not.toHaveBeenCalled();
  });
});
