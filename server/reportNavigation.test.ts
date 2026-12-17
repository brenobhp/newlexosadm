import React from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";

const mocks = vi.hoisted(() => ({
  role: "admin",
  collapsed: false,
  mobile: false,
  closeMobile: vi.fn(),
  reportLinks: [] as Array<{ href: string; onClick?: (event: unknown) => void }>,
}));

vi.stubGlobal("React", React);
vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() });
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: { role: mocks.role, name: "Navegação" }, loading: false, logout: vi.fn() }),
}));
vi.mock("@/hooks/useMobile", () => ({ useIsMobile: () => mocks.mobile }));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    totvs: {
      cancelledClientsReport: {
        useQuery: () => ({ data: { rows: [], months: [] }, isLoading: false, isError: false }),
      },
    },
  },
}));
vi.mock("@/pages/reports/ExcessOrdersReport", () => ({
  default: () => React.createElement("div", { "data-report": "excess" }, "Pedidos excedentes"),
}));

// Renderização Node apenas: sem DOM, browser, sessão real ou conexão com DB.
vi.mock("@/components/ui/sidebar", () => {
  const Wrapper = ({ children }: { children?: React.ReactNode }) => React.createElement("div", null, children);
  const MenuButton = ({ children, asChild, isActive, ...props }: any) => {
    const attributes = { "data-active": isActive, "aria-label": props["aria-label"] };
    if (asChild) {
      if (children.props.href?.startsWith("/relatorios")) mocks.reportLinks.push(children.props);
      return React.cloneElement(children, attributes);
    }
    return React.createElement("button", attributes, children);
  };
  return {
    Sidebar: Wrapper,
    SidebarContent: Wrapper,
    SidebarFooter: Wrapper,
    SidebarHeader: Wrapper,
    SidebarInset: Wrapper,
    SidebarMenu: Wrapper,
    SidebarMenuButton: MenuButton,
    SidebarMenuItem: Wrapper,
    SidebarMenuSub: Wrapper,
    SidebarMenuSubButton: MenuButton,
    SidebarMenuSubItem: Wrapper,
    SidebarProvider: Wrapper,
    SidebarTrigger: () => React.createElement("button", { "aria-label": "Alternar navegação" }),
    useSidebar: () => ({
      state: mocks.collapsed ? "collapsed" : "expanded",
      toggleSidebar: vi.fn(),
      setOpenMobile: mocks.closeMobile,
    }),
  };
});
vi.mock("@/components/ui/dropdown-menu", () => {
  const Wrapper = ({ children }: { children?: React.ReactNode }) => React.createElement("div", null, children);
  return {
    DropdownMenu: Wrapper,
    DropdownMenuContent: Wrapper,
    DropdownMenuItem: Wrapper,
    DropdownMenuSeparator: () => null,
    DropdownMenuTrigger: Wrapper,
  };
});

import Relatorios, { reportNavigationItems } from "../client/src/pages/Relatorios";
import CancelledClientsReport from "../client/src/pages/reports/CancelledClientsReport";
import DashboardLayout from "../client/src/components/DashboardLayout";

const render = (path: string, children: React.ReactNode) => {
  const hook = (): [string, (path: string) => void] => [path, vi.fn()];
  return renderToStaticMarkup(React.createElement(Router, { hook, children }));
};
const renderReports = (path: string) => render(path, React.createElement(Relatorios));
const renderSidebar = (path: string) => render(path, React.createElement(DashboardLayout, null, "Conteúdo"));
const reportNav = (html: string) => html.match(/<nav aria-label="Relatórios"[\s\S]*?<\/nav>/)?.[0] ?? "";
const currentLink = (html: string, path: string) => new RegExp(`<a(?=[^>]*href="${path}")(?=[^>]*aria-current="page")[^>]*>`).test(html);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.role = "admin";
  mocks.collapsed = false;
  mocks.mobile = false;
  mocks.reportLinks = [];
});

