import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import {
  buildOrderPackagePreview,
  MAX_PACKAGE_IMPORT_ROWS,
  parseOrderPackageImport,
  type OrderPackagePreview,
  type OrderPackageRecord,
} from "../shared/orderPackages";
import * as packageHelpers from "../client/src/lib/orderPackages";

// Execute real component bodies, hooks and handlers. All component imports are
// replaced before evaluation: no router, auth, DB, DOM or network is loaded.
function compile(name: "OrganizationOrderPackages" | "OrderPackagesImportTab") {
  const source = readFileSync(
    new URL(`../client/src/components/${name}.tsx`, import.meta.url),
    "utf8"
  );
  const ast = ts.createSourceFile(
    `${name}.tsx`,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const imports = ast.statements
    .filter(ts.isImportDeclaration)
    .flatMap(node => {
      const bindings = node.importClause?.namedBindings;
      return bindings && ts.isNamedImports(bindings)
        ? bindings.elements.map(entry => entry.name.text)
        : [];
    });
  const body = ast.statements
    .filter(node => !ts.isImportDeclaration(node))
    .map(node => node.getText(ast))
    .join("\n");
  const executable =
    ts.transpileModule(body, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React,
      },
    }).outputText + `\nglobalThis.renderComponent = ${name};`;
  return { imports, executable };
}
const components = {
  OrganizationOrderPackages: compile("OrganizationOrderPackages"),
  OrderPackagesImportTab: compile("OrderPackagesImportTab"),
};

type Element = { type: string; props: Record<string, any>; children: any[] };
function flatten(tree: any): Element[] {
  if (!tree || typeof tree !== "object") return [];
  if (Array.isArray(tree)) return tree.flatMap(flatten);
  // Mock the Dialog visibility boundary, not the component's state or handlers.
  if (tree.type === "Dialog" && !tree.props.open) return [tree];
  return [tree, ...(tree.children || []).flatMap(flatten)];
}
function text(tree: any): string {
  if (tree == null || typeof tree === "boolean") return "";
  if (typeof tree !== "object") return String(tree);
  if (tree.type === "Dialog" && !tree.props.open) return "";
  return (Array.isArray(tree) ? tree : tree.children || []).map(text).join("");
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(yes => {
    resolve = yes;
  });
  return { promise, resolve };
}
function record(
  overrides: Partial<OrderPackageRecord> = {}
): OrderPackageRecord {
  return {
    id: 9,
    organizacaoId: "org-1",
    orders: 1000,
    previousOrders: 0,
    fullOrders: null,
    previousFullOrders: null,
    actorUserId: 5,
    actorName: "Responsável",
    actorEmail: null,
    source: "manual",
    createdAt: 1796730000000,
    ...overrides,
  };
}
const mixedText = [
  "\torg-1\t2000",
  "\torg-new\t0",
  "\torg-1\t2000",
  "\torg-unchanged\t500",
  "\torg-missing\t600",
].join("\n");
function previewFixture(input = mixedText): OrderPackagePreview {
  return buildOrderPackagePreview(
    parseOrderPackageImport(input),
    [
      {
        organizacaoId: "org-1",
        codigoT: "T1",
        organizationName: "Organização atual",
      },
      {
        organizacaoId: "org-new",
        codigoT: "T2",
        organizationName: "Organização nova",
      },
      {
        organizacaoId: "org-unchanged",
        codigoT: "T3",
        organizationName: "Organização inalterada",
      },
    ],
    new Map([
      ["org-1", record({ fullOrders: 800 })],
      [
        "org-unchanged",
        record({ id: 12, organizacaoId: "org-unchanged", orders: 500 }),
      ],
    ])
  );
}

