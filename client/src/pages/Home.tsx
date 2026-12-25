import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { useCanExport } from "@/hooks/useCanExport";
import { formatCurrency, formatMonthYear, sortReceitaChronologically, MONTH_ORDER } from "@/lib/format";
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
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card";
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
  Building2,
  FileText,
  X,
  Copy,
} from "lucide-react";
import { toast } from "sonner";
import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { MultiSelect } from "@/components/MultiSelect";
import { formatClientEmails } from "@shared/clientEmailExport";

export default function Home() {
  const canExport = useCanExport();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<string>("nome");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [filter, setFilter] = useState<"lexos" | "todos">("lexos");
  const [statusFilter, setStatusFilter] = useState<"ativos" | "todos">("ativos");
  const [inconsistencia, setInconsistencia] = useState<string>("none");
  const [orgFilter, setOrgFilter] = useState<{ id: string; nome: string } | null>(null);
  const [produtoFilter, setProdutoFilter] = useState<string>("todos");
  const [tipoPlanoFilter, setTipoPlanoFilter] = useState<string[]>([]);
  const [agrupadorFilter, setAgrupadorFilter] = useState<string[]>([]);
  const [planoFilter, setPlanoFilter] = useState<string[]>([]);
  const [dataContratacaoDe, setDataContratacaoDe] = useState<string>("");
  const [dataContratacaoAte, setDataContratacaoAte] = useState<string>("");
  const [isExporting, setIsExporting] = useState(false);
  const [tipoFaturamento, setTipoFaturamento] = useState<'liquido' | 'bruto'>('bruto');
  const [fatCompet, setFatCompet] = useState<string | undefined>(undefined);
  const [showReceitaCol, setShowReceitaCol] = useState(false);

  // Handle URL params for deep linking from Analytics drill-down
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const searchParam = params.get('search');
    const expandParam = params.get('expand');
    if (searchParam) {
      setSearch(searchParam);
    }
    if (expandParam) {
      setExpandedRow(expandParam);
    }
    // Clean URL params after reading
    if (searchParam || expandParam) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  const { data: produtosDisponiveis } = trpc.clientes.produtos.useQuery();
  const { data: tiposContratoDisponiveis } = trpc.clientes.tiposContrato.useQuery();
  const { data: agrupadoresDisponiveis } = trpc.clientes.agrupadores.useQuery();
  const { data: planosDisponiveis } = trpc.clientes.planos.useQuery();

  const { data, isLoading } = trpc.clientes.list.useQuery({
    page,
    pageSize: 50,
    search: search || undefined,
    sortBy,
    sortDir,
    filter,
    statusFilter,
    organizacaoId: orgFilter?.id || undefined,
    inconsistencia: inconsistencia !== "none" ? inconsistencia : undefined,
    produtoFilter: produtoFilter !== "todos" ? produtoFilter : undefined,
    tipoPlanoFilter: tipoPlanoFilter.length > 0 ? tipoPlanoFilter : undefined,
    agrupadorFilter: agrupadorFilter.length > 0 ? agrupadorFilter : undefined,
    planoFilter: planoFilter.length > 0 ? planoFilter : undefined,
    dataContratacaoDe: dataContratacaoDe || undefined,
    dataContratacaoAte: dataContratacaoAte || undefined,
    tipoFaturamento,
    fatCompet,
  });

  const { data: inconsistencyCounts } = trpc.clientes.inconsistencias.useQuery({
    filter,
    statusFilter,
    produtoFilter: produtoFilter !== "todos" ? produtoFilter : undefined,
    tipoPlanoFilter: tipoPlanoFilter.length > 0 ? tipoPlanoFilter : undefined,
    agrupadorFilter: agrupadorFilter.length > 0 ? agrupadorFilter : undefined,
    planoFilter: planoFilter.length > 0 ? planoFilter : undefined,
    fatCompet: fatCompet || data?.receitaMes || undefined,
    tipoFaturamento,
  });

  const totalPages = Math.ceil((data?.total || 0) / 50);

  // Data comes already filtered from server
  const filteredData = data?.data || [];

  const handleSort = (col: string) => {
    if (sortBy === col) {
      setSortDir(sortDir === "asc" ? "desc" : "asc");
    } else {
      setSortBy(col);
      setSortDir("asc");
    }
  };

  const handleOrgFilter = (orgId: string, orgNome: string) => {
    setOrgFilter({ id: orgId, nome: orgNome });
    setPage(1);
  };

  const clearOrgFilter = () => {
    setOrgFilter(null);
    setPage(1);
  };

  const SortIndicator = ({ col }: { col: string }) => {
    if (sortBy !== col) return null;
    return <span className="ml-1 text-primary">{sortDir === "asc" ? "↑" : "↓"}</span>;
  };

  const exportUtils = trpc.useUtils();

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const exportData = await exportUtils.clientes.export.fetch({
        search: search || undefined,
        filter,
        statusFilter,
        organizacaoId: orgFilter?.id || undefined,
        inconsistencia: inconsistencia !== "none" ? inconsistencia : undefined,
        produtoFilter: produtoFilter !== "todos" ? produtoFilter : undefined,
        tipoPlanoFilter: tipoPlanoFilter.length > 0 ? tipoPlanoFilter : undefined,
        agrupadorFilter: agrupadorFilter.length > 0 ? agrupadorFilter : undefined,
        planoFilter: planoFilter.length > 0 ? planoFilter : undefined,
        dataContratacaoDe: dataContratacaoDe || undefined,
        dataContratacaoAte: dataContratacaoAte || undefined,
        tipoFaturamento,
      });

      if (!exportData || exportData.rows.length === 0) {
        toast.error("Nenhum dado para exportar");
        return;
      }

      const { rows, agrupadores, faturamentoCompet } = exportData;
      const emailsByCode = await exportUtils.contatos_crud.emailsByCodigoTMap.fetch(undefined, { staleTime: 0 });

      // Build headers
      const headers = [
        'OrganizacaoId', 'Nome Organização', 'TenantId', 'Código', 'Nome', 'CNPJ',
        'Produto', 'Plano', 'Contrato Lexos', 'Contratação', 'Status',
        `Faturamento (${faturamentoCompet || 'N/A'})`,
      ];
      // Add agrupador headers
      for (const agr of agrupadores) {
        headers.push(`Receita ${agr}`);
      }
      headers.push('Pedido Full', 'Pedido Coleta', 'Últ. Sync Faturamento', 'Últ. Sync Contratos', 'E-mails');

      // Build rows
      const lines = [headers.join('\t')];
      for (const row of rows) {
        const cells = [
          row.organizacao_id,
          row.organizacao_nome,
          row.tenant_id || '',
          row.codigo_t,
          row.nome,
          row.cnpj,
          row.produto,
          row.plano,
          Number(row.mrr).toFixed(2).replace('.', ','),
          row.data_contratacao ? new Date(row.data_contratacao + 'T00:00:00').toLocaleDateString('pt-BR') : '',
          row.status,
          Number(row.faturamento || 0) ? Number(row.faturamento).toFixed(2).replace('.', ',') : '',
        ];
        // Add agrupador values
        for (const agr of agrupadores) {
          const val = Number(row[`agrup_${agr}`] || 0);
          cells.push(val ? val.toFixed(2).replace('.', ',') : '');
        }
        cells.push(
          Number(row.pedido_full || 0) ? Number(row.pedido_full).toFixed(2).replace('.', ',') : '',
          Number(row.pedido_coleta || 0) ? Number(row.pedido_coleta).toFixed(2).replace('.', ',') : '',
          row.ultima_sync_faturamento ? new Date(row.ultima_sync_faturamento).toLocaleString('pt-BR') : '',
          row.ultima_sync_contratos ? new Date(row.ultima_sync_contratos).toLocaleString('pt-BR') : '',
          formatClientEmails(emailsByCode[String(row.codigo_t ?? '').trim()]),
        );
        lines.push(cells.join('\t'));
      }

      await navigator.clipboard.writeText(lines.join('\n'));
      toast.success(`${rows.length} clientes copiados para a área de transferência`);
    } catch (err) {
      toast.error("Erro ao exportar dados");
      console.error(err);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-foreground">
            Clientes
          </h1>
          <p className="text-xs md:text-sm text-muted-foreground mt-1">
            Visão consolidada de clientes, contratos e receita
            {data?.totalMRR !== undefined && data.totalMRR > 0 && (
              <span className="ml-3 font-medium text-foreground">
                Contrato Lexos: {formatCurrency(data.totalMRR)}
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {data && (
            <Badge variant="secondary" className="text-xs font-normal">
              {inconsistencia !== "none" ? `${filteredData.length} de ${data.total}` : data.total} {data.total === 1 ? "cliente" : "clientes"}
            </Badge>
          )}
{canExport && (
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs gap-1.5"
            onClick={handleExport}
            disabled={isExporting}
          >
            <Copy className="h-3.5 w-3.5" />
            {isExporting ? 'Exportando...' : 'Exportar'}
          </Button>
          )}
        </div>
      </div>

      {/* Faturamento block - visually grouped */}
      <div className="flex items-center gap-3 flex-wrap bg-muted/30 border rounded-lg px-3 py-2">
        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Faturamento</span>
        <Select
          value={fatCompet || data?.receitaMes || '_default'}
          onValueChange={(val: string) => {
            setFatCompet(val === '_default' ? undefined : val);
            setPage(1);
          }}
        >
          <SelectTrigger size="sm" className="w-[120px]">
            <SelectValue placeholder="Competência" />
          </SelectTrigger>
          <SelectContent>
            {(data?.availableFatMonths || []).map((m: string) => (
              <SelectItem key={m} value={m}>{m}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={tipoFaturamento}
          onValueChange={(val: 'liquido' | 'bruto') => {
            setTipoFaturamento(val);
            setPage(1);
          }}
        >
          <SelectTrigger size="sm" className="w-[120px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="bruto">Bruto</SelectItem>
            <SelectItem value="liquido">Líquido</SelectItem>
          </SelectContent>
        </Select>
        <span className="text-sm font-semibold text-foreground">
          {tipoFaturamento === 'liquido' ? 'Líquido' : 'Bruto'} ({data?.receitaMes || '...'}): {formatCurrency(data?.totalReceita || 0)}
        </span>
        <label className="flex items-center gap-1.5 ml-auto text-xs text-muted-foreground cursor-pointer">
          <input type="checkbox" checked={showReceitaCol} onChange={(e) => setShowReceitaCol(e.target.checked)} className="rounded border-border" />
          Exibir Receita Contábil
        </label>
      </div>

      {/* Organization filter banner */}
      {orgFilter && (
        <div className="flex items-center gap-2 bg-primary/5 border border-primary/20 rounded-lg px-3 py-2">
          <Building2 className="h-4 w-4 text-primary" />
          <span className="text-sm font-medium text-primary">
            Organização: {orgFilter.nome}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="h-5 w-5 ml-auto"
            onClick={clearOrgFilter}
          >
            <X className="h-3 w-3" />
          </Button>
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex items-center gap-2 md:gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[180px] max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Buscar por código ou nome..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="pl-9 h-9 text-sm"
          />
        </div>
        <Select
          value={filter}
          onValueChange={(val: "lexos" | "todos") => {
            setFilter(val);
            setPage(1);
          }}
        >
          <SelectTrigger size="sm" className="w-[140px] md:w-[170px]">
            <Filter className="h-3.5 w-3.5 mr-1.5 text-muted-foreground" />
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
          <SelectTrigger size="sm" className="w-[110px] md:w-[150px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ativos">Ativos</SelectItem>
            <SelectItem value="todos">Todos Status</SelectItem>
          </SelectContent>
        </Select>

        {/* Product Filter */}
        <Select
          value={produtoFilter}
          onValueChange={(val: string) => {
            setProdutoFilter(val);
            setPage(1);
          }}
        >
          <SelectTrigger size="sm" className="w-[140px] md:w-[170px]">
            <SelectValue placeholder="Produto" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos Produtos</SelectItem>
            {(produtosDisponiveis || []).map((p) => (
              <SelectItem key={p} value={p}>{p}</SelectItem>
            ))}
            <SelectItem value="nao_identificado">Não identificado</SelectItem>
          </SelectContent>
        </Select>

        {/* Tipo Contrato Filter (multi-select) */}
        <MultiSelect
          options={tiposContratoDisponiveis || []}
          selected={tipoPlanoFilter}
          onChange={(val) => {
            setTipoPlanoFilter(val);
            setPage(1);
          }}
          placeholder="Tipo Contrato"
          searchPlaceholder="Buscar tipo contrato..."
          className="w-[160px] md:w-[200px]"
        />

        {/* Agrupador Filter (multi-select) */}
        <MultiSelect
          options={agrupadoresDisponiveis || []}
          selected={agrupadorFilter}
          onChange={(val) => {
            setAgrupadorFilter(val);
            setPage(1);
          }}
          placeholder="Agrupador"
          searchPlaceholder="Buscar agrupador..."
          className="w-[160px] md:w-[200px]"
        />

        {/* Plano Filter (multi-select) */}
        <MultiSelect
          options={planosDisponiveis || []}
          selected={planoFilter}
          onChange={(val) => {
            setPlanoFilter(val);
            setPage(1);
          }}
          placeholder="Plano"
          searchPlaceholder="Buscar plano..."
          className="w-[160px] md:w-[200px]"
        />

        {/* Data Contratação Filter */}
        <div className="flex items-center gap-1">
          <Input
            type="date"
            value={dataContratacaoDe}
            onChange={(e) => { setDataContratacaoDe(e.target.value); setPage(1); }}
            className="h-9 text-xs w-[130px]"
            placeholder="De"
            title="Contratação a partir de"
          />
          <span className="text-xs text-muted-foreground">a</span>
          <Input
            type="date"
            value={dataContratacaoAte}
            onChange={(e) => { setDataContratacaoAte(e.target.value); setPage(1); }}
            className="h-9 text-xs w-[130px]"
            placeholder="Até"
            title="Contratação até"
          />
          {(dataContratacaoDe || dataContratacaoAte) && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => { setDataContratacaoDe(""); setDataContratacaoAte(""); setPage(1); }}
              title="Limpar filtro de data"
            >
              <X className="h-3 w-3" />
            </Button>
          )}
        </div>

        {/* Inconsistency Filter */}
        <Select
          value={inconsistencia}
          onValueChange={(val: string) => {
            setInconsistencia(val);
          }}
        >
          <SelectTrigger size="sm" className="w-[200px] md:w-[320px]">
            <AlertTriangle className="h-3.5 w-3.5 mr-1.5 text-amber-500" />
            <SelectValue placeholder="Inconsistências" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Sem filtro de inconsistência</SelectItem>
            <SelectItem value="hubSemTenant">
              Hub sem Tenant ID ({inconsistencyCounts?.hubSemTenant ?? "..."})
            </SelectItem>
            <SelectItem value="hubSemPedidoColeta">
              Hub sem Pedido Coleta ({inconsistencyCounts?.hubSemPedidoColeta ?? "..."})
            </SelectItem>
            <SelectItem value="fatSemOrg">
              Fat s/ Organização ({inconsistencyCounts?.fatSemOrg ?? "..."})
            </SelectItem>
            <SelectItem value="contratoSemOrg">
              Contrato s/ Organização ({inconsistencyCounts?.contratoSemOrg ?? "..."})
            </SelectItem>
            <SelectItem value="naoEncontradoTotvs">
              Sem acesso ao faturamento ({inconsistencyCounts?.naoEncontradoTotvs ?? "..."})
            </SelectItem>
            <SelectItem value="receitaSemFaturamento">
              Receita s/ Faturamento ({inconsistencyCounts?.receitaSemFaturamento ?? "..."})
            </SelectItem>
            <SelectItem value="faturamentoSemReceita">
              Faturamento s/ Receita ({inconsistencyCounts?.faturamentoSemReceita ?? "..."})
            </SelectItem>
            <SelectItem value="divergenciaFatReceita">
              Divergência Fat x Receita ({inconsistencyCounts?.divergenciaFatReceita ?? "..."})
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
                  <TableHead className="text-xs font-medium hidden md:table-cell">Produto</TableHead>
                  <TableHead className="text-xs font-medium hidden lg:table-cell">Plano</TableHead>
                  <TableHead
                    className="cursor-pointer hover:text-foreground transition-colors text-xs font-medium text-right"
                    onClick={() => handleSort("valor_contrato")}
                  >
                    Contrato Lexos <SortIndicator col="valor_contrato" />
                  </TableHead>
                  <TableHead
                    className="cursor-pointer hover:text-foreground transition-colors text-xs font-medium text-right hidden lg:table-cell"
                    onClick={() => handleSort("faturamento")}
                  >
                    Faturamento {data?.receitaMes ? <span className="text-muted-foreground font-normal">({data.receitaMes})</span> : null} <SortIndicator col="faturamento" />
                  </TableHead>
                  {showReceitaCol && (
                    <TableHead className="text-xs font-medium text-right hidden lg:table-cell">
                      Receita Contábil {data?.receitaMes ? <span className="text-muted-foreground font-normal">({data.receitaMes})</span> : null}
                    </TableHead>
                  )}
                  <TableHead
                    className="cursor-pointer hover:text-foreground transition-colors text-xs font-medium text-center hidden md:table-cell"
                    onClick={() => handleSort("data_contratacao")}
                  >
                    Contratação <SortIndicator col="data_contratacao" />
                  </TableHead>
                  <TableHead className="text-xs font-medium text-center hidden sm:table-cell">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredData.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={showReceitaCol ? 10 : 9} className="text-center py-12 text-muted-foreground">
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
                    onOrgFilter={handleOrgFilter}
                    tipoFaturamento={tipoFaturamento}
                    showReceitaCol={showReceitaCol}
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
  onOrgFilter,
  tipoFaturamento,
  showReceitaCol,
}: {
  cliente: any;
  isExpanded: boolean;
  onToggle: () => void;
  onOrgFilter: (orgId: string, orgNome: string) => void;
  tipoFaturamento: 'liquido' | 'bruto';
  showReceitaCol: boolean;
}) {
  return (
    <>
      <TableRow
        className="cursor-pointer hover:bg-accent/50 transition-colors"
        onClick={onToggle}
      >
        <TableCell className="w-8 px-2 md:px-3">
          {isExpanded ? (
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          )}
        </TableCell>
        <TableCell className="font-mono text-xs text-muted-foreground whitespace-nowrap">
          <span className="inline-flex items-center gap-1">
            {cliente.codigo_t}
            {Number(cliente.org_outros_clientes) > 0 && (
              <span className="inline-flex items-center gap-0.5 text-[9px] font-medium text-blue-600 bg-blue-50 rounded px-1 py-0.5" title={`Organização com mais ${cliente.org_outros_clientes} cliente(s)`}>
                <Building2 className="h-2.5 w-2.5" />
                +{cliente.org_outros_clientes}
              </span>
            )}
          </span>
        </TableCell>
        <TableCell className="font-medium text-sm max-w-[150px] md:max-w-[250px] truncate">
          {cliente.nome || "—"}
        </TableCell>
        <TableCell className="hidden md:table-cell">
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
        <TableCell className="hidden lg:table-cell">
          {cliente.plano ? (
            <span className="text-xs font-medium">{cliente.plano}</span>
          ) : (
            <span className="text-xs text-muted-foreground italic">N/I</span>
          )}
        </TableCell>
        <TableCell className="text-right text-sm tabular-nums whitespace-nowrap">
          {formatCurrency(cliente.valor_contrato)}
        </TableCell>
        <TableCell className="text-right text-sm tabular-nums whitespace-nowrap hidden lg:table-cell">
          {Number(cliente.faturamento) ? formatCurrency(cliente.faturamento) : <span className="text-muted-foreground">—</span>}
        </TableCell>
        {showReceitaCol && (
          <TableCell className="text-right text-sm tabular-nums whitespace-nowrap hidden lg:table-cell">
            {Number(cliente.receita_contabil) ? formatCurrency(cliente.receita_contabil) : <span className="text-muted-foreground">—</span>}
          </TableCell>
        )}
        <TableCell className="text-center text-sm whitespace-nowrap hidden md:table-cell">
          {cliente.data_contratacao ? new Date(cliente.data_contratacao + 'T00:00:00').toLocaleDateString('pt-BR') : <span className="text-muted-foreground">—</span>}
        </TableCell>
        <TableCell className="text-center hidden sm:table-cell">
          <div className="flex items-center justify-center gap-1 flex-wrap">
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
            {Number(cliente.nao_encontrado_totvs) === 1 && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-orange-400 text-orange-600 bg-orange-50">
                Sem acesso ao faturamento
              </Badge>
            )}
          </div>
        </TableCell>
      </TableRow>
      {isExpanded && (
        <ClienteDetailRow
          codigoT={cliente.codigo_t}
          cliente={cliente}
          onOrgFilter={onOrgFilter}
          tipoFaturamento={tipoFaturamento}
        />
      )}
    </>
  );
}

function ClienteDetailRow({
  codigoT,
  cliente,
  onOrgFilter,
  tipoFaturamento,
}: {
  codigoT: string;
  cliente: any;
  onOrgFilter: (orgId: string, orgNome: string) => void;
  tipoFaturamento: 'liquido' | 'bruto';
}) {
  const { data, isLoading } = trpc.clientes.detail.useQuery({ codigoT, tipoFaturamento });
  const [showContratos, setShowContratos] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to rightmost (most recent months) when data loads
  useEffect(() => {
    if (data && scrollRef.current) {
      requestAnimationFrame(() => {
        if (scrollRef.current) {
          scrollRef.current.scrollLeft = scrollRef.current.scrollWidth;
        }
      });
    }
  }, [data]);

  // Sort receita chronologically
  const sortedReceita = useMemo(() => {
    if (!data?.receita) return [];
    return sortReceitaChronologically(data.receita);
  }, [data?.receita]);

  // Group contracts by agrupador and sum values - EXCLUDE Pedido Coleta and Pedido Full
  const agrupadorTotals = useMemo(() => {
    if (!data?.contratos || data.contratos.length === 0) return [];
    const map: Record<string, number> = {};
    data.contratos.forEach((c: any) => {
      const agr = c.agrupador || "Sem agrupador";
      // Skip Pedido Coleta and Pedido Full since they are shown separately
      if (agr === "Pedido Coleta" || agr === "Pedido Full") return;
      map[agr] = (map[agr] || 0) + parseFloat(c.valorTotalContrato || "0");
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [data?.contratos]);

  if (isLoading) {
    return (
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={7} className="p-4 md:p-6">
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
        <div className="px-4 md:px-8 py-4 md:py-5 space-y-4 md:space-y-5 border-t border-border/50">
          {/* Organization name */}
          {data.organizacao && (
            <div className="flex items-center gap-2">
              <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
              <button
                className="text-sm font-medium text-primary hover:underline cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  if (data.organizacao?.organizacaoId && data.organizacao?.organizacao) {
                    onOrgFilter(data.organizacao.organizacaoId, data.organizacao.organizacao);
                  }
                }}
              >
                {data.organizacao.organizacao || "Organização sem nome"}
              </button>
              {data.organizacao.tenantId && (
                <Badge variant="outline" className="text-[10px] ml-2">
                  Tenant: {data.organizacao.tenantId}
                </Badge>
              )}
            </div>
          )}

          {/* Info rápida + Faturamento + Composição Contrato Lexos */}
          <div className="grid grid-cols-1 lg:grid-cols-[auto_1fr] gap-4">
            {/* Coluna esquerda: dados complementares */}
            <div className="space-y-2 min-w-[180px]">
              <div className="grid grid-cols-2 lg:grid-cols-1 gap-2">
                <div>
                  <p className="text-[9px] text-muted-foreground uppercase tracking-wider">CNPJ</p>
                  <p className="text-xs font-medium font-mono">{cliente.cnpj || '—'}</p>
                </div>
                <div>
                  <p className="text-[9px] text-muted-foreground uppercase tracking-wider">Contratação</p>
                  <p className="text-xs font-medium">{cliente.data_contratacao ? new Date(cliente.data_contratacao + 'T00:00:00').toLocaleDateString('pt-BR') : '—'}</p>
                </div>
                <div>
                  <p className="text-[9px] text-muted-foreground uppercase tracking-wider">Pedido Full</p>
                  <p className="text-xs font-medium tabular-nums">{formatCurrency(cliente.pedido_full)}</p>
                </div>
                <div>
                  <p className="text-[9px] text-muted-foreground uppercase tracking-wider">Pedido Coleta</p>
                  <p className="text-xs font-medium tabular-nums">{formatCurrency(cliente.pedido_coleta)}</p>
                </div>
                <div>
                  <p className="text-[9px] text-muted-foreground uppercase tracking-wider">Empodera</p>
                  <a
                    href={`https://empodera.totvs.com/a/vtex/v2/customer/${codigoT}/financial/contracts`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-primary hover:underline inline-flex items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    Abrir <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
              {/* Composição Contrato Lexos */}
              {agrupadorTotals.length > 0 && (
                <div className="pt-1">
                  <p className="text-[9px] text-muted-foreground uppercase tracking-wider mb-1">Composição Contrato Lexos</p>
                  <div className="space-y-0.5">
                    {agrupadorTotals.map(([agr, total]) => (
                      <div key={agr} className="flex items-center justify-between text-xs gap-2">
                        <span className="text-muted-foreground truncate max-w-[130px]">{agr}</span>
                        <span className="font-medium tabular-nums">{formatCurrency(total)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Coluna direita: tabela de receita/pedidos/gmv */}
            <div className="relative overflow-x-auto" ref={scrollRef}>
              {(sortedReceita.length > 0 || (data.pedidosHub && data.pedidosHub.length > 0) || (data.gmvHub && data.gmvHub.length > 0)) && (
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b">
                      <th className="text-left text-[9px] text-muted-foreground uppercase tracking-wider py-1 pr-3 whitespace-nowrap sticky left-0 z-10 bg-background">Mês</th>
                      {(() => {
                        // Normalize month key: always use uppercase 3-letter + /ano
                        const normalizeKey = (mes: string, ano: number) => {
                          const norm = mes.substring(0, 3).toUpperCase();
                          return `${norm}/${ano}`;
                        };
                        const monthSet = new Map<string, {mes: string, ano: number, sortKey: number}>();
                        sortedReceita.forEach((r: any) => {
                          const key = normalizeKey(r.mes, r.ano);
                          const idx = MONTH_ORDER[r.mes.substring(0,3).toUpperCase()] || 0;
                          monthSet.set(key, {mes: r.mes, ano: r.ano, sortKey: r.ano * 100 + idx});
                        });
                        data.pedidosHub?.forEach((p: any) => {
                          const key = normalizeKey(p.mes, p.ano);
                          if (!monthSet.has(key)) {
                            const idx = MONTH_ORDER[p.mes.substring(0,3).toUpperCase()] || 0;
                            monthSet.set(key, {mes: p.mes, ano: p.ano, sortKey: p.ano * 100 + idx});
                          }
                        });
                        data.gmvHub?.forEach((g: any) => {
                          const key = normalizeKey(g.mes, g.ano);
                          if (!monthSet.has(key)) {
                            const idx = MONTH_ORDER[g.mes.substring(0,3).toUpperCase()] || 0;
                            monthSet.set(key, {mes: g.mes, ano: g.ano, sortKey: g.ano * 100 + idx});
                          }
                        });
                        const sorted = Array.from(monthSet.entries()).sort((a, b) => a[1].sortKey - b[1].sortKey);
                        return sorted.map(([key]) => (
                          <th key={key} className="text-center text-[9px] text-muted-foreground uppercase py-1 px-1.5 whitespace-nowrap min-w-[60px]">{key}</th>
                        ));
                      })()}
                    </tr>
                  </thead>
                  <tbody>
                    {/* Receita row */}
                    {sortedReceita.length > 0 && (
                      <tr className="border-b border-border/30">
                        <td className="py-1.5 pr-3 font-medium text-muted-foreground whitespace-nowrap sticky left-0 z-10 bg-background">Faturamento</td>
                        {(() => {
                          const normalizeKey = (mes: string, ano: number) => `${mes.substring(0,3).toUpperCase()}/${ano}`;
                          const allKeys = new Map<string, number>();
                          sortedReceita.forEach((r: any) => {
                            const key = normalizeKey(r.mes, r.ano);
                            const idx = MONTH_ORDER[r.mes.substring(0,3).toUpperCase()] || 0;
                            allKeys.set(key, r.ano * 100 + idx);
                          });
                          data.pedidosHub?.forEach((p: any) => {
                            const key = normalizeKey(p.mes, p.ano);
                            if (!allKeys.has(key)) allKeys.set(key, p.ano * 100 + (MONTH_ORDER[p.mes.substring(0,3).toUpperCase()] || 0));
                          });
                          data.gmvHub?.forEach((g: any) => {
                            const key = normalizeKey(g.mes, g.ano);
                            if (!allKeys.has(key)) allKeys.set(key, g.ano * 100 + (MONTH_ORDER[g.mes.substring(0,3).toUpperCase()] || 0));
                          });
                          const sorted = Array.from(allKeys.entries()).sort((a, b) => a[1] - b[1]);
                          const receitaMap = new Map<string, number>();
                          sortedReceita.forEach((r: any) => receitaMap.set(normalizeKey(r.mes, r.ano), Number(r.valor)));
                          // Build agrupador breakdown map
                          const fatByAgrupadorMap = new Map<string, { agrupador: string; total: number }[]>();
                          data.faturamentoByAgrupador?.forEach((f: any) => {
                            const k = normalizeKey(f.mes, f.ano);
                            if (!k) return;
                            const list = fatByAgrupadorMap.get(k) || [];
                            list.push({ agrupador: f.agrupador, total: f.total });
                            fatByAgrupadorMap.set(k, list);
                          });
                          return sorted.map(([key]) => {
                            const val = receitaMap.get(key);
                            const breakdown = fatByAgrupadorMap.get(key);
                            if (!val) {
                              return (
                                <td key={key} className="text-center py-1.5 px-1.5 tabular-nums whitespace-nowrap">
                                  <span className="text-muted-foreground/40">—</span>
                                </td>
                              );
                            }
                            return (
                              <td key={key} className="text-center py-1.5 px-1.5 tabular-nums whitespace-nowrap">
                                <HoverCard openDelay={200} closeDelay={100}>
                                  <HoverCardTrigger asChild>
                                    <span className="cursor-default underline decoration-dotted underline-offset-2 decoration-muted-foreground/50">
                                      {formatCurrency(val)}
                                    </span>
                                  </HoverCardTrigger>
                                  <HoverCardContent className="w-auto min-w-[180px] p-3" side="top">
                                    <p className="text-xs font-medium mb-2 text-muted-foreground">Faturamento {key}</p>
                                    {breakdown && breakdown.length > 0 ? (
                                      <div className="space-y-1">
                                        {breakdown.sort((a, b) => b.total - a.total).map((item, idx) => (
                                          <div key={idx} className="flex justify-between gap-4 text-xs">
                                            <span className="text-foreground truncate max-w-[140px]">{item.agrupador}</span>
                                            <span className="font-medium tabular-nums whitespace-nowrap">{formatCurrency(item.total)}</span>
                                          </div>
                                        ))}
                                        <div className="border-t pt-1 mt-1 flex justify-between gap-4 text-xs font-medium">
                                          <span>Total</span>
                                          <span className="tabular-nums">{formatCurrency(val)}</span>
                                        </div>
                                      </div>
                                    ) : (
                                      <p className="text-xs text-muted-foreground">{formatCurrency(val)}</p>
                                    )}
                                  </HoverCardContent>
                                </HoverCard>
                              </td>
                            );
                          });
                        })()}
                      </tr>
                    )}
                    {/* Pedidos row */}
                    {data.pedidosHub && data.pedidosHub.length > 0 && (
                      <tr className="border-b border-border/30">
                        <td className="py-1.5 pr-3 font-medium text-muted-foreground whitespace-nowrap sticky left-0 z-10 bg-background">Pedidos</td>
                        {(() => {
                          const normalizeKey = (mes: string, ano: number) => `${mes.substring(0,3).toUpperCase()}/${ano}`;
                          const allKeys = new Map<string, number>();
                          sortedReceita.forEach((r: any) => {
                            const key = normalizeKey(r.mes, r.ano);
                            allKeys.set(key, r.ano * 100 + (MONTH_ORDER[r.mes.substring(0,3).toUpperCase()] || 0));
                          });
                          data.pedidosHub?.forEach((p: any) => {
                            const key = normalizeKey(p.mes, p.ano);
                            allKeys.set(key, p.ano * 100 + (MONTH_ORDER[p.mes.substring(0,3).toUpperCase()] || 0));
                          });
                          data.gmvHub?.forEach((g: any) => {
                            const key = normalizeKey(g.mes, g.ano);
                            if (!allKeys.has(key)) allKeys.set(key, g.ano * 100 + (MONTH_ORDER[g.mes.substring(0,3).toUpperCase()] || 0));
                          });
                          const sorted = Array.from(allKeys.entries()).sort((a, b) => a[1] - b[1]);
                          const pedMap = new Map<string, number>();
                          data.pedidosHub.forEach((p: any) => pedMap.set(normalizeKey(p.mes, p.ano), Number(p.quantidade)));
                          return sorted.map(([key]) => (
                            <td key={key} className="text-center py-1.5 px-1.5 tabular-nums whitespace-nowrap">
                              {pedMap.has(key) ? pedMap.get(key)!.toLocaleString('pt-BR') : <span className="text-muted-foreground/40">—</span>}
                            </td>
                          ));
                        })()}
                      </tr>
                    )}
                    {/* GMV row */}
                    {data.gmvHub && data.gmvHub.length > 0 && (
                      <tr>
                        <td className="py-1.5 pr-3 font-medium text-muted-foreground whitespace-nowrap sticky left-0 z-10 bg-background">GMV</td>
                        {(() => {
                          const normalizeKey = (mes: string, ano: number) => `${mes.substring(0,3).toUpperCase()}/${ano}`;
                          const allKeys = new Map<string, number>();
                          sortedReceita.forEach((r: any) => {
                            const key = normalizeKey(r.mes, r.ano);
                            allKeys.set(key, r.ano * 100 + (MONTH_ORDER[r.mes.substring(0,3).toUpperCase()] || 0));
                          });
                          data.pedidosHub?.forEach((p: any) => {
                            const key = normalizeKey(p.mes, p.ano);
                            if (!allKeys.has(key)) allKeys.set(key, p.ano * 100 + (MONTH_ORDER[p.mes.substring(0,3).toUpperCase()] || 0));
                          });
                          data.gmvHub?.forEach((g: any) => {
                            const key = normalizeKey(g.mes, g.ano);
                            allKeys.set(key, g.ano * 100 + (MONTH_ORDER[g.mes.substring(0,3).toUpperCase()] || 0));
                          });
                          const sorted = Array.from(allKeys.entries()).sort((a, b) => a[1] - b[1]);
                          const gmvMap = new Map<string, number>();
                          data.gmvHub.forEach((g: any) => gmvMap.set(normalizeKey(g.mes, g.ano), Number(g.valor)));
                          return sorted.map(([key]) => (
                            <td key={key} className="text-center py-1.5 px-1.5 tabular-nums whitespace-nowrap">
                              {gmvMap.has(key) ? formatCurrency(gmvMap.get(key)!) : <span className="text-muted-foreground/40">—</span>}
                            </td>
                          ));
                        })()}
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* Contratos Ativos - Collapsible */}
          {data.contratos && data.contratos.length > 0 && (
            <div>
              <button
                className="flex items-center gap-2 text-xs font-medium text-muted-foreground uppercase tracking-wider hover:text-foreground transition-colors"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowContratos(!showContratos);
                }}
              >
                <FileText className="h-3.5 w-3.5" />
                Contratos Ativos ({data.contratos.length})
                {showContratos ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
              </button>
              {showContratos && (
                <div className="border rounded-md overflow-hidden mt-2">
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead className="text-[10px]">Produto</TableHead>
                          <TableHead className="text-[10px]">Tipo Contrato</TableHead>
                          <TableHead className="text-[10px] hidden md:table-cell">Assinatura</TableHead>
                          <TableHead className="text-[10px] hidden sm:table-cell">Status</TableHead>
                          <TableHead className="text-[10px] text-right">Valor</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.contratos.map((c: any, idx: number) => (
                          <TableRow key={`${c.id}-${idx}`} className="hover:bg-transparent">
                            <TableCell className="text-xs max-w-[200px] truncate">
                              {c.descricaoProduto || c.codigoProduto}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {c.tipoContrato || "—"}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground hidden md:table-cell whitespace-nowrap">
                              {c.dataAssinaturaItem ? new Date(c.dataAssinaturaItem).toLocaleDateString("pt-BR") : "—"}
                            </TableCell>
                            <TableCell className="hidden sm:table-cell">
                              <Badge variant="secondary" className="text-[10px]">
                                {c.statusContrato}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs text-right tabular-nums whitespace-nowrap">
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
          )}
        </div>
      </TableCell>
    </TableRow>
  );
}
