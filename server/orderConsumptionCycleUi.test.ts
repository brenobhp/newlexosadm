import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { canManageOrderPackages } from "../shared/orderPackages";
import type { Cycle } from "../shared/orderConsumptionCycle";

// Evaluate the real component, hooks and handlers without importing its router,
// auth, UI or network dependencies. No DB, browser or server is loaded.
const source = readFileSync(
  new URL(
    "../client/src/components/OrganizationConsumptionCycle.tsx",
    import.meta.url
  ),
  "utf8"
);
const ast = ts.createSourceFile(
  "OrganizationConsumptionCycle.tsx",
  source,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX
);
const imports = ast.statements.filter(ts.isImportDeclaration).flatMap(node => {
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
  }).outputText +
  "\nglobalThis.renderComponent = OrganizationConsumptionCycle;";

type Element = { type: string; props: Record<string, any>; children: any[] };
type CurrentSettings = {
  organizacaoId: string;
  channel: "INBOUND" | "AR";
  cycle: Cycle;
  defaultCycle: Cycle;
  isCustom: boolean;
  expectedRevision: string | null;
};
type SaveInput = {
  organizacaoId: string;
  expectedRevision: string | null;
  cycle: Cycle | null;
};
type RefetchResult = { data: CurrentSettings | null; isError: boolean };
function settings(overrides: Partial<CurrentSettings> = {}): CurrentSettings {
  return {
    organizacaoId: "org-1",
    channel: "INBOUND",
    cycle: { startDay: 21, endDay: 20 },
    defaultCycle: { startDay: 21, endDay: 20 },
    isCustom: false,
    expectedRevision: null,
    ...overrides,
  };
}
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
  const promise = new Promise<T>(yes => {
    resolve = yes;
  });
  return { promise, resolve };
}

