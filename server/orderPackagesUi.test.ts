import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  canManageOrderPackages,
  formatOrderPackageOrders,
  getOrderPackagesImportTextError,
  parseOrderPackageOrders,
} from "../client/src/lib/orderPackages";

const mocks = vi.hoisted(() => {
  const record = {
    id: 9, organizacaoId: "org-1", orders: 0, previousOrders: 1000,
    actorUserId: 5, actorName: "Responsável", actorEmail: "responsavel@example.test",
    source: "import", createdAt: 1796730000000,
  };
  const mutation = () => ({ isPending: false, isError: false, data: undefined, error: null, reset: vi.fn(), mutate: vi.fn(), mutateAsync: vi.fn() });
  return {
    role: "contract_admin",
    record,
    current: { data: record as typeof record | null, isPending: false, isError: false, isFetching: false, error: null as { message: string } | null, refetch: vi.fn() },
    history: { data: { items: [record], nextCursor: null }, isPending: false, isError: false, isFetching: false, refetch: vi.fn() },
    currentQuery: vi.fn(), historyQuery: vi.fn(), previewMutation: vi.fn(mutation), commitMutation: vi.fn(mutation), appendMutation: vi.fn(mutation),
  };
});

vi.stubGlobal("React", React);
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: { role: mocks.role }, loading: false }) }));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({ orderPackages: { current: { invalidate: vi.fn(), setData: vi.fn() }, history: { invalidate: vi.fn() } } }),
    orderPackages: {
      current: { useQuery: (...args: unknown[]) => { mocks.currentQuery(...args); return mocks.current; } },
      history: { useQuery: (...args: unknown[]) => { mocks.historyQuery(...args); return mocks.history; } },
      append: { useMutation: mocks.appendMutation },
      previewImport: { useMutation: mocks.previewMutation },
      commitImport: { useMutation: mocks.commitMutation },
    },
    // Deliberadamente sem namespace importacao: montar abas antigas causaria falha.
  },
}));
vi.mock("@/components/ui/dialog", () => {
  const Wrapper = ({ children }: { children?: React.ReactNode }) => React.createElement("div", null, children);
  return {
    Dialog: Wrapper, DialogContent: Wrapper, DialogHeader: Wrapper, DialogTitle: Wrapper, DialogDescription: Wrapper,
    useDialogComposition: () => ({ justEndedComposing: () => false, setComposing: vi.fn(), markCompositionEnd: vi.fn() }),
  };
});
vi.mock("@/pages/NotFound", () => ({ default: () => React.createElement("div", null, "Acesso não permitido") }));

import OrganizationOrderPackages from "../client/src/components/OrganizationOrderPackages";
import OrderPackagesImportTab from "../client/src/components/OrderPackagesImportTab";
import AdminImportacao from "../client/src/pages/admin/Importacao";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.role = "contract_admin";
  mocks.current.data = mocks.record;
  mocks.current.isPending = false;
  mocks.current.isError = false;
  mocks.current.error = null;
});

const render = (component: React.ElementType, props = {}) => renderToStaticMarkup(React.createElement(component, props));

