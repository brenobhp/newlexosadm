import { useAuth } from "@/_core/hooks/useAuth";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { getLoginUrl } from "@/const";
import { useIsMobile } from "@/hooks/useMobile";
import {
  LayoutDashboard,
  LogOut,
  PanelLeft,
  Upload,
  Users,
  Layers,
  Building2,
  Shield,
  Package,
  BarChart3,
  FileSpreadsheet,
  FileText,
  Receipt,
  Settings,
  Activity,
  CircleDollarSign,
} from "lucide-react";
import { CSSProperties, useEffect, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { Link, useLocation } from "wouter";
import { reportNavigationItems } from "@/pages/Relatorios";
import { DashboardLayoutSkeleton } from "./DashboardLayoutSkeleton";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";

const mainMenuItems = [
  { icon: LayoutDashboard, label: "Clientes", path: "/" },
  { icon: Building2, label: "Organizações Hub", path: "/organizacoes-hub" },
  { icon: Shield, label: "Unidades TOTVS", path: "/unidades-totvs" },
  { icon: BarChart3, label: "Analytics", path: "/analytics" },
];

const adminMenuItems = [
  { icon: Upload, label: "Importação", path: "/admin/importacao" },
  { icon: Users, label: "Usuários", path: "/admin/usuarios" },
  { icon: Package, label: "Tipo Contrato", path: "/admin/planos" },
  { icon: Layers, label: "Agrupadores", path: "/admin/agrupadores" },
  { icon: Building2, label: "Organizações", path: "/admin/organizacoes" },
  { icon: Settings, label: "Configurações", path: "/admin/configuracoes" },
  { icon: Activity, label: "Status Atualização", path: "/admin/status-atualizacao" },
];

const SIDEBAR_WIDTH_KEY = "sidebar-width";
const DEFAULT_WIDTH = 260;
const MIN_WIDTH = 200;
const MAX_WIDTH = 400;

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = localStorage.getItem(SIDEBAR_WIDTH_KEY);
    return saved ? parseInt(saved, 10) : DEFAULT_WIDTH;
  });
  const { loading, user } = useAuth();

  useEffect(() => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, sidebarWidth.toString());
  }, [sidebarWidth]);

  if (loading) {
    return <DashboardLayoutSkeleton />;
  }

  if (!user) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <div className="flex flex-col items-center gap-8 p-8 max-w-md w-full">
          <div className="flex flex-col items-center gap-4">
            <div className="h-12 w-12 rounded-xl bg-primary/10 flex items-center justify-center">
              <Shield className="h-6 w-6 text-primary" />
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-center text-foreground">
              ADM Lexos
            </h1>
            <p className="text-sm text-muted-foreground text-center max-w-sm leading-relaxed">
              Acesse sua conta para gerenciar clientes, contratos e receitas.
            </p>
          </div>
          <Button
            onClick={() => {
              window.location.href = getLoginUrl();
            }}
            size="lg"
            className="w-full shadow-lg hover:shadow-xl transition-all"
          >
            Entrar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <SidebarProvider
      style={
        {
          "--sidebar-width": `${sidebarWidth}px`,
        } as CSSProperties
      }
    >
      <DashboardLayoutContent setSidebarWidth={setSidebarWidth}>
        {children}
      </DashboardLayoutContent>
    </SidebarProvider>
  );
}

type DashboardLayoutContentProps = {
  children: React.ReactNode;
  setSidebarWidth: (width: number) => void;
};