function harness(initialRole = "contract_admin", initial = settings()) {
  let index = 0;
  let dirty = false;
  let role = initialRole;
  let organizacaoId = "  ORG-1  ";
  const slots: any[] = [];
  const useState = (initialValue: any) => {
    const key = index++;
    if (!(key in slots)) {
      const slot: any = {
        value:
          typeof initialValue === "function" ? initialValue() : initialValue,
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
  const useMemo = (factory: () => any, deps: any[]) => {
    const key = index++;
    if (
      !slots[key] ||
      slots[key].deps.length !== deps.length ||
      deps.some((value, item) => !Object.is(value, slots[key].deps[item]))
    )
      slots[key] = { deps, value: factory() };
    return slots[key].value;
  };
  const useId = () => useMemo(() => "consumption-cycle", []);
  const current = {
    data: initial as CurrentSettings | null,
    isPending: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(
      async (): Promise<RefetchResult> => ({
        data: current.data,
        isError: current.isError,
      })
    ),
  };
  const currentQuery = vi.fn((_input: any, _options: any) => ({ ...current }));
  let callbacks: any = {};
  let variables: SaveInput | undefined;
  const mutationState = {
    isPending: false,
    isError: false,
    error: null as Error | null,
  };
  const reset = vi.fn(() => {
    Object.assign(mutationState, {
      isPending: false,
      isError: false,
      error: null,
    });
    dirty = true;
  });
  const mutate = vi.fn((input: SaveInput) => {
    variables = input;
    Object.assign(mutationState, {
      isPending: true,
      isError: false,
      error: null,
    });
    dirty = true;
  });
  const save = {
    mutate,
    reset,
    succeed(data: CurrentSettings) {
      if (!variables) throw new Error("No submitted save to complete");
      Object.assign(mutationState, { isPending: false, isError: false });
      callbacks.onSuccess?.(data, variables);
      dirty = true;
    },
    fail(error: Error) {
      if (!variables) throw new Error("No submitted save to reject");
      Object.assign(mutationState, { isPending: false, isError: true, error });
      callbacks.onError?.(error, variables);
      dirty = true;
    },
    useMutation(options: any) {
      callbacks = options;
      return { ...mutationState, mutate, reset };
    },
  };
  const utils = {
    orderConsumptionSettings: {
      current: {
        setData: vi.fn((_input: any, data: CurrentSettings) => {
          current.data = data;
          dirty = true;
        }),
        invalidate: vi.fn().mockResolvedValue(undefined),
      },
    },
    excessOrders: {
      report: { invalidate: vi.fn().mockResolvedValue(undefined) },
    },
  };
  const toast = { success: vi.fn(), error: vi.fn() };
  const context = vm.createContext({
    ...Object.fromEntries(imports.map(imported => [imported, imported])),
    exports: {},
    useState,
    useMemo,
    useId,
    canManageOrderPackages,
    useAuth: () => ({ user: { role } }),
    trpc: {
      useUtils: () => utils,
      orderConsumptionSettings: {
        current: { useQuery: currentQuery },
        save,
      },
    },
    React: {
      Fragment: "Fragment",
      createElement: (
        type: string,
        props: any,
        ...children: any[]
      ): Element => ({ type, props: props || {}, children }),
    },
    toast,
    Error,
    fetch: () => {
      throw new Error("Network forbidden in consumption cycle UI test");
    },
  });
  vm.runInContext(executable, context);
  let tree: Element;
  const render = () => {
    let count = 0;
    do {
      if (++count > 20)
        throw new Error("Consumption cycle render loop detected");
      dirty = false;
      index = 0;
      tree = context.renderComponent({ organizacaoId });
    } while (dirty);
    return tree;
  };
  const nodes = () => flatten(tree);
  const find = (type: string) => {
    const node = nodes().find(node => node.type === type);
    if (!node) throw new Error(`${type} not found: ${text(tree)}`);
    return node;
  };
  const button = (label: string) => {
    const node = nodes().find(
      node => node.type === "Button" && text(node).trim() === label
    );
    if (!node) throw new Error(`Button not found: ${label}; ${text(tree)}`);
    return node;
  };
  const click = (label: string) => {
    const node = button(label);
    if (node.props.disabled) return;
    node.props.onClick();
    render();
  };
  const mode = (value: "default" | "custom") => {
    const radio = nodes().find(
      node => node.type === "input" && node.props.value === value
    );
    if (!radio) throw new Error(`Mode not found: ${value}`);
    radio.props.onChange();
    render();
  };
  const input = (field: "start" | "end") => {
    const node = nodes().find(
      node => node.type === "Input" && node.props.id.endsWith(`-${field}`)
    );
    if (!node) throw new Error(`Input not found: ${field}`);
    return node;
  };
  const change = (field: "start" | "end", value: string) => {
    input(field).props.onChange({ target: { value } });
    render();
  };
  // Deliberately bypass submit-button/fieldset disabling to exercise real guards.
  const submit = () => {
    const preventDefault = vi.fn();
    find("form").props.onSubmit({ preventDefault });
    render();
    expect(preventDefault).toHaveBeenCalledOnce();
  };
  // JSX void handlers do not return editCurrent's promise across the VM realm.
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
    mode,
    input,
    change,
    submit,
    flush,
    current,
    currentQuery,
    save,
    utils,
    toast,
    text: () => text(tree),
    setRole(next: string) {
      role = next;
      render();
    },
    setOrganization(next: string, data: CurrentSettings) {
      organizacaoId = next;
      current.data = data;
      render();
    },
  };
}

async function openEditor(h: ReturnType<typeof harness>) {
  h.click("Editar ciclo");
  await h.flush();
  expect(h.find("form")).toBeDefined();
}

describe("consumption cycle: real component interaction with isolated VM hooks", () => {
  it("allows admin/contract_admin editing but keeps user/viewer read-only", async () => {
    for (const role of ["admin", "contract_admin"]) {
      const h = harness(role);
      await openEditor(h);
      expect(h.current.refetch).toHaveBeenCalledOnce();
      h.setRole("user");
      expect(h.nodes().some(node => node.type === "form")).toBe(false);
      expect(h.text()).not.toContain("Editar ciclo");
      expect(h.save.mutate).not.toHaveBeenCalled();
    }
    for (const role of ["user", "viewer"]) {
      const h = harness(role);
      expect(h.text()).toContain("Dia 21 a dia 20");
      expect(
        h.nodes().some(node => ["Button", "form"].includes(node.type))
      ).toBe(false);
      expect(h.current.refetch).not.toHaveBeenCalled();
      expect(h.save.mutate).not.toHaveBeenCalled();
    }
  });

  it("displays Inbound 21..20 and AR/TOTVS 1..31 defaults with normalized query", () => {
    for (const [channel, cycle, badge] of [
      ["INBOUND", { startDay: 21, endDay: 20 }, "Padrão Inbound"],
      ["AR", { startDay: 1, endDay: 31 }, "Padrão AR/TOTVS"],
    ] as const) {
      const h = harness(
        "viewer",
        settings({ channel, cycle, defaultCycle: cycle })
      );
      expect(h.text()).toContain(`Dia ${cycle.startDay} a dia ${cycle.endDay}`);
      expect(h.text()).toContain(badge);
      expect(h.currentQuery).toHaveBeenLastCalledWith(
        { organizacaoId: "org-1" },
        { enabled: true, staleTime: 0 }
      );
    }
  });

  it("waits for edit refetch before drafting and uses the reread values/revision", async () => {
    const h = harness();
    const pending = deferred<RefetchResult>();
    h.current.refetch.mockReturnValueOnce(pending.promise);
    h.click("Editar ciclo");
    expect(h.current.refetch).toHaveBeenCalledOnce();
    expect(h.nodes().some(node => node.type === "form")).toBe(false);
    expect(h.button("Editar ciclo").props.disabled).toBe(true);
    expect(h.save.reset).not.toHaveBeenCalled();
    h.click("Editar ciclo");
    expect(h.current.refetch).toHaveBeenCalledOnce();
    pending.resolve({
      data: settings({
        isCustom: true,
        cycle: { startDay: 5, endDay: 4 },
        expectedRevision: "revision-reread",
      }),
      isError: false,
    });
    await h.flush();
    expect(h.input("start").props.value).toBe("5");
    expect(h.input("end").props.value).toBe("4");
    expect(h.save.reset).toHaveBeenCalledOnce();
    h.submit();
    expect(h.save.mutate).toHaveBeenCalledWith({
      organizacaoId: "org-1",
      cycle: { startDay: 5, endDay: 4 },
      expectedRevision: "revision-reread",
    });
  });

  it("submits valid days and captured expectedRevision; success updates and invalidates current/report", async () => {
    const h = harness(
      "admin",
      settings({ expectedRevision: "revision-opened" })
    );
    await openEditor(h);
    h.mode("custom");
    h.change("start", "1");
    h.change("end", "31");
    h.current.data = settings({ expectedRevision: "revision-concurrent" });
    h.render();
    expect(h.button("Salvar ciclo").props.disabled).toBe(false);
    h.submit();
    expect(h.save.mutate).toHaveBeenCalledWith({
      organizacaoId: "org-1",
      cycle: { startDay: 1, endDay: 31 },
      expectedRevision: "revision-opened",
    });
    expect(h.button("Salvar ciclo").props.disabled).toBe(true);
    h.submit();
    expect(h.save.mutate).toHaveBeenCalledOnce();
    const saved = settings({
      isCustom: true,
      cycle: { startDay: 1, endDay: 31 },
      expectedRevision: "revision-saved",
    });
    h.save.succeed(saved);
    h.render();
    expect(
      h.utils.orderConsumptionSettings.current.setData
    ).toHaveBeenCalledWith({ organizacaoId: "org-1" }, saved);
    expect(
      h.utils.orderConsumptionSettings.current.invalidate
    ).toHaveBeenCalledOnce();
    expect(
      h.utils.orderConsumptionSettings.current.invalidate
    ).toHaveBeenCalledWith({
      organizacaoId: "org-1",
    });
    expect(h.utils.excessOrders.report.invalidate).toHaveBeenCalledOnce();
    expect(h.utils.excessOrders.report.invalidate).toHaveBeenCalledWith();
    expect(h.nodes().some(node => node.type === "form")).toBe(false);
    expect(h.text()).toContain("Personalizado");
    expect(h.toast.success).toHaveBeenCalledWith("Ciclo personalizado salvo.");
  });

  it("rejects zero and day 32 in either field, including forced form submissions", async () => {
    const h = harness();
    await openEditor(h);
    h.mode("custom");
    for (const field of ["start", "end"] as const) {
      for (const value of ["0", "32"]) {
        h.change(field, value);
        expect(h.input(field).props["aria-invalid"]).toBe(true);
        expect(h.button("Salvar ciclo").props.disabled).toBe(true);
        expect(h.text()).toContain("Informe dias inteiros de 1 a 31.");
        h.submit();
        expect(h.save.mutate).not.toHaveBeenCalled();
        h.change(field, field === "start" ? "21" : "20");
      }
    }
    expect(h.button("Salvar ciclo").props.disabled).toBe(false);
  });

  it("restores the channel default with cycle null instead of persisting default days", async () => {
    const h = harness(
      "contract_admin",
      settings({
        isCustom: true,
        cycle: { startDay: 10, endDay: 9 },
        expectedRevision: "revision-custom",
      })
    );
    await openEditor(h);
    expect(h.input("start").props.value).toBe("10");
    expect(h.text()).toContain("Padrão do canal (Dia 21 a dia 20)");
    h.mode("default");
    expect(h.nodes().some(node => node.type === "Input")).toBe(false);
    h.submit();
    expect(h.save.mutate).toHaveBeenCalledWith({
      organizacaoId: "org-1",
      expectedRevision: "revision-custom",
      cycle: null,
    });
    h.save.succeed(settings({ expectedRevision: "revision-default" }));
    h.render();
    expect(h.text()).toContain("Padrão Inbound");
    expect(h.toast.success).toHaveBeenCalledWith("Padrão do canal restaurado.");
  });

  it("blocks stale resubmits until a successful reread replaces draft and revision", async () => {
    const h = harness("admin", settings({ expectedRevision: "revision-old" }));
    await openEditor(h);
    h.mode("custom");
    h.change("start", "8");
    h.submit();
    h.save.fail(new Error("Ciclo alterado por outra pessoa."));
    h.render();
    expect(h.text()).toContain("Ciclo alterado por outra pessoa.");
    expect(h.text()).toContain("Recarregue e revise o ciclo atual");
    expect(h.find("fieldset").props.disabled).toBe(true);
    expect(h.button("Salvar ciclo").props.disabled).toBe(true);
    h.submit();
    expect(h.save.mutate).toHaveBeenCalledOnce();
    expect(
      h.utils.orderConsumptionSettings.current.invalidate
    ).toHaveBeenCalledWith({
      organizacaoId: "org-1",
    });
    expect(h.utils.excessOrders.report.invalidate).not.toHaveBeenCalled();
    h.current.refetch.mockResolvedValueOnce({
      data: h.current.data,
      isError: true,
    });
    h.click("Recarregar ciclo");
    await h.flush();
    expect(h.save.reset).toHaveBeenCalledOnce();
    expect(h.button("Salvar ciclo").props.disabled).toBe(true);
    h.submit();
    expect(h.save.mutate).toHaveBeenCalledOnce();
    h.current.refetch.mockResolvedValueOnce({
      data: settings({
        isCustom: true,
        cycle: { startDay: 12, endDay: 11 },
        expectedRevision: "revision-new",
      }),
      isError: false,
    });
    h.click("Recarregar ciclo");
    await h.flush();
    expect(h.save.reset).toHaveBeenCalledTimes(2);
    expect(h.input("start").props.value).toBe("12");
    expect(h.input("end").props.value).toBe("11");
    expect(h.button("Salvar ciclo").props.disabled).toBe(false);
    h.submit();
    expect(h.save.mutate).toHaveBeenLastCalledWith({
      organizacaoId: "org-1",
      expectedRevision: "revision-new",
      cycle: { startDay: 12, endDay: 11 },
    });
  });

  it("never submits another organization's draft, including a late edit refetch", async () => {
    for (const situation of ["existing-draft", "late-refetch"]) {
      const h = harness("admin");
      const pending = deferred<RefetchResult>();
      if (situation === "existing-draft") {
        await openEditor(h);
        h.mode("custom");
        h.change("start", "7");
      } else {
        h.current.refetch.mockReturnValueOnce(pending.promise);
        h.click("Editar ciclo");
      }
      const second = settings({
        organizacaoId: "org-2",
        channel: "AR",
        cycle: { startDay: 1, endDay: 31 },
        defaultCycle: { startDay: 1, endDay: 31 },
        expectedRevision: "revision-org-2",
      });
      h.setOrganization(" ORG-2 ", second);
      if (situation === "late-refetch") {
        pending.resolve({
          data: settings({
            isCustom: true,
            cycle: { startDay: 7, endDay: 6 },
            expectedRevision: "revision-org-1-late",
          }),
          isError: false,
        });
        await h.flush();
      }
      expect(h.nodes().some(node => node.type === "form")).toBe(false);
      expect(h.text()).toContain("Dia 1 a dia 31");
      expect(h.save.mutate).not.toHaveBeenCalled();
      expect(h.currentQuery).toHaveBeenLastCalledWith(
        { organizacaoId: "org-2" },
        { enabled: true, staleTime: 0 }
      );
      await openEditor(h);
      h.mode("custom");
      expect(h.input("start").props.value).toBe("1");
      expect(h.input("end").props.value).toBe("31");
      h.submit();
      expect(h.save.mutate).toHaveBeenCalledOnce();
      expect(h.save.mutate).toHaveBeenCalledWith({
        organizacaoId: "org-2",
        expectedRevision: "revision-org-2",
        cycle: { startDay: 1, endDay: 31 },
      });
    }
  });
});