describe("pacotes de pedidos: validação do cliente", () => {
  it("distingue zero de vazio e aceita inteiros brasileiros", () => {
    expect(parseOrderPackageOrders("0")).toEqual({ valid: true, orders: 0 });
    expect(parseOrderPackageOrders(" 1.000 ")).toEqual({ valid: true, orders: 1000 });
    expect(parseOrderPackageOrders("2147483647")).toEqual({ valid: true, orders: 2147483647 });
    expect(parseOrderPackageOrders("2.147.483.647")).toEqual({ valid: true, orders: 2147483647 });
    for (const text of ["", " ", "-1", "1.5", "1,5", "1e3", "2147483648", "NaN"]) {
      expect(parseOrderPackageOrders(text).valid, text).toBe(false);
    }
    expect(formatOrderPackageOrders(0)).toBe("0");
    expect(formatOrderPackageOrders(null)).toBe("Não cadastrado");
  });

  it("valida limites sem descartar linhas com erros", () => {
    expect(getOrderPackagesImportTextError("Código do cliente\tPacote de pedidos\nT1\t0")).toBeNull();
    expect(getOrderPackagesImportTextError("Organização ID\tPacote de pedidos\norg-1\t0")).toBeNull();
    expect(getOrderPackagesImportTextError("\torg-1\t0\nT1\t\t1000")).toBeNull();
    expect(getOrderPackagesImportTextError("Código do cliente\tPacote de pedidos\nT1\t\nT2\t1000")).toBeNull();
    expect(getOrderPackagesImportTextError("x".repeat(100001))).toContain("100000");
    expect(getOrderPackagesImportTextError(Array(501).fill("T1\t\t0").join("\n"))).toContain("500");
    expect(getOrderPackagesImportTextError("Código do cliente\tPacote de pedidos\n" + Array(500).fill("T1\t0").join("\n"))).toBeNull();
  });

  it("limita gestão a admin e contract_admin", () => {
    for (const role of ["admin", "contract_admin"]) expect(canManageOrderPackages(role)).toBe(true);
    for (const role of ["user", "viewer", "", null, undefined]) expect(canManageOrderPackages(role)).toBe(false);
  });
});

describe("pacotes de pedidos: apresentação e permissões", () => {
  it("mostra zero atual e histórico com autor, antes/depois, origem e data local", () => {
    const html = render(OrganizationOrderPackages, { organizacaoId: "org-1" });
    expect(html).toContain("Pedidos inclusos no plano");
    expect(html).toContain("Responsável");
    expect(html).toContain("responsavel@example.test");
    expect(html).toContain("1.000");
    expect(html).toContain("Importação");
    expect(html).toContain("Data e hora (local)");
    expect(html).toContain("Histórico de versões");
    expect(html).toContain("Editar pacote");
    expect(html).toContain("Anterior");
    expect(html).toContain("Próxima");
    expect(mocks.historyQuery).toHaveBeenCalledWith({ organizacaoId: "org-1", cursor: undefined, limit: 20 }, { enabled: false });
  });

  it("mostra cadastro vazio e botão de adicionar sem converter null em zero", () => {
    mocks.current.data = null;
    const html = render(OrganizationOrderPackages, { organizacaoId: "org-1" });
    expect(html).toContain("Não cadastrado");
    expect(html).toContain("Adicionar pacote");
  });

  it.each(["user", "viewer"])("%s lê histórico sem edição ou importação", role => {
    mocks.role = role;
    const html = render(OrganizationOrderPackages, { organizacaoId: "org-1" });
    expect(html).toContain("Histórico de versões");
    expect(html).not.toContain("Editar pacote");
    expect(html).not.toContain("Adicionar pacote");
    expect(render(OrderPackagesImportTab)).toContain("Seu perfil não permite importar");
    expect(render(AdminImportacao)).toContain("Acesso não permitido");
  });

  it("renderiza estado de erro com retentativa e carregamento", () => {
    mocks.current.isError = true;
    mocks.current.error = { message: "Falha simulada" };
    expect(render(OrganizationOrderPackages, { organizacaoId: "org-1" })).toContain("Tentar novamente");
    mocks.current.isError = false;
    mocks.current.isPending = true;
    expect(render(OrganizationOrderPackages, { organizacaoId: "org-1" })).toContain("data-slot=\"skeleton\"");
  });

  it("contract_admin monta somente pacotes, sem hooks das outras importações", () => {
    const html = render(AdminImportacao);
    expect(html).toContain("Pacotes de pedidos");
    expect(html).toContain("somente pacotes de pedidos");
    expect(html).not.toContain("Receita Contábil");
    expect(html).not.toContain("Vendas Diárias");
    expect(html).not.toContain("Tipo Contrato");
    expect(mocks.previewMutation).toHaveBeenCalledTimes(1);
    expect(mocks.commitMutation).toHaveBeenCalledTimes(1);
    expect(html).not.toContain("exportar");
  });
});
