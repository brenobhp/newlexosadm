import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import DashboardLayout from "./components/DashboardLayout";
import Home from "./pages/Home";
import AdminImportacao from "./pages/admin/Importacao";
import AdminUsuarios from "./pages/admin/Usuarios";
import AdminAgrupadores from "./pages/admin/Agrupadores";
import AdminOrganizacoes from "./pages/admin/Organizacoes";
import AdminPlanos from "./pages/admin/Planos";
import Analytics from "./pages/Analytics";
import TotvsPage from "./pages/Totvs";
import ContratosPage from "./pages/Contratos";
import OrganizacoesHub from "./pages/OrganizacoesHub";
import ReceitaContabil from "./pages/ReceitaContabil";
import AdminConfiguracoes from "./pages/admin/Configuracoes";
import StatusAtualizacao from "./pages/StatusAtualizacao";
import UnidadesTotvs from "./pages/UnidadesTotvs";
import MrrPage from "./pages/Mrr";
import Relatorios from "./pages/Relatorios";
import { useAuth } from "./_core/hooks/useAuth";
import { canManageOrderPackages } from "./lib/orderPackages";
import type { ReactNode } from "react";

function AdminGuard({ children, allowOrderPackages = false }: { children: ReactNode; allowOrderPackages?: boolean }) {
  const { user } = useAuth();
  const allowed = allowOrderPackages ? canManageOrderPackages(user?.role) : user?.role === "admin";
  return allowed ? children : <NotFound />;
}

function AnalyticsGuard() {
  const { user } = useAuth();
  if (user?.role === "viewer") return <NotFound />;
  return <Analytics />;
}

function Router() {
  return (
    <DashboardLayout>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/analytics" component={AnalyticsGuard} />
        <Route path="/admin/importacao"><AdminGuard allowOrderPackages><AdminImportacao /></AdminGuard></Route>
        <Route path="/admin/usuarios"><AdminGuard><AdminUsuarios /></AdminGuard></Route>
        <Route path="/admin/agrupadores"><AdminGuard><AdminAgrupadores /></AdminGuard></Route>
        <Route path="/admin/organizacoes"><AdminGuard><AdminOrganizacoes /></AdminGuard></Route>
        <Route path="/admin/planos"><AdminGuard><AdminPlanos /></AdminGuard></Route>
        <Route path="/admin/configuracoes"><AdminGuard><AdminConfiguracoes /></AdminGuard></Route>
        <Route path="/admin/status-atualizacao"><AdminGuard><StatusAtualizacao /></AdminGuard></Route>
        <Route path="/organizacoes-hub" component={OrganizacoesHub} />
        <Route path="/unidades-totvs" component={UnidadesTotvs} />
        <Route path="/totvs" component={TotvsPage} />
        <Route path="/mrr" component={MrrPage} />
        <Route path="/relatorios" component={Relatorios} />
        <Route path="/relatorios/clientes-cancelados" component={Relatorios} />
        <Route path="/relatorios/pedidos-excedentes" component={Relatorios} />
        <Route path="/contratos" component={ContratosPage} />
        <Route path="/receita-contabil" component={ReceitaContabil} />
        <Route path="/404" component={NotFound} />
        <Route component={NotFound} />
      </Switch>
    </DashboardLayout>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <Toaster richColors duration={5000} />
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