describe("navegação de Relatórios sem banco", () => {
  it.each(["/relatorios", "/relatorios/clientes-cancelados", "/relatorios/clientes-cancelados/"])(
    "%s mantém Clientes cancelados como relatório ativo",
    path => {
      const html = renderReports(path);
      expect(html).toContain("Nenhum cancelamento encontrado");
      expect(html).not.toContain('data-report="excess"');
      expect(currentLink(reportNav(html), "/relatorios/clientes-cancelados")).toBe(true);
      expect(currentLink(reportNav(html), "/relatorios/pedidos-excedentes")).toBe(false);
    },
  );

  it("abre Pedidos excedentes com links internos acessíveis", () => {
    const html = renderReports("/relatorios/pedidos-excedentes");
    expect(html).toContain('data-report="excess"');
    expect(html).not.toContain("Nenhum cancelamento encontrado");
    for (const item of reportNavigationItems) expect(reportNav(html)).toContain(`href="${item.path}"`);
    expect(currentLink(reportNav(html), "/relatorios/pedidos-excedentes")).toBe(true);
    expect(currentLink(reportNav(html), "/relatorios/clientes-cancelados")).toBe(false);
    expect(reportNav(html)).toContain("focus-visible:ring-2");
    expect(reportNav(html)).toContain("flex-wrap");
  });

  it.each(["/relatorios", "/relatorios/clientes-cancelados", "/relatorios/pedidos-excedentes"])(
    "sidebar mantém ambos submenus e seleção em %s",
    path => {
      const html = renderSidebar(path);
      for (const item of reportNavigationItems) expect(html).toContain(`href="${item.path}"`);
      expect(currentLink(html, path === "/relatorios" ? "/relatorios/clientes-cancelados" : path)).toBe(true);
    },
  );

  it("sidebar recolhida oferece ambos relatórios no dropdown pelo ícone rotulado", () => {
    mocks.collapsed = true;
    const html = renderSidebar("/relatorios/pedidos-excedentes");
    expect(html).toContain('aria-label="Relatórios"');
    for (const item of reportNavigationItems) expect(html).toContain(`href="${item.path}"`);
    expect(currentLink(html, "/relatorios/pedidos-excedentes")).toBe(true);
  });

  it("mobile mantém submenus mesmo com desktop recolhido e fecha painel ao navegar", () => {
    mocks.mobile = true;
    mocks.collapsed = true;
    renderSidebar("/relatorios");
    const excessLink = mocks.reportLinks.find(item => item.href === "/relatorios/pedidos-excedentes");
    expect(excessLink?.onClick).toBeTypeOf("function");
    excessLink?.onClick?.({ button: 0 });
    expect(mocks.closeMobile).toHaveBeenCalledWith(false);
    mocks.closeMobile.mockClear();
    excessLink?.onClick?.({ button: 0, ctrlKey: true });
    expect(mocks.closeMobile).not.toHaveBeenCalled();
  });

  it("viewer lê relatórios sem copiar e sem Analytics no menu", () => {
    mocks.role = "viewer";
    const html = renderReports("/relatorios/clientes-cancelados");
    expect(html).toContain("Nenhum cancelamento encontrado");
    expect(html).not.toContain("Copiar para Google Sheets");
    const sidebar = renderSidebar("/relatorios");
    expect(sidebar).not.toContain("Analytics");
    expect(sidebar).not.toContain("Administração");
    for (const item of reportNavigationItems) expect(sidebar).toContain(`href="${item.path}"`);
  });

  it("perfis autorizados mantêm botão de cópia do relatório antigo", () => {
    for (const role of ["admin", "contract_admin", "user"]) {
      mocks.role = role;
      expect(render("/relatorios", React.createElement(CancelledClientsReport))).toContain("Copiar para Google Sheets");
    }
  });

  it("registra novas rotas, mantém alias, guards e rotas administrativas", () => {
    const app = readFileSync(new URL("../client/src/App.tsx", import.meta.url), "utf8");
    const manifest = JSON.parse(readFileSync(new URL("../client/public/manus-routes.json", import.meta.url), "utf8"));
    const routes = ["/relatorios", ...reportNavigationItems.map(item => item.path)];
    for (const path of routes) {
      expect(app).toContain(`<Route path="${path}" component={Relatorios} />`);
      expect(manifest.routes.some((route: { path: string }) => route.path === path)).toBe(true);
    }
    expect(app).toContain('if (user?.role === "viewer") return <NotFound />;');
    expect(app).toContain('<Route path="/analytics" component={AnalyticsGuard} />');
    expect(app).toContain('<AdminGuard allowOrderPackages><AdminImportacao /></AdminGuard>');
    for (const path of ["usuarios", "agrupadores", "organizacoes", "planos", "configuracoes", "status-atualizacao"]) {
      expect(app).toContain(`<Route path="/admin/${path}"><AdminGuard>`);
    }
  });
});
