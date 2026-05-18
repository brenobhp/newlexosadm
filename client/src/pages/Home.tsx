import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { formatCurrency, formatMonthYear, sortReceitaChronologically } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  Search,
  ExternalLink,
  Filter,
  AlertTriangle,
} from "lucide-react";
import { useState, useMemo } from "react";

export default function Home() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<string>("nome");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [filter, setFilter] = useState<"lexos" | "todos">("lexos");
  const [statusFilter, setStatusFilter] = useState<"ativos" | "todos">("ativos");
  const [inconsistencia, setInconsistencia] = useState<string>("none");

  const { data, isLoading } = trpc.clientes.list.useQuery({
    page,
    pageSize: 50,
    search: search || undefined,
    sortBy,
    sortDir,
    filter,
    statusFilter,
  });

  const { data: inconsistencyCounts } = trpc.clientes.inconsistencias.useQuery();

  const { data: inconsistenciaClientes } = trpc.clientes.inconsistenciaClientes.useQuery(
    { type: inconsistencia },
    { enabled: inconsistencia !== "none" }
  );

  const totalPages = Math.ceil((data?.total || 0) / 50);

  // Filter data by inconsistency if selected
  const filteredData = useMemo(() => {
    if (!data?.data) return [];
    if (inconsistencia === "none" || !inconsistenciaClientes) return data.data;
    return data.data.filter((c: any) => inconsistenciaClientes.includes(c.codigo_t));
  }, [data?.data, inconsistencia, inconsistenciaClientes]);

  const handleSort = (col: string) => {
    if (sortBy === col) {
      setSortDir(sortDir === "asc" ? "desc" : "asc");
    } else {
      setSortBy(col);
      setSortDir("asc");
    }
  };

  const SortIndicator = ({ col }: { col: string }) => {
    if (sortBy !== col) return null;
    return <span className="ml-1 text-primary">{sortDir === "asc" ? "↑" : "↓"}</span>;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Clientes
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Visão consolidada de clientes, contratos e receita
          </p>
        </div>
        {data && (
          <Badge variant="secondary" className="text-xs font-normal">
            {inconsistencia !== "none" ? `${filteredData.length} de ${data.total}` : data.total} {data.total === 1 ? "cliente" : "clientes"}
          </Badge>
        )}
      </div>

      {/* Search & Filters */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Buscar por código, nome ou nome fantasia..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="pl-9 h-9"
          />
        </div>
        <Select
          value={filter}
          onValueChange={(val: "lexos" | "todos") => {
            setFilter(val);
            setPage(1);
          }}
        >
          <SelectTrigger size="sm" className="w-[170px]">
            <Filter className="h-3.5 w-3.5 mr-2 text-muted-foreground" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="lexos">Clientes Lexos</SelectItem>
            <SelectItem value="todos">Todos Clientes</SelectItem>
          </SelectContent>
        </Select>

        <Select
          value={statusFilter}
          onValueChange={(val: "ativos" | "todos") => {
            setStatusFilter(val);
            setPage(1);
          }}
        >
          <SelectTrigger size="sm" className="w-[150px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ativos">Ativos</SelectItem>
            <SelectItem value="todos">Todos Status</SelectItem>
          </SelectContent>
        </Select>

        {/* Inconsistency Filter */}
        <Select
          value={inconsistencia}
          onValueChange={(val: string) => {
            setInconsistencia(val);
          }}
        >
          <SelectTrigger size="sm" className="w-[320px]">
            <AlertTriangle className="h-3.5 w-3.5 mr-2 text-amber-500" />
            <SelectValue placeholder="Filtrar inconsistências" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Sem filtro de inconsistência</SelectItem>
            <SelectItem value="semReceita">
              Ativo sem receita contábil ({inconsistencyCounts?.semReceita ?? "..."})
            </SelectItem>
            <SelectItem value="semPlanoPrincipal">
              Sem plano principal ({inconsistencyCounts?.semPlanoPrincipal ?? "..."})
            </SelectItem>
            <SelectItem value="hubSemTenant">
              Hub sem Tenant ID ({inconsistencyCounts?.hubSemTenant ?? "..."})
            </SelectItem>
            <SelectItem value="hubSemPedidoColeta">
              Hub sem Pedido Coleta ({inconsistencyCounts?.hubSemPedidoColeta ?? "..."})
            </SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Table */}
      <div className="border rounded-lg bg-card overflow-hidden">
        {isLoading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 10 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-8"></TableHead>
                  <TableHead
                    className="cursor-pointer hover:text-foreground transition-colors text-xs font-medium"
                    onClick={() => handleSort("codigo_t")}
                  >
                    Código <SortIndicator col="codigo_t" />
                  </TableHead>
                  <TableHead
                    className="cursor-pointer hover:text-foreground transition-colors text-xs font-medium"
                    onClick={() => handleSort("nome")}
                  >
                    Nome <SortIndicator col="nome" />
                  </TableHead>
                  <TableHead className="text-xs font-medium">Produto</TableHead>
                  <TableHead
                    className="cursor-pointer hover:text-foreground transition-colors text-xs font-medium text-right"
                    onClick={() => handleSort("mrr_real")}
                  >
                    MRR <SortIndicator col="mrr_real" />
                  </TableHead>
                  <TableHead
                    className="cursor-pointer hover:text-foreground transition-colors text-xs font-medium text-right"
                    onClick={() => handleSort("valor_contrato")}
                  >
                    Valor Contrato <SortIndicator col="valor_contrato" />
                  </TableHead>
                  <TableHead className="text-xs font-medium text-center">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredData.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center py-12 text-muted-foreground">
                      Nenhum cliente encontrado
                    </TableCell>
                  </TableRow>
                )}
                {filteredData.map((cliente: any) => (
                  <ClienteRow
                    key={cliente.codigo_t}
                    cliente={cliente}
                    isExpanded={expandedRow === cliente.codigo_t}
                    onToggle={() =>
                      setExpandedRow(
                        expandedRow === cliente.codigo_t ? null : cliente.codigo_t
                      )
                    }
                  />
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && inconsistencia === "none" && (
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">
            Página {page} de {totalPages}
          </p>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              onClick={() => setPage(1)}
              disabled={page === 1}
            >
              <ChevronsLeft className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              onClick={() => setPage(page - 1)}
              disabled={page === 1}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              onClick={() => setPage(page + 1)}
              disabled={page === totalPages}
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              onClick={() => setPage(totalPages)}
              disabled={page === totalPages}
            >
              <ChevronsRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function ClienteRow({
  cliente,
  isExpanded,
  onToggle,
}: {
  cliente: any;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      <TableRow
        className="cursor-pointer hover:bg-accent/50 transition-colors"
        onClick={onToggle}
      >
        <TableCell className="w-8 px-3">
          {isExpanded ? (
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          )}
        </TableCell>
        <TableCell className="font-mono text-xs text-muted-foreground">
          {cliente.codigo_t}
        </TableCell>
        <TableCell className="font-medium text-sm max-w-[250px] truncate">
          {cliente.nome || "—"}
        </TableCell>
        <TableCell>
          {cliente.produtos ? (
            <div className="flex flex-wrap gap-1">
              {cliente.produtos.split(" / ").map((p: string) => (
                <Badge key={p} variant="secondary" className="text-[10px] font-normal px-1.5 py-0">
                  {p}
                </Badge>
              ))}
            </div>
          ) : (
            <span className="text-xs text-muted-foreground">—</span>
          )}
        </TableCell>
        <TableCell className="text-right text-sm tabular-nums">
          {formatCurrency(cliente.mrr_real)}
        </TableCell>
        <TableCell className="text-right text-sm tabular-nums">
          {formatCurrency(cliente.valor_contrato)}
        </TableCell>
        <TableCell className="text-center">
          <Badge
            variant={cliente.status_calculado === "Ativo" ? "default" : "secondary"}
            className={`text-[10px] font-medium ${
              cliente.status_calculado === "Ativo"
                ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                : "bg-gray-100 text-gray-500 hover:bg-gray-100"
            }`}
          >
            {cliente.status_calculado}
          </Badge>
        </TableCell>
      </TableRow>
      {isExpanded && <ClienteDetailRow codigoT={cliente.codigo_t} cliente={cliente} />}
    </>
  );
}

function ClienteDetailRow({ codigoT, cliente }: { codigoT: string; cliente: any }) {
  const { data, isLoading } = trpc.clientes.detail.useQuery({ codigoT });

  // Sort receita chronologically
  const sortedReceita = useMemo(() => {
    if (!data?.receita) return [];
    return sortReceitaChronologically(data.receita);
  }, [data?.receita]);

  // Group contracts by agrupador and sum values
  const agrupadorTotals = useMemo(() => {
    if (!data?.contratos || data.contratos.length === 0) return [];
    const map: Record<string, number> = {};
    data.contratos.forEach((c: any) => {
      const agr = c.agrupador || "Sem agrupador";
      map[agr] = (map[agr] || 0) + parseFloat(c.valorTotalContrato || "0");
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [data?.contratos]);

  if (isLoading) {
    return (
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={7} className="p-6">
          <div className="space-y-2">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-20 w-full" />
          </div>
        </TableCell>
      </TableRow>
    );
  }

  if (!data) return null;

  return (
    <TableRow className="hover:bg-transparent bg-muted/30">
      <TableCell colSpan={7} className="p-0">
        <div className="px-8 py-5 space-y-5 border-t border-border/50">
          {/* Receita Contábil */}
          {sortedReceita.length > 0 && (
            <div>
              <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">
                Receita Contábil
              </h4>
              <div className="flex flex-wrap gap-3">
                {sortedReceita.map((r: any) => (
                  <div
                    key={`${r.mes}-${r.ano}`}
                    className="bg-card border rounded-md px-3 py-2 text-center min-w-[80px]"
                  >
                    <p className="text-[10px] text-muted-foreground uppercase">
                      {formatMonthYear(r.mes, r.ano)}
                    </p>
                    <p className="text-sm font-medium tabular-nums mt-0.5">
                      {formatCurrency(r.valor)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Valor por Agrupador */}
          {agrupadorTotals.length > 0 && (
            <div>
              <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">
                Composição MRR por Agrupador
              </h4>
              <div className="flex flex-wrap gap-3">
                {agrupadorTotals.map(([agr, total]) => (
                  <div
                    key={agr}
                    className="bg-card border rounded-md px-3 py-2 text-center min-w-[120px]"
                  >
                    <p className="text-[10px] text-muted-foreground uppercase truncate max-w-[140px]">
                      {agr}
                    </p>
                    <p className="text-sm font-medium tabular-nums mt-0.5">
                      {formatCurrency(total)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Dados Complementares */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="space-y-1">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider">
                TenantId HUB
              </p>
              <p className="text-sm font-medium">
                {data.organizacao?.tenantId || "—"}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider">
                Pedido Coleta
              </p>
              <p className="text-sm font-medium tabular-nums">
                {formatCurrency(cliente.pedido_coleta)}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider">
                Pedido Full
              </p>
              <p className="text-sm font-medium tabular-nums">
                {formatCurrency(cliente.pedido_full)}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider">
                Link Empodera
              </p>
              <a
                href={`https://empodera.totvs.com/a/vtex/v2/customer/${codigoT}/financial/contracts`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm text-primary hover:underline inline-flex items-center gap-1"
                onClick={(e) => e.stopPropagation()}
              >
                Abrir <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          {/* Contratos Ativos */}
          {data.contratos && data.contratos.length > 0 && (
            <div>
              <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">
                Contratos Ativos ({data.contratos.length})
              </h4>
              <div className="border rounded-md overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="text-[10px]">Contrato</TableHead>
                      <TableHead className="text-[10px]">Produto</TableHead>
                      <TableHead className="text-[10px]">Tipo Contrato</TableHead>
                      <TableHead className="text-[10px]">Agrupador</TableHead>
                      <TableHead className="text-[10px]">Status</TableHead>
                      <TableHead className="text-[10px] text-right">Valor</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.contratos.map((c: any) => (
                      <TableRow key={c.id} className="hover:bg-transparent">
                        <TableCell className="text-xs font-mono">
                          {c.numeroContrato}
                        </TableCell>
                        <TableCell className="text-xs">
                          {c.descricaoProduto || c.codigoProduto}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {c.tipoContrato || "—"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {c.agrupador || "—"}
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary" className="text-[10px]">
                            {c.statusContrato}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-right tabular-nums">
                          {formatCurrency(c.valorTotalContrato)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </div>
      </TableCell>
    </TableRow>
  );
}
