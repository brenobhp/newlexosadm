import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as excessHelpers from "../shared/excessOrders";
import type { ExcessOrdersRow } from "../shared/excessOrders";
import type { ExcessBilling } from "../shared/excessBilling";

const mocks = vi.hoisted(() => ({
  months: {
    data: { months: ["2026-11", "2026-10"], latestMonth: "2026-11" } as
      | { months: string[]; latestMonth: string | null }
      | undefined,
    isLoading: false,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  report: {
    data: { month: "2026-11", rows: [] as ExcessOrdersRow[] } as
      | { month: string; rows: ExcessOrdersRow[] }
      | undefined,
    isLoading: false,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  billing: {
    data: undefined as ExcessBilling | undefined,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  },
  billingQuery: vi.fn(),
  canExport: true,
  monthsQuery: vi.fn(),
  reportQuery: vi.fn(),
}));

vi.stubGlobal("React", React);
vi.mock("@/lib/trpc", () => ({
  // No auth, mutations, server, database or network are imported by these tests.
  trpc: {
    excessOrders: {
      months: {
        useQuery: (...args: unknown[]) => {
          mocks.monthsQuery(...args);
          return mocks.months;
        },
      },
      report: {
        useQuery: (...args: unknown[]) => {
          mocks.reportQuery(...args);
          return mocks.report;
        },
      },
      billing: {
        useQuery: (...args: unknown[]) => {
          mocks.billingQuery(...args);
          return mocks.billing;
        },
      },
    },
  },
}));
vi.mock("@/hooks/useCanExport", () => ({
  useCanExport: () => mocks.canExport,
}));

import { ExcessBillingSummary } from "../client/src/pages/reports/ExcessBillingDialog";
import ExcessOrdersReport from "../client/src/pages/reports/ExcessOrdersReport";

function row(
  id: string,
  overrides: Partial<ExcessOrdersRow> = {}
): ExcessOrdersRow {
  const input = {
    collectionPackage: 10,
    fullPackage: 10,
    collectionOrders: 12,
    fullOrders: 13,
    collectionPriceCents: 125,
    fullPriceCents: 200,
    ...overrides,
  };
  return {
    ...input,
    ...excessHelpers.calculateOrderExcess(input, "coleta-first"),
    organizationId: id,
    organizationName: `Organização ${id}`,
    clientNames: [`Cliente ${id}`],
    codes: [`T${id}`],
    tenantIds: [1],
    channel: "INBOUND",
    plan: "Avançado",
    periodStart: "2026-10-21",
    periodEnd: "2026-11-20",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.canExport = true;
  Object.assign(mocks.months, {
    data: { months: ["2026-11", "2026-10"], latestMonth: "2026-11" },
    isLoading: false,
    isPending: false,
    isError: false,
  });
  Object.assign(mocks.report, {
    data: { month: "2026-11", rows: [row("1")] },
    isLoading: false,
    isPending: false,
    isError: false,
  });
});

const render = () =>
  renderToStaticMarkup(React.createElement(ExcessOrdersReport));
const body = (html: string) =>
  html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? "";
const cells = (html: string) =>
  [...body(html).matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(
    match => match[1]
  );
const normalized = (html: string) => html.replace(/\u00a0/g, " ");

describe("pedidos excedentes: SSR real, somente leitura", () => {
  it("seleciona último mês e mostra regras aprovadas e limitações da fonte", () => {
    mocks.report.data!.rows = [
      row("1", {
        clientNames: ["Cliente A", "Cliente B"],
        codes: ["T1", "T2"],
      }),
    ];
    const html = render();
    expect(mocks.reportQuery).toHaveBeenCalledWith(
      { month: "2026-11", allocation: "coleta-first" },
      { enabled: true, placeholderData: undefined }
    );
    expect(html).toContain("Apuração para conferência");
    expect(html).not.toContain("aguardam aprovação");
    expect(html).toContain(
      "Ciclo identificado pelo mês de encerramento. Franquia compartilhada prioriza Coleta, saldo cobre Full. Com pacotes separados, a sobra de Coleta abate o excedente de Full."
    );
    expect(html).toContain(
      "Parâmetros atuais aplicados ao período selecionado. Os arquivos de cobrança são apenas baixados, nada é lançado automaticamente."
    );
    expect(html).toContain(
      "Pedidos reproduzem a base diária importada. Pedidos presentes em várias categorias podem estar repetidos; conferir antes de faturar."
    );
    expect(body(html)).toContain("Cliente A; Cliente B");
    expect(body(html)).toContain("T1; T2");
    expect(body(html)).toContain("21/10/2026");
    expect(body(html)).toContain("20/11/2026");
    expect(html).toContain('aria-current="date"');
    expect(html).toContain('aria-label="Mês de encerramento do ciclo"');
    expect(html).toContain("1 de 1 organizações");
    expect(html).not.toMatch(/Copiar|Exportar|type="number"|contenteditable/);
  });

  it("botão de cobrança só consulta ao abrir e não aparece para viewer", () => {
    expect(render()).toContain("Gerar arquivos de cobrança");
    expect(mocks.billingQuery).toHaveBeenCalledWith(
      { month: "2026-11" },
      expect.objectContaining({ enabled: false })
    );
    mocks.canExport = false;
    expect(render()).not.toContain("Gerar arquivos de cobrança");
    mocks.canExport = true;
    mocks.report.isPending = true;
    expect(render()).not.toContain("Gerar arquivos de cobrança");
    mocks.report.isPending = false;
  });

  it("resumo mostra totais, arquivos não gerados, pendências e bloqueio", () => {
    const line = {
      organizationId: "o",
      organizationName: "Org",
      code: "TAAAAA",
      clientName: "Cliente SA",
      periodStart: "2026-10-21",
      periodEnd: "2026-11-20",
      quantity: 1500,
      fullIncluded: 300,
      missingContractItem: true,
    };
    const html = renderToStaticMarkup(
      React.createElement(ExcessBillingSummary, {
        data: {
          month: "2026-11",
          files: [
            {
              plan: "Business",
              type: "FULL",
              fileName: "Business - FULL - EXCEDENTE.xlsx",
              total: 1500,
              lines: [line],
            },
            {
              plan: "Business",
              type: "COLETA",
              fileName: "Business - COLETA - EXCEDENTE.xlsx",
              total: 0,
              lines: [],
            },
          ],
          pending: [
            {
              organizationName: "Org P",
              codes: [],
              type: "COLETA",
              quantity: 7,
              reason: "Sem TotvsCode cadastrado",
            },
          ],
          conflicts: [
            {
              organizationName: "Org C",
              codes: ["TBBBBB"],
              reason: "Dois planos",
            },
          ],
          notCalculated: [
            {
              organizationName: "Org N",
              codes: ["TCCCCC"],
              collectionOrders: 9,
              fullOrders: 0,
              reason: "Pacote de pedidos não cadastrado",
            },
          ],
        },
      })
    );
    for (const text of [
      "1.500",
      "Sem excedente, arquivo não gerado",
      "Org P (sem código T): 7 de COLETA. Sem TotvsCode cadastrado",
      "Geração bloqueada",
      "Org C (TBBBBB): Dois planos",
      "Org N (TCCCCC): consumo Coleta 9, Full 0",
      "Cliente SA (TAAAAA): 1.500 em Business - FULL - EXCEDENTE.xlsx",
      "Full somado na Coleta",
      "Cliente SA (TAAAAA): 300 de Full em 1.500 no total",
      "Reimporte os meses",
    ])
      expect(html).toContain(text);
  });

  it("preserva limites e tarifas zero sem transformar ausências em zero", () => {
    mocks.report.data!.rows = [
      row("zero", {
        collectionPackage: 0,
        fullPackage: 0,
        collectionOrders: 0,
        fullOrders: 0,
        collectionPriceCents: 0,
        fullPriceCents: 0,
      }),
    ];
    const zero = cells(normalized(render()));
    expect(zero.slice(5, 11)).toEqual(["0", "0", "0", "0", "0", "0"]);
    expect(zero.slice(11)).toEqual(["R$ 0,00", "R$ 0,00", "R$ 0,00"]);
    mocks.report.data!.rows = [
      row("missing", {
        collectionPackage: null,
        fullPackage: null,
        collectionOrders: null,
        fullOrders: null,
        collectionPriceCents: null,
        fullPriceCents: null,
      }),
    ];
    const html = render();
    const missing = cells(html);
    expect(missing.slice(5, 9)).toEqual(Array(4).fill("Não informado"));
    expect(missing.slice(9, 11)).toEqual(["Pendente", "Pendente"]);
    expect(missing[11]).toBe("Não informado");
    expect(missing[12]).toBe("");
    expect(missing[13]).toContain("Pendente");
    expect(body(html)).not.toContain("R$");
    expect(html).toContain("parcial · 1 organização pendente");
    expect(html).toContain("Totais parciais");
  });

  it("mostra franquia compartilhada sem duplicar limite e mantém tarifa Full vazia no fallback", () => {
    mocks.report.data!.rows = [
      row("shared", {
        collectionPackage: 100,
        fullPackage: null,
        collectionPriceCents: 125,
        fullPriceCents: null,
      }),
    ];
    const html = render();
    const values = cells(html);
    expect(values[5]).toBe("100");
    expect(values[6]).toContain("Compartilhado com Coleta");
    expect(values[6]).not.toContain("100");
    expect(values[12]).toBe("");
    expect(body(html)).toContain('title="Usa tarifa Coleta"');
    expect(normalized(values[11])).toBe("R$ 1,25");
  });

  it("conflito Full não recebe tooltip de fallback; pendência fica laranja com motivo e valor pendente", () => {
    mocks.report.data!.rows = [
      row("conflict", {
        fullPriceCents: null,
        fullPriceConflict: true,
        pricingIssues: ["Tarifas Full divergentes"],
      }),
    ];
    const html = render();
    expect(body(html)).toContain("bg-orange-50");
    expect(body(html)).toContain("Pendências: Tarifas Full divergentes");
    expect(body(html)).not.toContain("Usa tarifa Coleta");
    expect(cells(html)[12]).toBe("");
    expect(cells(html)[13]).toContain("Pendente");
    expect(html).toContain("1 com pendências");
  });

  it("totais separam valores conhecidos e indicam consumo/excedente/valor parcial", () => {
    mocks.report.data!.rows = [
      row("known"),
      row("unknown", { collectionOrders: null, fullOrders: null }),
    ];
    const html = normalized(render());
    expect(html).toContain("Consumo total: 25");
    expect(html).toContain("Excedente total: 5");
    expect(html).toContain('aria-label="Total valor conhecido">R$ 8,50');
    expect(html.match(/parcial · 1 organização pendente/g)?.length).toBe(7);
    expect(html).toContain('class="sticky top-0');
    expect(html).toContain('class="sticky bottom-0');
    expect(html.match(/<table\b/g)?.length).toBe(1);
    expect(html).not.toContain('data-slot="table-container"');
    expect(html).toContain("overflow-auto");
  });

  it.each(["loading", "pending", "error", "mismatch"])(
    "oculta dados antigos no estado %s",
    state => {
      if (state === "loading") mocks.report.isLoading = true;
      if (state === "pending") mocks.report.isPending = true;
      if (state === "error") mocks.report.isError = true;
      if (state === "mismatch") mocks.report.data!.month = "2026-10";
      const html = render();
      expect(html).not.toContain("Organização 1");
      expect(html).not.toContain("1 de 1 organizações");
      expect(html).not.toContain("Total exibido");
      expect(html).toContain(
        state === "error" ? "Tentar novamente" : "Carregando prévia"
      );
    }
  );

  it("trata calendário vazio, carregamento e erro sem habilitar relatório", () => {
    mocks.months.data = { months: [], latestMonth: null };
    expect(render()).toContain(
      "Nenhum mês com base diária disponível e liberada"
    );
    expect(mocks.reportQuery.mock.lastCall?.[1]).toMatchObject({
      enabled: false,
    });
    mocks.months.isLoading = true;
    expect(render()).toContain("Carregando meses disponíveis");
    mocks.months.isLoading = false;
    mocks.months.isError = true;
    const html = render();
    expect(html).toContain("Não foi possível carregar os meses disponíveis");
    expect(html).toContain("Tentar novamente");
    expect(html).not.toContain("Organização 1");
  });
});

// Execute the actual TSX component and its event handlers with isolated hooks.
// Mirrors orderPackagesInteraction.test.ts: no DOM, server or network access.
const source = readFileSync(
  new URL(
    "../client/src/pages/reports/ExcessOrdersReport.tsx",
    import.meta.url
  ),
  "utf8"
);
const ast = ts.createSourceFile(
  "ExcessOrdersReport.tsx",
  source,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX
);
const importedNames = ast.statements
  .filter(ts.isImportDeclaration)
  .flatMap(node => {
    const bindings = node.importClause?.namedBindings;
    return bindings && ts.isNamedImports(bindings)
      ? bindings.elements
          .filter(entry => !entry.isTypeOnly)
          .map(entry => entry.name.text)
      : [];
  });
const executable =
  ts.transpileModule(
    ast.statements
      .filter(node => !ts.isImportDeclaration(node))
      .map(node => node.getText(ast))
      .join("\n"),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React,
      },
    }
  ).outputText + "\nglobalThis.renderComponent = ExcessOrdersReport;";

type Element = { type: string; props: Record<string, any>; children: any[] };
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
function harness() {
  const state: any[] = [];
  let index = 0;
  const context = vm.createContext({
    ...Object.fromEntries(importedNames.map(name => [name, name])),
    ...excessHelpers,
    exports: {},
    useId: () => "test-report",
    useMemo: (factory: () => unknown) => factory(),
    useState: (initial: any) => {
      const key = index++;
      if (!(key in state))
        state[key] = typeof initial === "function" ? initial() : initial;
      return [
        state[key],
        (next: any) => {
          state[key] = typeof next === "function" ? next(state[key]) : next;
        },
      ];
    },
    trpc: {
      excessOrders: {
        months: { useQuery: () => mocks.months },
        report: {
          useQuery: (...args: unknown[]) => {
            mocks.reportQuery(...args);
            return mocks.report;
          },
        },
      },
    },
    React: {
      createElement: (type: any, props: any, ...children: any[]) =>
        typeof type === "function"
          ? type({ ...props, children })
          : { type, props: props || {}, children },
    },
    fetch: () => {
      throw new Error("Network forbidden");
    },
  });
  vm.runInContext(executable, context);
  let tree: Element;
  const renderTree = () => {
    index = 0;
    tree = context.renderComponent();
    return tree;
  };
  const nodes = () => flatten(tree);
  const input = (suffix: string) =>
    nodes().find(node => node.props.id === `test-report-${suffix}`)!;
  const button = (label: string) =>
    nodes().find(
      node => ["Button", "button"].includes(node.type) && text(node) === label
    )!;
  const change = (suffix: string, value: string) => {
    input(suffix).props.onChange({ target: { value } });
    renderTree();
  };
  const toggle = (label: string, checked: boolean) => {
    nodes()
      .find(node => node.type === "label" && text(node).trim() === label)!
      .children.flat(Infinity)
      .find((node: any) => node?.type === "input")
      .props.onChange({ target: { checked } });
    renderTree();
  };
  const bodyText = () => text(nodes().find(node => node.type === "tbody"));
  renderTree();
  return {
    render: renderTree,
    nodes,
    button,
    change,
    toggle,
    bodyText,
    text: () => text(tree),
  };
}

describe("pedidos excedentes: interação real do componente em VM", () => {
  it("busca por nome/cliente/código, combina filtros e recalcula contagens e totais", () => {
    mocks.report.data!.rows = [
      row("1", {
        organizationName: "Órbita",
        clientNames: ["Loja Açaí"],
        codes: ["TABC", "TX2"],
      }),
      row("2", { plan: null, collectionOrders: 0, fullOrders: 0 }),
      row("3", {
        plan: "Básico",
        fullPriceCents: null,
        fullPriceConflict: true,
        pricingIssues: ["Conflito"],
      }),
    ];
    const h = harness();
    for (const term of ["orbita", "acai", "tx2"]) {
      h.change("search", term);
      expect(h.bodyText()).toContain("Órbita");
      expect(h.bodyText()).not.toContain("Organização 2");
      expect(h.text()).toContain("1 de 3 organizações");
      expect(h.text().replace(/\u00a0/g, " ")).toContain("R$ 8,50");
    }
    h.change("search", "");
    h.change("plan", "__none__");
    expect(h.bodyText()).toContain("Organização 2");
    expect(h.bodyText()).not.toContain("Órbita");
    h.toggle("Somente excedentes", true);
    expect(h.bodyText()).toContain("Nenhuma organização encontrada");
    h.change("plan", "all");
    expect(h.bodyText()).toContain("Órbita");
    expect(h.bodyText()).not.toContain("Organização 2");
    h.toggle("Com pendências", true);
    expect(h.bodyText()).toContain("Organização 3");
    expect(h.bodyText()).not.toContain("Órbita");
    expect(h.text()).toContain("1 de 3 organizações");
    expect(h.text()).toContain("parcial · 1 organização pendente");
    h.change("plan", "Avançado");
    expect(h.bodyText()).toContain("Nenhuma organização encontrada");
    h.button("Limpar filtros").props.onClick();
    h.render();
    expect(h.text()).toContain("3 de 3 organizações");
  });

  it("troca mês por clique/teclado, não vaza mês anterior e mantém foco", () => {
    const h = harness();
    const focus = vi.fn();
    const scrollIntoView = vi.fn();
    const querySelector = vi.fn(() => ({ focus, scrollIntoView }));
    const preventDefault = vi.fn();
    const current = h
      .nodes()
      .find(node => node.props["data-month"] === "2026-11")!;
    current.props.onKeyDown({
      key: "ArrowRight",
      preventDefault,
      currentTarget: { parentElement: { querySelector } },
    });
    h.render();
    expect(preventDefault).toHaveBeenCalled();
    expect(querySelector).toHaveBeenCalledWith('button[data-month="2026-10"]');
    expect(focus).toHaveBeenCalled();
    expect(scrollIntoView).toHaveBeenCalledWith({
      block: "nearest",
      inline: "nearest",
    });
    expect(mocks.reportQuery.mock.lastCall?.[0]).toEqual({
      month: "2026-10",
      allocation: "coleta-first",
    });
    expect(h.text()).toContain("Carregando prévia de outubro de 2026");
    expect(h.text()).not.toContain("Organização 1");
    mocks.report.data = { month: "2026-10", rows: [row("October")] };
    h.render();
    expect(h.bodyText()).toContain("Organização October");
    const october = h
      .nodes()
      .find(node => node.props["data-month"] === "2026-10")!;
    for (const key of ["Home", "End", "ArrowLeft"]) {
      october.props.onKeyDown({
        key,
        preventDefault,
        currentTarget: { parentElement: { querySelector } },
      });
      h.render();
    }
    h.nodes()
      .find(node => node.props["data-month"] === "2026-11")!
      .props.onClick();
    h.render();
    expect(h.text()).not.toContain("Organização October");
  });

  it("retry usa somente consulta correspondente e diferencia vazio do filtro", () => {
    mocks.months.isError = true;
    const h = harness();
    h.button("Tentar novamente").props.onClick();
    expect(mocks.months.refetch).toHaveBeenCalledTimes(1);
    expect(mocks.report.refetch).not.toHaveBeenCalled();
    mocks.months.isError = false;
    mocks.report.isError = true;
    h.render();
    h.button("Tentar novamente").props.onClick();
    expect(mocks.report.refetch).toHaveBeenCalledTimes(1);
    mocks.report.isError = false;
    mocks.report.data!.rows = [];
    h.render();
    expect(h.bodyText()).toContain(
      "Nenhuma organização disponível para este mês"
    );
    expect(h.text()).toContain("0 de 0 organizações");
  });
});