function DashboardLayoutContent({
  children,
  setSidebarWidth,
}: DashboardLayoutContentProps) {
  const { user, logout } = useAuth();
  const [location, setLocation] = useLocation();
  const { state, toggleSidebar, setOpenMobile } = useSidebar();
  const isMobile = useIsMobile();
  const isCollapsed = state === "collapsed" && !isMobile;
  const [isResizing, setIsResizing] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const isAdmin = user?.role === "admin";
  const isContractAdmin = user?.role === "contract_admin";
  const isViewer = user?.role === "viewer";
  const isAdminSection = location.startsWith("/admin");
  const reportPath = location.replace(/\/+$/, "");
  const isReportsSection = reportPath === "/relatorios" || reportPath.startsWith("/relatorios/");
  const activeReportPath = reportPath === "/relatorios" ? "/relatorios/clientes-cancelados" : reportPath;

  const closeReportNavigation = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (isMobile && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      setOpenMobile(false);
    }
  };

  useEffect(() => {
    if (isCollapsed) {
      setIsResizing(false);
    }
  }, [isCollapsed]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;
      const sidebarLeft = sidebarRef.current?.getBoundingClientRect().left ?? 0;
      const newWidth = e.clientX - sidebarLeft;
      if (newWidth >= MIN_WIDTH && newWidth <= MAX_WIDTH) {
        setSidebarWidth(newWidth);
      }
    };
    const handleMouseUp = () => setIsResizing(false);

    if (isResizing) {
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    }
    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isResizing, setSidebarWidth]);

  return (
    <>
      <div className="relative" ref={sidebarRef}>
        <Sidebar collapsible="icon" className="border-r-0" disableTransition={isResizing}>
          <SidebarHeader className="h-16 justify-center">
            <div className="flex items-center gap-3 px-2 transition-all w-full">
              <button
                onClick={toggleSidebar}
                className="h-8 w-8 flex items-center justify-center hover:bg-sidebar-accent rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
                aria-label="Alternar navegação"
              >
                <PanelLeft className="h-4 w-4 text-sidebar-foreground/70" />
              </button>
              {!isCollapsed ? (
                <span className="font-semibold text-sm tracking-tight text-sidebar-foreground truncate">
                  ADM Lexos
                </span>
              ) : null}
            </div>
          </SidebarHeader>

          <SidebarContent className="gap-0">
            {/* Main navigation */}
            <div className="px-3 py-2">
              {!isCollapsed && (
                <p className="text-[10px] font-medium uppercase tracking-widest text-sidebar-foreground/50 px-2 mb-1">
                  Principal
                </p>
              )}
              <SidebarMenu>
                {mainMenuItems
                  .filter((item) => !(isViewer && item.path === "/analytics"))
                  .map((item) => {
                  const isActive = location === item.path;
                  return (
                    <SidebarMenuItem key={item.path}>
                      <SidebarMenuButton
                        isActive={isActive}
                        onClick={() => setLocation(item.path)}
                        tooltip={item.label}
                        className="h-9 transition-all font-normal"
                      >
                        <item.icon className={`h-4 w-4 ${isActive ? "text-sidebar-primary" : ""}`} />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </div>

            {/* Faturamento & Contratos - visible for all users */}
            <div className="px-3 py-2 mt-2">
              {!isCollapsed && (
                <p className="text-[10px] font-medium uppercase tracking-widest text-sidebar-foreground/50 px-2 mb-1">
                  TOTVS
                </p>
              )}
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={location === "/totvs"}
                    onClick={() => setLocation("/totvs")}
                    tooltip="Faturamento"
                    className="h-9 transition-all font-normal"
                  >
                    <FileSpreadsheet className={`h-4 w-4 ${location === "/totvs" ? "text-sidebar-primary" : ""}`} />
                    <span>Faturamento</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={location === "/mrr"}
                    onClick={() => setLocation("/mrr")}
                    tooltip="MRR"
                    className="h-9 transition-all font-normal"
                  >
                    <CircleDollarSign className={`h-4 w-4 ${location === "/mrr" ? "text-sidebar-primary" : ""}`} />
                    <span>MRR</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  {isCollapsed ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <SidebarMenuButton
                          isActive={isReportsSection}
                          tooltip="Relatórios"
                          aria-label="Relatórios"
                          className="h-9 transition-all font-normal"
                        >
                          <FileSpreadsheet aria-hidden="true" className={`h-4 w-4 ${isReportsSection ? "text-sidebar-primary" : ""}`} />
                          <span>Relatórios</span>
                        </SidebarMenuButton>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent side="right" align="start" aria-label="Relatórios">
                        {reportNavigationItems.map((item) => (
                          <DropdownMenuItem key={item.path} asChild>
                            <Link href={item.path} aria-current={activeReportPath === item.path ? "page" : undefined}>
                              {item.label}
                            </Link>
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    <>
                      <SidebarMenuButton asChild isActive={isReportsSection} className="h-9 transition-all font-normal">
                        <Link href="/relatorios" onClick={closeReportNavigation}>
                          <FileSpreadsheet aria-hidden="true" className={`h-4 w-4 ${isReportsSection ? "text-sidebar-primary" : ""}`} />
                          <span>Relatórios</span>
                        </Link>
                      </SidebarMenuButton>
                      <SidebarMenuSub aria-label="Relatórios">
                        {reportNavigationItems.map((item) => (
                          <SidebarMenuSubItem key={item.path}>
                            <SidebarMenuSubButton asChild isActive={activeReportPath === item.path} className="h-9">
                              <Link
                                href={item.path}
                                aria-current={activeReportPath === item.path ? "page" : undefined}
                                onClick={closeReportNavigation}
                              >
                                <span>{item.label}</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </>
                  )}
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={location === "/contratos"}
                    onClick={() => setLocation("/contratos")}
                    tooltip="Contratos"
                    className="h-9 transition-all font-normal"
                  >
                    <FileText className={`h-4 w-4 ${location === "/contratos" ? "text-sidebar-primary" : ""}`} />
                    <span>Contratos</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={location === "/receita-contabil"}
                    onClick={() => setLocation("/receita-contabil")}
                    tooltip="Receita Contábil"
                    className="h-9 transition-all font-normal"
                  >
                    <Receipt className={`h-4 w-4 ${location === "/receita-contabil" ? "text-sidebar-primary" : ""}`} />
                    <span>Receita Contábil</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </div>

            {/* Admin navigation */}
            {isAdmin && (
              <div className="px-3 py-2 mt-2">
                {!isCollapsed && (
                  <div className="flex items-center gap-2 px-2 mb-1">
                    <p className="text-[10px] font-medium uppercase tracking-widest text-sidebar-foreground/50">
                      Administração
                    </p>
                    <Badge
                      variant="outline"
                      className="text-[9px] px-1.5 py-0 h-4 border-amber-500/30 text-amber-400 bg-amber-500/10"
                    >
                      Admin
                    </Badge>
                  </div>
                )}
                <SidebarMenu>
                  {adminMenuItems.map((item) => {
                    const isActive = location === item.path;
                    return (
                      <SidebarMenuItem key={item.path}>
                        <SidebarMenuButton
                          isActive={isActive}
                          onClick={() => setLocation(item.path)}
                          tooltip={item.label}
                          className="h-9 transition-all font-normal"
                        >
                          <item.icon className={`h-4 w-4 ${isActive ? "text-sidebar-primary" : ""}`} />
                          <span>{item.label}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </div>
            )}
            {isContractAdmin && (
              <div className="px-3 py-2 mt-2">
                {!isCollapsed && <p className="text-[10px] font-medium uppercase tracking-widest text-sidebar-foreground/50 px-2 mb-1">Pacotes de pedidos</p>}
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton isActive={location === "/admin/importacao"} onClick={() => setLocation("/admin/importacao")} tooltip="Importar pacotes" className="h-9 transition-all font-normal">
                      <Upload className={`h-4 w-4 ${location === "/admin/importacao" ? "text-sidebar-primary" : ""}`} />
                      <span>Importar pacotes</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </div>
            )}
          </SidebarContent>

          <SidebarFooter className="p-3">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-3 rounded-lg px-1 py-1 hover:bg-sidebar-accent/50 transition-colors w-full text-left group-data-[collapsible=icon]:justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Avatar className="h-8 w-8 border border-sidebar-border shrink-0">
                    <AvatarFallback className="text-xs font-medium bg-sidebar-accent text-sidebar-foreground">
                      {user?.name?.charAt(0).toUpperCase() || "U"}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0 group-data-[collapsible=icon]:hidden">
                    <p className="text-sm font-medium truncate leading-none text-sidebar-foreground">
                      {user?.name || "Usuário"}
                    </p>
                    <p className="text-[11px] text-sidebar-foreground/60 truncate mt-1" title={isContractAdmin ? "Administrador de Contratos" : undefined}>
                      {isAdmin ? "Administrador" : isContractAdmin ? "Administrador de Contratos" : isViewer ? "Visualizador" : "Usuário"}
                    </p>
                  </div>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem className="text-xs text-muted-foreground cursor-default">
                  {user?.email || ""}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={logout}
                  className="cursor-pointer text-destructive focus:text-destructive"
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  <span>Sair</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <div className="mt-2 text-[10px] text-muted-foreground/50 text-center select-all">
              v2.5.0
            </div>
          </SidebarFooter>
        </Sidebar>
        <div
          className={`absolute top-0 right-0 w-1 h-full cursor-col-resize hover:bg-primary/20 transition-colors ${isCollapsed ? "hidden" : ""}`}
          onMouseDown={() => {
            if (isCollapsed) return;
            setIsResizing(true);
          }}
          style={{ zIndex: 50 }}
        />
      </div>

      <SidebarInset>
        {/* Admin section indicator */}
        {isAdminSection && (
          <div className="border-b border-amber-500/20 bg-amber-50/50 px-6 py-2">
            <div className="flex items-center gap-2">
              <Shield className="h-3.5 w-3.5 text-amber-600" />
              <span className="text-xs font-medium text-amber-700">
                {isContractAdmin ? "Pacotes de pedidos" : "Área Administrativa"}
              </span>
            </div>
          </div>
        )}
        {isMobile && (
          <div className="flex border-b h-14 items-center justify-between bg-background/95 px-2 backdrop-blur supports-[backdrop-filter]:backdrop-blur sticky top-0 z-40">
            <div className="flex items-center gap-2">
              <SidebarTrigger aria-label="Alternar navegação" className="h-9 w-9 rounded-lg bg-background" />
            </div>
          </div>
        )}
        <main className="flex-1 p-6">{children}</main>
      </SidebarInset>
    </>
  );
}