function harness(
  name: keyof typeof components,
  initialRole = "contract_admin"
) {
  let index = 0;
  let dirty = false;
  let role = initialRole;
  const slots: any[] = [];
  const changed = (before: any[] | undefined, after: any[] | undefined) =>
    !before ||
    !after ||
    before.length !== after.length ||
    before.some((value, key) => !Object.is(value, after[key]));
  const useState = (initial: any) => {
    const key = index++;
    if (!(key in slots)) {
      const slot: any = {
        value: typeof initial === "function" ? initial() : initial,
      };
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
    if (!slots[key] || changed(slots[key].deps, deps))
      slots[key] = { deps, value: factory() };
    return slots[key].value;
  };
  const current = {
    data: record() as OrderPackageRecord | null,
    isPending: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(async () => ({
      data: current.data,
      isError: current.isError,
    })),
  };
  const history = {
    data: { items: [record()], nextCursor: null as number | null },
    isPending: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(async () => ({
      data: history.data,
      isError: history.isError,
    })),
  };
  function mutation() {
    let generation = 0;
    let callbacks: any = {};
    const state = {
      isPending: false,
      isError: false,
      error: null as Error | null,
      data: undefined as any,
    };
    const response = vi
      .fn<(input: any) => Promise<any>>()
      .mockResolvedValue(undefined);
    const reset = vi.fn(() => {
      generation++;
      Object.assign(state, {
        isPending: false,
        isError: false,
        error: null,
        data: undefined,
      });
      dirty = true;
    });
    const begin = () => {
      Object.assign(state, { isPending: true, isError: false, error: null });
      dirty = true;
    };
    const succeed = (data: any) => {
      Object.assign(state, {
        isPending: false,
        isError: false,
        error: null,
        data,
      });
      callbacks.onSuccess?.(data);
      dirty = true;
    };
    const fail = (error: Error) => {
      Object.assign(state, { isPending: false, isError: true, error });
      callbacks.onError?.(error);
      dirty = true;
    };
    const mutate = vi.fn((_input: any) => begin());
    const mutateAsync = vi.fn(async (input: any) => {
      begin();
      const request = generation;
      try {
        const data = await response(input);
        if (request === generation) succeed(data);
        return data;
      } catch (error) {
        if (request === generation) fail(error as Error);
        throw error;
      }
    });
    return {
      state,
      response,
      mutate,
      mutateAsync,
      reset,
      succeed,
      fail,
      useMutation: (options: any = {}) => {
        callbacks = options;
        return { ...state, mutate, mutateAsync, reset };
      },
    };
  }
  const append = mutation();
  const preview = mutation();
  const commit = mutation();
  const currentQuery = vi.fn((_input: any, _options: any) => ({ ...current }));
  const historyQuery = vi.fn((_input: any, _options: any) => ({ ...history }));
  const utils = {
    orderPackages: {
      current: {
        invalidate: vi.fn().mockResolvedValue(undefined),
        setData: vi.fn((_input: any, data: OrderPackageRecord) => {
          current.data = data;
          dirty = true;
        }),
      },
      history: { invalidate: vi.fn().mockResolvedValue(undefined) },
    },
  };
  const definition = components[name];
  const context = vm.createContext({
    ...Object.fromEntries(
      definition.imports.map(imported => [imported, imported])
    ),
    ...packageHelpers,
    MAX_PACKAGE_IMPORT_ROWS,
    exports: {},
    useState,
    useRef,
    useMemo,
    useAuth: () => ({ user: { role } }),
    trpc: {
      useUtils: () => utils,
      orderPackages: {
        current: { useQuery: currentQuery },
        history: { useQuery: historyQuery },
        append,
        previewImport: preview,
        commitImport: commit,
      },
    },
    React: {
      createElement: (
        type: string,
        props: any,
        ...children: any[]
      ): Element => ({ type, props: props || {}, children }),
    },
    toast: { success: vi.fn(), error: vi.fn() },
    Date,
    Error,
    fetch: () => {
      throw new Error("Network forbidden in order packages interaction test");
    },
  });
  vm.runInContext(definition.executable, context);
  let tree: Element;
  const render = () => {
    let count = 0;
    do {
      if (++count > 20) throw new Error("Order packages render loop detected");
      dirty = false;
      index = 0;
      tree = context.renderComponent({ organizacaoId: "org-1" });
    } while (dirty);
    return tree;
  };
  const nodes = () => flatten(tree);
  const find = (type: string) => {
    const node = nodes().find(node => node.type === type);
    if (!node) throw new Error(`${type} not found: ${text(tree)}`);
    return node;
  };
  const button = (label: string | RegExp) => {
    const node = nodes().find(
      node =>
        ["Button", "button"].includes(node.type) &&
        (typeof label === "string"
          ? text(node).trim() === label
          : label.test(text(node).trim()))
    );
    if (!node) throw new Error(`Button not found: ${label}; ${text(tree)}`);
    return node;
  };
  // click honors disabled; invoke deliberately bypasses it to exercise guards.
  const invoke = (label: string | RegExp) => {
    const result = button(label).props.onClick();
    render();
    return result;
  };
  const click = (label: string | RegExp) => {
    if (button(label).props.disabled) return;
    return invoke(label);
  };
  const input = (kind: "coleta" | "full" = "coleta") => {
    const id =
      kind === "full" ? "order-package-full-org-1" : "order-package-org-1";
    const node = nodes().find(
      node => node.type === "Input" && node.props.id === id
    );
    if (!node) throw new Error(`Input not found: ${id}`);
    return node;
  };
  const changeText = (value: string) => {
    (name === "OrganizationOrderPackages"
      ? input()
      : find("Textarea")
    ).props.onChange({ target: { value } });
    render();
  };
  const changeFullText = (value: string) => {
    input("full").props.onChange({ target: { value } });
    render();
  };
  const submit = () => {
    const preventDefault = vi.fn();
    find("form").props.onSubmit({ preventDefault });
    render();
    expect(preventDefault).toHaveBeenCalledOnce();
  };
  // The import JSX uses void handlers: drain bounded cross-realm continuations.
  const flush = async () => {
    for (let turn = 0; turn < 12; turn++) await Promise.resolve();
    render();
  };
  render();
  return {
    render,
    nodes,
    find,
    button,
    click,
    invoke,
    input,
    changeText,
    changeFullText,
    submit,
    flush,
    current,
    history,
    currentQuery,
    historyQuery,
    append,
    preview,
    commit,
    utils,
    text: () => text(tree),
    setRole: (next: string) => {
      role = next;
      render();
    },
  };
}
const confirmation = /^Confirmar importação de /;
function openHistory(
  h: ReturnType<typeof harness>,
  kind: "coleta" | "full" = "coleta"
) {
  const label =
    kind === "full"
      ? "Ver histórico de pacotes de pedidos Full"
      : "Ver histórico de pacotes de pedidos";
  const value = h.nodes().find(node => node.props["aria-label"] === label)!;
  value.props.onClick();
  h.render();
}

async function loadPreview(
  h: ReturnType<typeof harness>,
  input = mixedText,
  data = previewFixture(input)
) {
  h.preview.response.mockResolvedValueOnce(data);
  h.changeText(input);
  h.click("Pré-visualizar");
  await h.flush();
}

describe("order packages: real component interaction with isolated VM hooks", () => {
  it("value click opens dialog and enables the organization history query", () => {
    const h = harness("OrganizationOrderPackages");
    expect(h.find("Dialog").props.open).toBe(false);
    expect(h.historyQuery).toHaveBeenLastCalledWith(
      { organizacaoId: "org-1", cursor: undefined, limit: 20 },
      { enabled: false }
    );
    openHistory(h);
    expect(h.find("Dialog").props.open).toBe(true);
    expect(h.historyQuery).toHaveBeenLastCalledWith(
      { organizacaoId: "org-1", cursor: undefined, limit: 20 },
      { enabled: true }
    );
    expect(h.find("Table")).toBeDefined();
  });

  it("Full value opens the same complete history, with both before/after columns", () => {
    const h = harness("OrganizationOrderPackages");
    openHistory(h, "full");
    expect(h.find("Dialog").props.open).toBe(true);
    expect(h.historyQuery).toHaveBeenLastCalledWith(
      { organizacaoId: "org-1", cursor: undefined, limit: 20 },
      { enabled: true }
    );
    expect(h.text()).toContain("Coleta: antes → depois");
    expect(h.text()).toContain("Full: antes → depois");
    expect(h.text()).toContain("Responsável");
    expect(h.text()).toContain("Data e hora (local)");
  });

  it("editing submits parsed orders with captured expectedRevisionId, including zero/new package", () => {
    const h = harness("OrganizationOrderPackages");
    openHistory(h);
    h.click("Editar pacote");
    expect(h.find("Input").props.value).toBe("1000");
    expect(h.input("full").props.value).toBe("");
    h.changeText("1.5");
    expect(h.button("Adicionar versão").props.disabled).toBe(true);
    h.submit();
    expect(h.append.mutate).not.toHaveBeenCalled();
    h.changeText("2.000");
    h.current.data = record({ id: 10, orders: 1500 });
    h.render();
    h.submit();
    expect(h.append.mutate).toHaveBeenLastCalledWith({
      organizacaoId: "org-1",
      orders: 2000,
      fullOrders: null,
      expectedRevisionId: 9,
    });
    h.append.succeed({
      current: record({ id: 11, orders: 2000 }),
      changed: true,
    });
    h.render();
    expect(h.nodes().some(node => node.type === "form")).toBe(false);
    expect(h.utils.orderPackages.current.setData).toHaveBeenCalledWith(
      { organizacaoId: "org-1" },
      record({ id: 11, orders: 2000 })
    );
    h.current.data = null;
    h.render();
    h.click("Adicionar pacote");
    h.changeText("0");
    h.submit();
    expect(h.append.mutate).toHaveBeenLastCalledWith({
      organizacaoId: "org-1",
      orders: 0,
      fullOrders: null,
      expectedRevisionId: null,
    });
  });

  it("empty fields disable submit; only Full sends null Coleta without inventing a quantity", () => {
    const h = harness("OrganizationOrderPackages");
    h.current.data = record({ orders: null, fullOrders: 500 });
    h.render();
    expect(h.text()).toContain("Coleta: Não cadastrado");
    expect(h.text()).toContain("Somente Full; sem pacote de Coleta.");
    openHistory(h);
    h.click("Editar pacote");
    expect(h.input().props.value).toBe("");
    expect(h.input("full").props.value).toBe("500");
    expect(h.text()).toContain("Pacote de pedidos Coleta");
    expect(h.text()).toContain("Pacote de pedidos Full");
    h.changeFullText("");
    expect(h.input().props["aria-invalid"]).toBe(false);
    expect(h.input("full").props["aria-invalid"]).toBe(false);
    expect(h.button("Adicionar versão").props.disabled).toBe(true);
    expect(h.text()).toContain("Informe ao menos um pacote");
    h.submit();
    expect(h.append.mutate).not.toHaveBeenCalled();
    h.changeFullText("0");
    expect(h.button("Adicionar versão").props.disabled).toBe(false);
    expect(h.text()).toContain("Somente Full; sem pacote de Coleta.");
    h.submit();
    expect(h.append.mutate).toHaveBeenLastCalledWith({
      organizacaoId: "org-1",
      orders: null,
      fullOrders: 0,
      expectedRevisionId: 9,
    });
  });

  it("new Full-only package captures null revision and both fields start empty", () => {
    const h = harness("OrganizationOrderPackages");
    h.current.data = null;
    h.render();
    openHistory(h);
    h.click("Adicionar pacote");
    expect(h.input().props.value).toBe("");
    expect(h.input("full").props.value).toBe("");
    expect(h.button("Adicionar versão").props.disabled).toBe(true);
    h.changeFullText("1.000");
    h.submit();
    expect(h.append.mutate).toHaveBeenLastCalledWith({
      organizacaoId: "org-1",
      orders: null,
      fullOrders: 1000,
      expectedRevisionId: null,
    });
  });

  it("only Coleta is shared; both explicit quantities are separate, including zero", () => {
    const h = harness("OrganizationOrderPackages");
    openHistory(h);
    h.click("Editar pacote");
    h.changeText("0");
    expect(h.text()).toContain("Pacote compartilhado entre Coleta e Full.");
    h.changeFullText("0");
    expect(h.text()).toContain("Pacotes separados para Coleta e Full.");
    expect(h.button("Adicionar versão").props.disabled).toBe(false);
    h.submit();
    expect(h.append.mutate).toHaveBeenLastCalledWith({
      organizacaoId: "org-1",
      orders: 0,
      fullOrders: 0,
      expectedRevisionId: 9,
    });
  });

  it("clearing a present Full sends explicit null while retaining the Coleta package", () => {
    const h = harness("OrganizationOrderPackages");
    h.current.data = record({ fullOrders: 400 });
    h.render();
    openHistory(h);
    h.click("Editar pacote");
    expect(h.input("full").props.value).toBe("400");
    h.changeFullText("");
    expect(h.button("Adicionar versão").props.disabled).toBe(false);
    h.submit();
    expect(h.append.mutate).toHaveBeenLastCalledWith({
      organizacaoId: "org-1",
      orders: 1000,
      fullOrders: null,
      expectedRevisionId: 9,
    });
  });

  it("both edited values and the captured revision survive a concurrent current-query update", () => {
    const h = harness("OrganizationOrderPackages");
    h.current.data = record({ fullOrders: 400 });
    h.render();
    openHistory(h);
    h.click("Editar pacote");
    h.changeText("");
    h.changeFullText("2.000");
    h.current.data = record({ id: 10, orders: 1500, fullOrders: 600 });
    h.render();
    expect(h.input().props.value).toBe("");
    expect(h.input("full").props.value).toBe("2.000");
    h.submit();
    expect(h.append.mutate).toHaveBeenLastCalledWith({
      organizacaoId: "org-1",
      orders: null,
      fullOrders: 2000,
      expectedRevisionId: 9,
    });
  });

  it.each(["-1", "1.5", "1,5", "2147483648", "NaN"])(
    "rejects invalid Full %s even with valid Coleta",
    value => {
      const h = harness("OrganizationOrderPackages");
      openHistory(h);
      h.click("Editar pacote");
      h.changeFullText(value);
      expect(h.input("full").props["aria-invalid"]).toBe(true);
      expect(h.button("Adicionar versão").props.disabled).toBe(true);
      h.submit();
      expect(h.append.mutate).not.toHaveBeenCalled();
    }
  );

  it("stale append failure blocks resubmit until successful reload and renewed revision", async () => {
    const h = harness("OrganizationOrderPackages");
    openHistory(h);
    h.click("Editar pacote");
    h.changeText("2000");
    h.submit();
    h.append.fail(new Error("Pacote alterado por outra pessoa."));
    h.render();
    expect(h.text()).toContain("Recarregue e revise o pacote atual");
    expect(h.button("Adicionar versão").props.disabled).toBe(true);
    h.changeText("3000");
    h.submit();
    expect(h.append.mutate).toHaveBeenCalledOnce();
    expect(h.utils.orderPackages.current.invalidate).toHaveBeenCalledWith({
      organizacaoId: "org-1",
    });
    expect(h.utils.orderPackages.history.invalidate).toHaveBeenCalledWith({
      organizacaoId: "org-1",
    });
    h.current.refetch.mockResolvedValueOnce({
      data: h.current.data,
      isError: true,
    });
    h.click("Recarregar pacote");
    await h.flush();
    expect(h.button("Adicionar versão").props.disabled).toBe(true);
    expect(h.history.refetch).not.toHaveBeenCalled();
    h.current.refetch.mockImplementationOnce(async () => {
      h.current.data = record({ id: 10, orders: 1500 });
      return { data: h.current.data, isError: false };
    });
    h.click("Recarregar pacote");
    await h.flush();
    expect(h.nodes().some(node => node.type === "form")).toBe(false);
    expect(h.history.refetch).toHaveBeenCalledOnce();
    h.click("Editar pacote");
    h.changeText("3000");
    h.submit();
    expect(h.append.mutate).toHaveBeenLastCalledWith({
      organizacaoId: "org-1",
      orders: 3000,
      fullOrders: null,
      expectedRevisionId: 10,
    });
  });

  it("role change to user removes an open editor and import controls while retaining history", async () => {
    const h = harness("OrganizationOrderPackages", "admin");
    openHistory(h);
    h.click("Editar pacote");
    expect(h.find("form")).toBeDefined();
    h.setRole("user");
    expect(
      h.nodes().some(node => node.type === "form" || node.type === "Input")
    ).toBe(false);
    expect(h.text()).not.toMatch(
      /Editar pacote|Adicionar pacote|Adicionar versão/
    );
    expect(h.find("Table")).toBeDefined();
    expect(h.append.mutate).not.toHaveBeenCalled();
    const imported = harness("OrderPackagesImportTab");
    await loadPreview(imported);
    expect(imported.button(confirmation).props.disabled).toBe(false);
    imported.setRole("user");
    expect(imported.text()).toContain("Seu perfil não permite importar");
    expect(
      imported
        .nodes()
        .some(node => node.type === "Textarea" || node.type === "Button")
    ).toBe(false);
    expect(imported.commit.mutateAsync).not.toHaveBeenCalled();
  });

  it("history pagination sends server cursor and restores prior cursor, resetting on reopen", () => {
    const h = harness("OrganizationOrderPackages");
    openHistory(h);
    h.history.data.nextCursor = 80;
    h.render();
    expect(h.button("Anterior").props.disabled).toBe(true);
    h.click("Próxima");
    expect(h.historyQuery).toHaveBeenLastCalledWith(
      { organizacaoId: "org-1", cursor: 80, limit: 20 },
      { enabled: true }
    );
    h.history.data.nextCursor = 60;
    h.render();
    h.click("Próxima");
    expect(h.historyQuery).toHaveBeenLastCalledWith(
      { organizacaoId: "org-1", cursor: 60, limit: 20 },
      { enabled: true }
    );
    h.click("Anterior");
    expect(h.historyQuery).toHaveBeenLastCalledWith(
      { organizacaoId: "org-1", cursor: 80, limit: 20 },
      { enabled: true }
    );
    h.click("Anterior");
    expect(h.historyQuery).toHaveBeenLastCalledWith(
      { organizacaoId: "org-1", cursor: undefined, limit: 20 },
      { enabled: true }
    );
    h.click("Próxima");
    h.find("Dialog").props.onOpenChange(false);
    h.render();
    openHistory(h);
    expect(h.historyQuery).toHaveBeenLastCalledWith(
      { organizacaoId: "org-1", cursor: undefined, limit: 20 },
      { enabled: true }
    );
  });

  it("late preview for old text cannot replace newer preview or enable an old commit", async () => {
    const h = harness("OrderPackagesImportTab");
    const pending = deferred<OrderPackagePreview>();
    h.preview.response.mockReturnValueOnce(pending.promise);
    h.changeText(mixedText);
    h.click("Pré-visualizar");
    expect(h.preview.mutateAsync).toHaveBeenCalledWith({ text: mixedText });
    const nextText = "\torg-new\t0";
    h.changeText(nextText);
    pending.resolve(previewFixture());
    await h.flush();
    expect(h.nodes().some(node => node.type === "Table")).toBe(false);
    expect(h.text()).not.toContain("Confirmar importação");
    expect(h.commit.mutateAsync).not.toHaveBeenCalled();
    await loadPreview(h, nextText);
    expect(h.button("Confirmar importação de 1 pacote(s)").props.disabled).toBe(
      false
    );
    expect(h.preview.mutateAsync).toHaveBeenLastCalledWith({ text: nextText });
  });

  it("COD TOTVS layout shows Full and Coleta in their correct columns and keeps the original snapshot", async () => {
    const h = harness("OrderPackagesImportTab");
    const input =
      "COD TOTVS\tLimite Full\tLimite Coleta\nT1\t1000\t500\nT2\t7000\t3000";
    expect(h.text()).toContain("COD TOTVS / Limite Full / Limite Coleta");
    expect(h.text()).toContain("1.000 linhas de dados");
    await loadPreview(h, input);
    expect(h.preview.mutateAsync).toHaveBeenCalledWith({ text: input });
    expect(h.text()).toContain("1.000 → 500");
    expect(h.text()).toContain("800 → 1.000");
    expect(h.text()).toContain("Não cadastrado → 3.000");
    expect(h.text()).toContain("Não cadastrado → 7.000");
    h.commit.response.mockResolvedValueOnce({
      inserted: 2,
      unchanged: 0,
      duplicates: 0,
      errors: [],
      total: 2,
    });
    h.click(confirmation);
    await h.flush();
    expect(h.commit.mutateAsync).toHaveBeenCalledWith({
      text: input,
      expectedRevisions: [
        { organizacaoId: "org-1", revisionId: 9 },
        { organizacaoId: "org-new", revisionId: null },
      ],
    });
  });

  it("four-column preview shows independent quantities and valid nulls, then commits the same snapshot", async () => {
    const h = harness("OrderPackagesImportTab");
    const input = [
      "Código do cliente\tOrganização ID\tPacote de pedidos Coleta\tPacote de pedidos Full",
      "\torg-1\t0\t",
      "\torg-new\t\t0",
    ].join("\n");
    const data = previewFixture(input);
    expect(data.rows[0]).toMatchObject({
      orders: 0,
      fullOrders: null,
      ordersProvided: true,
      fullOrdersProvided: true,
      previousFullOrders: 800,
      status: "ready",
    });
    expect(data.rows[1]).toMatchObject({
      orders: null,
      fullOrders: 0,
      ordersProvided: true,
      fullOrdersProvided: true,
      status: "ready",
    });
    await loadPreview(h, input, data);
    expect(h.text()).toContain("Coleta: antes → depois");
    expect(h.text()).toContain("Full: antes → depois");
    expect(h.text()).toContain("Pacote compartilhado entre Coleta e Full.");
    expect(h.text()).toContain("Somente Full; sem pacote de Coleta.");
    expect(h.text()).toContain("800 → Não cadastrado");
    expect(h.text()).not.toContain("Inválido / vazio");
    h.commit.response.mockResolvedValueOnce({
      inserted: 2,
      unchanged: 0,
      duplicates: 0,
      errors: [],
      total: 2,
    });
    h.click(confirmation);
    await h.flush();
    expect(h.commit.mutateAsync).toHaveBeenCalledWith({
      text: input,
      expectedRevisions: [
        { organizacaoId: "org-1", revisionId: 9 },
        { organizacaoId: "org-new", revisionId: null },
      ],
    });
  });

  it("legacy layout preserves Full; Full-only header preserves existing Coleta without deriving values", async () => {
    const h = harness("OrderPackagesImportTab");
    await loadPreview(h, "\torg-1\t2000");
    expect(h.text()).toContain("Coluna omitida; Full preservado.");
    expect(h.text()).toContain("800 → 800");
    expect(h.text()).toContain("Pacotes separados para Coleta e Full.");
    expect(h.text()).not.toContain("Pacote compartilhado entre Coleta e Full.");
    const input =
      "Organização ID\tPacote de pedidos Full\norg-1\t0\norg-new\t500";
    const data = previewFixture(input);
    expect(data.rows[0]).toMatchObject({
      ordersProvided: false,
      fullOrdersProvided: true,
      previousOrders: 1000,
      fullOrders: 0,
    });
    await loadPreview(h, input, data);
    expect(h.text()).toContain("Coluna omitida; Coleta preservado.");
    expect(h.text()).toContain("1.000 → 1.000");
    expect(h.text()).toContain("800 → 0");
    expect(h.text()).toContain("Pacotes separados para Coleta e Full.");
    expect(h.text()).toContain("Somente Full; sem pacote de Coleta.");
    expect(h.text()).not.toContain("Inválido / vazio");
  });

  it("invalid import cells and both empty cells remain errors, never ready null packages", async () => {
    const h = harness("OrderPackagesImportTab");
    const input = "\torg-1\t\t\n\torg-new\t\t-1";
    const data = previewFixture(input);
    expect(data.readyCount).toBe(0);
    expect(data.errorCount).toBe(2);
    await loadPreview(h, input, data);
    expect(h.text()).toContain("Erro — ignorada");
    expect(h.text()).toContain("Não validado");
    expect(h.text()).not.toContain("Inválido / vazio");
    expect(h.button(confirmation).props.disabled).toBe(true);
    h.invoke(confirmation);
    await h.flush();
    expect(h.commit.mutateAsync).not.toHaveBeenCalled();
  });

  it("commit requires ready rows and sends only their expected revisions, ignoring other statuses", async () => {
    const h = harness("OrderPackagesImportTab");
    const notReadyText =
      "\torg-unchanged\t500\n\torg-unchanged\t500\n\torg-missing\t600";
    await loadPreview(h, notReadyText);
    expect(h.button(confirmation).props.disabled).toBe(true);
    h.invoke(confirmation);
    await h.flush();
    expect(h.commit.mutateAsync).not.toHaveBeenCalled();
    await loadPreview(h);
    const pending = deferred<any>();
    h.commit.response.mockReturnValueOnce(pending.promise);
    h.click(confirmation);
    expect(h.commit.mutateAsync).toHaveBeenCalledOnce();
    expect(h.commit.mutateAsync).toHaveBeenCalledWith({
      text: mixedText,
      expectedRevisions: [
        { organizacaoId: "org-1", revisionId: 9 },
        { organizacaoId: "org-new", revisionId: null },
      ],
    });
    h.invoke("Registrando versões...");
    expect(h.commit.mutateAsync).toHaveBeenCalledOnce();
    pending.resolve({
      inserted: 2,
      unchanged: 1,
      duplicates: 1,
      errors: [{ line: 5, message: "Organização não encontrada." }],
      total: 5,
    });
    await h.flush();
    expect(h.text()).toContain("Resultado da importação");
    expect(h.text()).not.toContain("Confirmar importação");
    expect(h.utils.orderPackages.current.invalidate).toHaveBeenCalledOnce();
    expect(h.utils.orderPackages.history.invalidate).toHaveBeenCalledOnce();
  });

  it("text edit invalidates a ready preview, even if original text is restored", async () => {
    const h = harness("OrderPackagesImportTab");
    await loadPreview(h);
    expect(h.button(confirmation).props.disabled).toBe(false);
    h.changeText("\torg-new\t1000");
    expect(h.nodes().some(node => node.type === "Table")).toBe(false);
    expect(h.text()).not.toContain("Confirmar importação");
    expect(h.preview.reset).toHaveBeenCalled();
    expect(h.commit.reset).toHaveBeenCalled();
    h.changeText(mixedText);
    expect(h.text()).not.toContain("Confirmar importação");
    expect(h.commit.mutateAsync).not.toHaveBeenCalled();
    await loadPreview(h);
    expect(h.button(confirmation).props.disabled).toBe(false);
    expect(h.preview.mutateAsync).toHaveBeenCalledTimes(2);
  });
});
