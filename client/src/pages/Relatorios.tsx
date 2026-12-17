import { FileBarChart2 } from "lucide-react";
import { Link, useLocation } from "wouter";
import CancelledClientsReport from "./reports/CancelledClientsReport";
import ExcessOrdersReport from "./reports/ExcessOrdersReport";

export const reportNavigationItems = [
  { id: "cancelled", label: "Clientes cancelados", path: "/relatorios/clientes-cancelados" },
  { id: "excess", label: "Pedidos excedentes", path: "/relatorios/pedidos-excedentes" },
] as const;

export default function Relatorios() {
  const [location] = useLocation();
  const currentPath = location.replace(/\/+$/, "");
  const isExcessOrders = currentPath === "/relatorios/pedidos-excedentes";
  const activeReport = isExcessOrders ? "excess" : "cancelled";

  return (
    <div className="min-w-0 space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <FileBarChart2 aria-hidden="true" className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-semibold tracking-tight">Relatórios</h1>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">Relatórios operacionais e financeiros do ADM Lexos.</p>
      </div>

      <nav aria-label="Relatórios" className="flex flex-wrap gap-2 border-b pb-3">
        {reportNavigationItems.map((item) => (
          <Link
            key={item.id}
            href={item.path}
            aria-current={activeReport === item.id ? "page" : undefined}
            className={`inline-flex min-h-10 items-center rounded-md px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
              activeReport === item.id
                ? "bg-primary text-primary-foreground"
                : "bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
          >
            {item.label}
          </Link>
        ))}
      </nav>

      {isExcessOrders ? <ExcessOrdersReport /> : <CancelledClientsReport />}
    </div>
  );
}
