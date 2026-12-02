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
function recoveryHarness(initialQuery: Partial<QueryState> = {}, initialProps: Partial<BillingImportRecoveryProps> = {}, canExport = true) {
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
    useCanExport: () => canExport,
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
    clipboard: context.navigator.clipboard.writeText,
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
  it("polls download cooldown only while latest pause explicitly permits automatic resume", () => {
    const data = overview({ status: "paused", reason: "totvs_download_network", pauseHistory: [
      { id: "cooldown", source: "totvs_download_network", message: "Aguardando rede", at: 10, autoResume: true, nextRetryAt: 30000 },
    ] });
    const h = recoveryHarness({ data, ...settled });
    const interval = () => h.options.refetchInterval({ state: { data: h.query.data, error: h.query.error } });
    expect(interval()).toBe(2000);
    h.update({ data: { ...data, pauseHistory: [{ ...data.pauseHistory![0], autoResume: false }] } });
    expect(interval()).toBe(false);
    h.update({ data: { ...data, reason: "manual" } });
    expect(interval()).toBe(false);
    h.update({ data, error: failure, isError: true });
    expect(interval()).toBe(false);
    h.update({ data: { ...data, jobId: "foreign" }, error: null, isError: false });
    expect(interval()).toBe(false);
  });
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

  it("shows advancing activity while financial counters and heartbeat remain unchanged", () => {
    const at = Date.now() - 10_000;
    const activity: NonNullable<BillingImportOverview["activity"]> = {
      currentClient: "CODE03", phase: "retry_errors", queueIndex: 0, queueTotal: 2,
      reprocessedFailures: 0, totalFailures: 1, cycle: 1, updatedAt: at,
    };
    const data = overview({ status: "running", activity, lastHeartbeatAt: at - 5_000 });
    const h = recoveryHarness({ data, ...settled });
    const panel = () => flatten(h.tree).find(node => node.props["aria-label"] === "Atividade da importação")!;
    expect(text(panel())).toContain("Cliente atualCODE03 · Cliente com falha");
    expect(text(panel())).toContain("Fila 0 de 2");
    expect(text(panel())).toContain("Reprocessando falhas 0 de 1");
    expect(text(panel())).toContain("Ciclo 1");
    expect(text(panel())).toContain(new Date(at).toLocaleString("pt-BR"));
    const counters = flatten(h.tree).find(node => node.props.className === "grid grid-cols-2 gap-2 sm:grid-cols-4")!;
    const originalCounters = text(counters);
    h.update({ data: { ...data, activity: { ...activity, currentClient: "CODE02", queueIndex: 1,
      reprocessedFailures: 1, cycle: 2, updatedAt: at + 5_000 } } });
    expect(text(panel())).toContain("Cliente atualCODE02 · Cliente pendente");
    expect(text(panel())).toContain("Fila 1 de 2");
    expect(text(panel())).toContain("Reprocessando falhas 1 de 1");
    expect(text(panel())).toContain("Ciclo 2");
    expect(text(panel())).toContain(new Date(at + 5_000).toLocaleString("pt-BR"));
    expect(text(panel())).toContain("a fila pode avançar sem alterar confirmados");
    expect(text(flatten(h.tree).find(node => node.props.className === counters.props.className))).toBe(originalCounters);
    expect(flatten(h.tree).some(node => node.props.role === "progressbar")).toBe(false);
    expect(h.options.refetchInterval({ state: { data: h.query.data } })).toBe(2000);
  });

  it("stale running snapshot labels activity and status as historical even without a query error", () => {
    const data = overview({ status: "running", stale: true, lastHeartbeatAt: Date.now() - 60_000,
      activity: { currentClient: "CODE03", phase: "retry_network", queueIndex: 1, queueTotal: 2,
        reprocessedFailures: 1, totalFailures: 1, cycle: 2, updatedAt: Date.now() - 90_000 } });
    const h = recoveryHarness({ data, ...settled });
    expect(h.text()).toContain("Em andamento na última consulta");
    expect(h.text()).toContain("Cliente atual na última consulta");
    expect(h.text()).toContain("Última atividade informada:");
    expect(h.text()).toContain("sem confirmação de atividade atual");
    expect(h.text()).not.toContain("Heartbeat ativo");
  });

  it.each([undefined, null])("old overview activity=%s never treats heartbeat as client activity", activity => {
    const heartbeat = Date.now() - 2_000;
    const h = recoveryHarness({ data: overview({ status: "running", activity, lastHeartbeatAt: heartbeat }), ...settled });
    const panel = flatten(h.tree).find(node => node.props["aria-label"] === "Atividade da importação")!;
    expect(text(panel)).toContain("Heartbeat ativo; atividade por cliente indisponível");
    expect(text(panel)).toContain("v5.9.12 ou anterior");
    expect(text(panel)).toContain("apenas pelo heartbeat");
    expect(text(panel)).not.toContain("Cliente atualCODE");
    expect(text(panel)).not.toContain("Fila ");
    h.update({ data: { ...h.query.data!, lastHeartbeatAt: heartbeat + 1_000 } });
    expect(h.text()).toContain("atividade por cliente indisponível");
    expect(h.text()).not.toContain("Última atividade real");
    h.update({ error: failure, isError: true });
    expect(h.text()).not.toContain("Heartbeat ativo");
    expect(h.text()).not.toContain("Acompanhando atualizações a cada 2 segundos");
    expectResumeGuarded(h);
  });

  it("preserves ordered local pause history after resume without turning past cooldown into a current pause", () => {
    const firstAt = Date.now() - 120_000;
    const secondAt = Date.now() - 60_000;
    const pauseHistory: NonNullable<BillingImportOverview["pauseHistory"]> = [
      { id: "first", source: "totvs_session", message: "Login expirou na primeira execução.", at: firstAt, runId: "run-old", autoResume: false },
      { id: "second", source: "totvs_download_network", message: "Rajada de falhas de download.", at: secondAt, runId: "run-new", autoResume: true, nextRetryAt: secondAt + 30_000, clientCode: "CODE03" },
    ];
    const activity: NonNullable<BillingImportOverview["activity"]> = { currentClient: null, phase: "paused", queueIndex: 1,
      queueTotal: 2, reprocessedFailures: 1, totalFailures: 1, cycle: 2, updatedAt: secondAt };
    const data = overview({ reason: null, activity, pauseHistory });
    const h = recoveryHarness({ data, ...settled });
    expect(h.text()).toContain("Coleta pausada: Falhas de rede no download TOTVS");
    expect(h.text()).toContain("intervalo de espera (cooldown)");
    expect(h.text()).toContain(`Horário previsto: ${new Date(secondAt + 30_000).toLocaleString("pt-BR")}`);
    expect(h.text()).toContain("aguardando confirmação da retomada");
    const history = () => flatten(h.tree).find(node => node.type === "details" && text(node).startsWith("Histórico de pausas"))!;
    expect(history().props.open).toBeUndefined();
    const pausedHistoryText = text(history());
    expect(pausedHistoryText.indexOf("Rajada de falhas")).toBeLessThan(pausedHistoryText.indexOf("Login expirou"));
    expect(pausedHistoryText).toContain(new Date(firstAt).toLocaleString("pt-BR"));
    expect(pausedHistoryText).toContain("Sessão TOTVS expirada");
    expect(pausedHistoryText).toContain("Cliente: CODE03");
    h.update({ data: { ...data, status: "running", reason: null, activity: { ...activity, phase: "pending", currentClient: "CODE02", updatedAt: Date.now() } } });
    expect(text(history())).toBe(pausedHistoryText);
    expect(h.text()).not.toContain("Coleta pausada:");
    expect(h.text()).not.toContain("intervalo de espera (cooldown)");
    expect(pauseHistory.map(pause => pause.id)).toEqual(["first", "second"]);
    expect(h.props.onRequestResume).not.toHaveBeenCalled();
    expect(h.refetch).not.toHaveBeenCalled();
  });

  it("missing old pause metadata stays unknown instead of reconstructing dates or reasons", () => {
    const h = recoveryHarness({ data: overview({ reason: null, pauseHistory: undefined, lastHeartbeatAt: Date.now() }), ...settled });
    expect(h.text()).toContain("Motivo não registrado para esta pausa");
    expect(h.text()).toContain("Histórico de pausas (0)");
    expect(h.text()).toContain("motivos anteriores não foram reconstruídos");
    expect(h.text()).not.toContain("Sessão TOTVS expirada");
    expect(h.text()).not.toContain("01/01/1970");
  });

  it.each(["network", "timeout"] as const)("%s diagnostics remain readable, expandable and preserved in failed cached details", errorKind => {
    const at = Date.now() - 12_000;
    const data = overview({ status: "running", lastHeartbeatAt: Date.now(),
      activity: { currentClient: "CODE03", phase: "retry_network", queueIndex: 1, queueTotal: 2,
        reprocessedFailures: 1, totalFailures: 1, cycle: 2, updatedAt: at },
    });
    data.clients[2] = { ...data.clients[2], errorKind, diagnostics: [
      { name: errorKind === "timeout" ? "TimeoutError" : "TypeError", message: "Falha ao baixar resposta: conexão interrompida.",
        stage: "download", transportStage: "response_body", attempt: 3, elapsedMs: 23_456, at, status: 503 },
    ] };
    const h = recoveryHarness({ data, dataUpdatedAt: at + 1_000, ...settled });
    const diagnostic = () => flatten(h.tree).find(node => node.type === "details" && text(node).startsWith("Diagnóstico"))!;
    expect(diagnostic().props.open).toBeUndefined();
    expect(text(diagnostic())).toContain(errorKind === "timeout" ? "Diagnóstico de timeout" : "Diagnóstico de rede");
    expect(text(diagnostic())).toContain("Nome:");
    expect(text(diagnostic())).toContain("Mensagem: Falha ao baixar resposta: conexão interrompida.");
    expect(text(diagnostic())).toContain("Etapa: download");
    expect(text(diagnostic())).toContain("Etapa de transporte: response_body");
    expect(text(diagnostic())).toContain("Tentativa: 3");
    expect(text(diagnostic())).toContain(`${(23_456).toLocaleString("pt-BR")} ms`);
    expect(text(diagnostic())).toContain("Status HTTP: 503");
    expect(text(diagnostic())).toContain(new Date(at).toLocaleString("pt-BR"));
    const savedDiagnostic = text(diagnostic());
    h.update({ error: failure, isError: true });
    expect(text(diagnostic())).toBe(savedDiagnostic);
    expect(h.text()).toContain("Falha sintética de coleta");
    expect(h.text()).toContain(`última consulta confirmada (${new Date(at + 1_000).toLocaleString("pt-BR")})`);
    expect(h.text()).toContain("Em andamento na última consulta");
    expect(h.text()).toContain("Última atividade informada:");
    expect(h.text()).toContain("Cliente atual na última consulta");
    expect(h.text()).toContain("Não é possível confirmar se a coleta está em execução");
    expect(h.text()).not.toContain("Acompanhando atualizações a cada 2 segundos");
    expect(h.text()).not.toContain("A importação ainda está ativa");
    expectResumeGuarded(h);
  });

  it("redacts credentials from diagnostic fields without hiding useful transport details", () => {
    const data = overview();
    data.clients[2].diagnostics = [{ name: "TypeError", stage: "download", attempt: 1, elapsedMs: 90,
      message: "Failed to fetch https://[REMOVIDO:CREDENCIAL]@totvs.test/download Bearer bearer-secret\nCookie: SID=cookie-secret\ntoken=token-secret\nError: reset",
      transportStage: 'response_body {"Cookie":"json-cookie-secret"}', at: Date.now() }];
    const h = recoveryHarness({ data, ...settled });
    expect(h.text()).toContain("Failed to fetch");
    expect(h.text()).toContain("totvs.test/download");
    expect(h.text()).toContain("Error: reset");
    expect(h.text()).toContain("[oculto]");
    for (const secret of ["user:secret", "query-secret", "bearer-secret", "cookie-secret", "token-secret", "json-cookie-secret"])
      expect(h.text()).not.toContain(secret);
  });

  it("viewer still sees activity and diagnostics but has no export or resume action", () => {
    const data = overview({ canResume: false, activity: { currentClient: "CODE03", phase: "retry_errors", queueIndex: 1,
      queueTotal: 2, reprocessedFailures: 1, totalFailures: 1, cycle: 1, updatedAt: Date.now() } });
    data.clients[2].diagnostics = [{ name: "TypeError", message: "Failed to fetch", stage: "download", attempt: 1, elapsedMs: 90 }];
    const h = recoveryHarness({ data, ...settled }, {}, false);
    expect(h.text()).toContain("Atividade real da coleta");
    expect(h.text()).toContain("Diagnóstico técnico");
    expect(h.text()).not.toContain("Copiar códigos");
    expect(h.text()).not.toContain("Verificar conexão");
    expectResumeGuarded(h);
    expect(h.clipboard).not.toHaveBeenCalled();
    h.click("Fechar detalhes");
    expect(h.props.onClose).toHaveBeenCalledOnce();
  });

  it("copy keeps the existing code/error export and does not append diagnostics", async () => {
    const data = overview();
    data.clients[2].diagnostics = [{ name: "TypeError", message: "Detail not exported", stage: "download", attempt: 1, elapsedMs: 90 }];
    const h = recoveryHarness({ data, ...settled });
    h.click("Copiar códigos"); await h.flush();
    expect(h.clipboard).toHaveBeenCalledWith("CÓDIGO\tERRO\nCODE02\t\nCODE03\tFalha sintética de coleta");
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
