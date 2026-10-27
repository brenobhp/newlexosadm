import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { useCanExport } from "@/hooks/useCanExport";
import { FaturamentoActivityMatrix } from "@/components/FaturamentoActivityMatrix";
import { BillingImportRecovery } from "@/components/BillingImportRecovery";
import type { BillingResumePlan } from "@shared/billingImport";
import { sanitizeClientCodes } from "@shared/clientCode";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableFooter,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Wifi,
  WifiOff,
  Plus,
  Play,
  Download,
  CheckCircle2,
  XCircle,
  Loader2,
  Search,
  ExternalLink,
  KeyRound,
  Plug,
  Clock,
  History,
  Trash2,
  Users,
  Calendar,
  Package,
  ClipboardList,
  Copy,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import { toast } from "sonner";

// ========== Helper Functions ==========
function normalizeDateField(val: any): string | null {
  if (!val) return null;
  if (val instanceof Date) {
    const d = val.getDate().toString().padStart(2, "0");
    const m = (val.getMonth() + 1).toString().padStart(2, "0");
    const y = val.getFullYear();
    return `${d}/${m}/${y}`;
  }
  if (typeof val === "string") {
    if (/^\d{4}-\d{2}-\d{2}/.test(val)) {
      const parts = val.substring(0, 10).split("-");
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return val;
  }
  return String(val);
}

function formatDateTimeBR(val: any): string {
  if (!val) return "—";
  // If the value is a string without timezone indicator, treat as UTC
  let dateStr = String(val);
  if (typeof val === 'string' && !val.endsWith('Z') && !val.includes('+') && !val.includes('T')) {
    dateStr = val.replace(' ', 'T') + 'Z';
  } else if (typeof val === 'string' && val.includes('T') && !val.endsWith('Z') && !val.includes('+')) {
    dateStr = val + 'Z';
  }
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return String(val);
  return d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
}

function parseDecimalBR(val: string | null): number {
  if (!val) return 0;
  if (val.includes(",")) {
    const cleaned = val.replace(/\./g, "").replace(",", ".");
    return parseFloat(cleaned) || 0;
  }
  return parseFloat(val) || 0;
}

function formatCurrencyBR(val: number): string {
  return val.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
  });
}

function formatDuration(ms: number): string {
  if (ms <= 0) return "";
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  if (minutes > 0) return `~${minutes}min ${seconds}s`;
  return `~${seconds}s`;
}

function getDateShortcut(type: string): { from: string; to: string } {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const pad = (n: number) => n.toString().padStart(2, "0");
  const lastDay = (y: number, m: number) => new Date(y, m, 0).getDate();

  switch (type) {
    case "current":
      return { from: `${year}${pad(month)}01`, to: `${year}${pad(month)}${pad(lastDay(year, month))}` };
    case "previous": {
      const pm = month === 1 ? 12 : month - 1;
      const py = month === 1 ? year - 1 : year;
      return { from: `${py}${pad(pm)}01`, to: `${py}${pad(pm)}${pad(lastDay(py, pm))}` };
    }
    case "last3": {
      const sm = month <= 3 ? month + 9 : month - 3;
      const sy = month <= 3 ? year - 1 : year;
      return { from: `${sy}${pad(sm + 1)}01`, to: `${year}${pad(month)}${pad(lastDay(year, month))}` };
    }
    case "year":
      return { from: `${year}0101`, to: `${year}${pad(month)}${pad(lastDay(year, month))}` };
    default:
      return { from: "", to: "" };
  }
}

function formatInputDate(yyyymmdd: string): string {
  if (!yyyymmdd || yyyymmdd.length !== 8) return "";
  return `${yyyymmdd.substring(0, 4)}-${yyyymmdd.substring(4, 6)}-${yyyymmdd.substring(6, 8)}`;
}

function parseInputDate(isoDate: string): string {
  if (!isoDate) return "";
  return isoDate.replace(/-/g, "");
}

function importJobStatusMeta(status: string, errorCount = 0) {
  if (status === "completed_with_errors" || (status === "completed" && errorCount > 0)) {
    return { label: "Concluída com falhas", className: "text-amber-700 border-amber-200 bg-amber-50" };
  }
  if (status === "completed") return { label: "Concluída", className: "text-green-700 border-green-200 bg-green-50" };
  if (status === "paused") return { label: "Pausada", className: "text-amber-700 border-amber-200 bg-amber-50" };
  if (status === "stopped") return { label: "Interrompida", className: "text-slate-700 border-slate-200 bg-slate-50" };
  if (status === "running") return { label: "Em andamento", className: "text-blue-700 border-blue-200 bg-blue-50" };
  return { label: status || "Desconhecido", className: "text-muted-foreground" };
}

// ========== Main Component ==========
export default function TotvsPage() {
  return <FaturamentoContent />;
}

function FaturamentoContent() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  type BillingTab = "faturamento" | "hub" | "erp" | "importacao";
  const [activeTab, setActiveTab] = useState<BillingTab>(() => {
    const requested = new URLSearchParams(window.location.search).get("tab");
    return requested === "hub" || requested === "erp" || requested === "importacao" ? requested : "faturamento";
  });
  const selectTab = (tab: BillingTab) => {
    setActiveTab(tab);
    const url = new URL(window.location.href);
    if (tab === "faturamento") url.searchParams.delete("tab");
    else url.searchParams.set("tab", tab);
    window.history.replaceState({}, "", url);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Faturamento</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Registros de faturamento importados do TOTVS
        </p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 overflow-x-auto border-b">
        <button
          onClick={() => selectTab("faturamento")}
          className={`whitespace-nowrap px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "faturamento"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          Faturamento
        </button>
        <button
          onClick={() => selectTab("hub")}
          className={`whitespace-nowrap px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "hub"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          Organizações HUB
        </button>
        <button
          onClick={() => selectTab("erp")}
          className={`whitespace-nowrap px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "erp"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          Clientes ERP
        </button>
        {isAdmin && (
          <button
            onClick={() => selectTab("importacao")}
            className={`whitespace-nowrap px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === "importacao"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            Importação
          </button>
        )}
      </div>

      {activeTab === "faturamento" && <FaturamentoTab />}
      {activeTab === "hub" && <FaturamentoActivityMatrix segment="HUB" />}
      {activeTab === "erp" && <FaturamentoActivityMatrix segment="ERP" />}
      {activeTab === "importacao" && isAdmin && <ImportacaoTab />}
    </div>
  );
}

// ========== Faturamento Tab (Main) ==========
function FaturamentoTab() {
  const canExport = useCanExport();
  const [page, setPage] = useState(1);
  const [pageSize] = useState(50);
  const [search, setSearch] = useState("");
  const [produtoFilter, setProdutoFilter] = useState("");
  const [tipoContratoFilter, setTipoContratoFilter] = useState("");
  const [descricaoFilter, setDescricaoFilter] = useState("");
  const [lexosFilter, setLexosFilter] = useState<"lexos" | "todos">("todos");
  const [sourceFilter, setSourceFilter] = useState<"all" | "ficha" | "rps" | "rec_contabil">("all");
  const [emissaoFrom, setEmissaoFrom] = useState("");
  const [emissaoTo, setEmissaoTo] = useState("");
  const [vencimentoFrom, setVencimentoFrom] = useState("");
  const [vencimentoTo, setVencimentoTo] = useState("");
  const [updatedFrom, setUpdatedFrom] = useState("");
  const [updatedTo, setUpdatedTo] = useState("");
  const [competFrom, setCompetFrom] = useState("");
  const [competTo, setCompetTo] = useState("");
  const [inconsistencia, setInconsistencia] = useState<"none" | "semCompetencia" | "competAnterior2025">("none");
  const [sortBy, setSortBy] = useState<string>("compet");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  // Reset page when filters change
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, produtoFilter, tipoContratoFilter, descricaoFilter, lexosFilter, sourceFilter, emissaoFrom, emissaoTo, vencimentoFrom, vencimentoTo, updatedFrom, updatedTo, competFrom, competTo, inconsistencia]);

  const records = trpc.totvs.listRecords.useQuery({
    page,
    pageSize,
    search: debouncedSearch || undefined,
    produtoFilter: produtoFilter || undefined,
    tipoContratoFilter: tipoContratoFilter || undefined,
    descricaoFilter: descricaoFilter || undefined,
    lexosFilter,
    sourceFilter: sourceFilter !== "all" ? sourceFilter : undefined,
    emissaoFrom: emissaoFrom || undefined,
    emissaoTo: emissaoTo || undefined,
    vencimentoFrom: vencimentoFrom || undefined,
    vencimentoTo: vencimentoTo || undefined,
    updatedFrom: updatedFrom || undefined,
    updatedTo: updatedTo || undefined,
    competFrom: competFrom || undefined,
    competTo: competTo || undefined,
    inconsistencia: inconsistencia !== "none" ? inconsistencia : undefined,
    sortBy: sortBy as any,
    sortDir,
  });

  const distinctProdutos = trpc.totvs.distinctProdutos.useQuery();
  const distinctTipoContrato = trpc.totvs.distinctTipoContrato.useQuery();
  const distinctDescricao = trpc.totvs.distinctDescricao.useQuery();


  const totalPages = Math.ceil((records.data?.total || 0) / pageSize);

  const exportUtils = trpc.useUtils();
  const [isExporting, setIsExporting] = useState(false);

  const handleCopyToClipboard = async () => {
    setIsExporting(true);
    try {
      const allRecords = await exportUtils.totvs.exportAllRecords.fetch({
        search: debouncedSearch || undefined,
        produtoFilter: produtoFilter || undefined,
        tipoContratoFilter: tipoContratoFilter || undefined,
        descricaoFilter: descricaoFilter || undefined,
        lexosFilter,
        emissaoFrom: emissaoFrom || undefined,
        emissaoTo: emissaoTo || undefined,
        vencimentoFrom: vencimentoFrom || undefined,
        vencimentoTo: vencimentoTo || undefined,
        updatedFrom: updatedFrom || undefined,
        updatedTo: updatedTo || undefined,
      });

      if (!allRecords || allRecords.length === 0) {
        toast.error("Nenhum dado para exportar", { duration: 10000 });
        return;
      }

      const headers = [
        "CLIEN_FATU", "NOME_CLIEN", "CONTRATO", "PRODUTO", "DESCPRO",
        "COMPET", "EMISSAO", "VENCTO", "VAL_TOTAL", "VAL_LIQD",
        "NF_ELETR", "ATUALIZADO_EM",
      ];

      const lines = [headers.join('\t')];
      for (const r of allRecords) {
        const cells = [
          r.cliente_fatu || '',
          r.nome_clien || '',
          r.contrato || '',
          r.produto || '',
          r.descpro || '',
          r.compet || '',
          normalizeDateField(r.emissao),
          normalizeDateField(r.vencto),
          r.val_total ? String(r.val_total).replace('.', ',') : '',
          r.val_liqd ? String(r.val_liqd).replace('.', ',') : '',
          r.nf_eletr || '',
          formatDateTimeBR(r.updated_at),
        ];
        lines.push(cells.join('\t'));
      }

      await navigator.clipboard.writeText(lines.join('\n'));
      toast.success(`${allRecords.length} registros copiados para a área de transferência`);
    } catch (err) {
      toast.error("Erro ao copiar dados", { duration: 10000 });
      console.error(err);
    } finally {
      setIsExporting(false);
    }
  };

  const hasFilters = debouncedSearch || produtoFilter || tipoContratoFilter || descricaoFilter || lexosFilter !== "todos" || sourceFilter !== "all" || emissaoFrom || emissaoTo || vencimentoFrom || vencimentoTo || updatedFrom || updatedTo || competFrom || competTo || inconsistencia !== "none";

  const clearFilters = () => {
    setSearch("");
    setProdutoFilter("");
    setTipoContratoFilter("");
    setDescricaoFilter("");
    setLexosFilter("todos");
    setSourceFilter("all");
    setEmissaoFrom("");
    setEmissaoTo("");
    setVencimentoFrom("");
    setVencimentoTo("");
    setUpdatedFrom("");
    setUpdatedTo("");
    setCompetFrom("");
    setCompetTo("");
    setInconsistencia("none");
  };

  return (
    <div className="space-y-4">
      {/* Filters */}
      <Card className="p-4 space-y-3">
        {/* Row 1: Search + Lexos toggle + Copy */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Buscar por cliente, organização, código ou NF..."
              className="pl-9 text-sm"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select value={lexosFilter} onValueChange={(v) => setLexosFilter(v as "lexos" | "todos")}>
            <SelectTrigger className="w-[130px] text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos</SelectItem>
              <SelectItem value="lexos">Lexos</SelectItem>
            </SelectContent>
          </Select>
          <div className="flex gap-2 ml-auto">
            {hasFilters && (
              <Button variant="ghost" size="sm" onClick={clearFilters} className="text-xs">
                Limpar filtros
              </Button>
            )}
{canExport && (
            <Button variant="outline" size="sm" onClick={handleCopyToClipboard} disabled={isExporting}>
              {isExporting ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              ) : (
                <Copy className="h-3.5 w-3.5 mr-1.5" />
              )}
              {isExporting ? "Copiando..." : "Copiar tudo"}
            </Button>
            )}
          </div>
        </div>

        {/* Row 2: Produto, Tipo Contrato, Descrição */}
        <div className="flex flex-wrap items-center gap-3">
          <Select value={produtoFilter || "all"} onValueChange={(v) => setProdutoFilter(v === "all" ? "" : v)}>
            <SelectTrigger className="w-[150px] text-sm">
              <SelectValue placeholder="Produto" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os produtos</SelectItem>
              {distinctProdutos.data?.map((p) => (
                <SelectItem key={p} value={p}>{p}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={tipoContratoFilter || "all"} onValueChange={(v) => setTipoContratoFilter(v === "all" ? "" : v)}>
            <SelectTrigger className="w-[220px] text-sm">
              <SelectValue placeholder="Tipo Contrato" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os tipos</SelectItem>
              {distinctTipoContrato.data?.map((t) => (
                <SelectItem key={t} value={t}>{t}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={descricaoFilter || "all"} onValueChange={(v) => setDescricaoFilter(v === "all" ? "" : v)}>
            <SelectTrigger className="w-[250px] text-sm">
              <SelectValue placeholder="Descrição" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as descrições</SelectItem>
              {distinctDescricao.data?.map((d) => (
                <SelectItem key={d} value={d}>{d}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={sourceFilter} onValueChange={(v) => setSourceFilter(v as "all" | "ficha" | "rps" | "rec_contabil")}>
            <SelectTrigger className="w-[160px] text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as fontes</SelectItem>
              <SelectItem value="ficha">Ficha Faturamento</SelectItem>
              <SelectItem value="rps">Importado RPS</SelectItem>
              <SelectItem value="rec_contabil">Receita Contábil</SelectItem>
            </SelectContent>
          </Select>

        </div>

        {/* Row 3: Date filters */}
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground whitespace-nowrap">Competência:</span>
            <Input type="month" className="w-36 text-xs h-8" value={competFrom} onChange={(e) => setCompetFrom(e.target.value)} />
            <span className="text-muted-foreground">a</span>
            <Input type="month" className="w-36 text-xs h-8" value={competTo} onChange={(e) => setCompetTo(e.target.value)} />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground whitespace-nowrap">Emissão:</span>
            <Input type="date" className="w-36 text-xs h-8" value={emissaoFrom} onChange={(e) => setEmissaoFrom(e.target.value)} />
            <span className="text-muted-foreground">a</span>
            <Input type="date" className="w-36 text-xs h-8" value={emissaoTo} onChange={(e) => setEmissaoTo(e.target.value)} />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground whitespace-nowrap">Vencimento:</span>
            <Input type="date" className="w-36 text-xs h-8" value={vencimentoFrom} onChange={(e) => setVencimentoFrom(e.target.value)} />
            <span className="text-muted-foreground">a</span>
            <Input type="date" className="w-36 text-xs h-8" value={vencimentoTo} onChange={(e) => setVencimentoTo(e.target.value)} />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground whitespace-nowrap">Atualizado:</span>
            <Input type="datetime-local" className="w-44 text-xs h-8" value={updatedFrom} onChange={(e) => setUpdatedFrom(e.target.value)} />
            <span className="text-muted-foreground">a</span>
            <Input type="datetime-local" className="w-44 text-xs h-8" value={updatedTo} onChange={(e) => setUpdatedTo(e.target.value)} />
          </div>
        </div>

        {/* Row 4: Inconsistências */}
        <div className="flex flex-wrap items-center gap-3">
          <Select value={inconsistencia} onValueChange={(v) => setInconsistencia(v as any)}>
            <SelectTrigger className={`w-[280px] text-sm ${inconsistencia !== 'none' ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/20' : ''}`}>
              <SelectValue placeholder="Inconsistências" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Sem filtro de inconsistência</SelectItem>
              <SelectItem value="semCompetencia">Faturamento sem competência</SelectItem>
              <SelectItem value="competAnterior2025">Competência anterior a 2025</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Card>

      {/* Summary */}
      <div className="flex items-center gap-4 text-sm">
        <span className="font-medium">{records.data?.total || 0} registros</span>
        {records.data?.sumValTotal ? (
          <span className="text-muted-foreground">
            Val. Total: <span className="font-medium text-foreground">{formatCurrencyBR(records.data.sumValTotal)}</span>
          </span>
        ) : null}
        {records.data?.sumValLiqd ? (
          <span className="text-muted-foreground">
            Val. Líquido: <span className="font-medium text-foreground">{formatCurrencyBR(records.data.sumValLiqd)}</span>
          </span>
        ) : null}
        {records.isLoading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </div>

      {/* Table */}
      <div className="border rounded-md">
        <div className="max-h-[500px] overflow-auto">
          <Table>
            <TableHeader className="sticky top-0 bg-background z-10">
              <TableRow>
                {[
                  { key: 'cliente_fatu', label: 'Cliente' },
                  { key: 'nome_clien', label: 'Nome' },
                  { key: 'contrato', label: 'Contrato' },
                  { key: 'produto', label: 'Produto' },
                  { key: 'descpro', label: 'Descrição' },
                  { key: 'quant', label: 'Qtd', align: 'right' },
                  { key: 'val_total', label: 'Vl Total', align: 'right' },
                  { key: 'compet', label: 'Compet' },
                  { key: 'nf_eletr', label: 'NF' },
                  { key: 'emissao', label: 'Emissão' },
                  { key: 'vencto', label: 'Vencimento' },
                  { key: 'val_liqd', label: 'Vl Líquido', align: 'right' },
                  { key: 'updated_at', label: 'Atualizado' },
                ].map((col) => (
                  <TableHead
                    key={col.key}
                    className={`text-xs cursor-pointer select-none hover:bg-muted/50 transition-colors ${col.align === 'right' ? 'text-right' : ''}`}
                    onClick={() => {
                      if (sortBy === col.key) {
                        setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
                      } else {
                        setSortBy(col.key);
                        setSortDir(col.key === 'updated_at' ? 'desc' : 'asc');
                      }
                      setPage(1);
                    }}
                  >
                    <span className="inline-flex items-center gap-1">
                      {col.label}
                      {sortBy === col.key ? (
                        sortDir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                      ) : (
                        <ArrowUpDown className="h-3 w-3 opacity-30" />
                      )}
                    </span>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {records.data?.records?.map((r: any) => (
                <TableRow key={r.id} className={`text-xs ${r.is_duplicate ? 'opacity-50' : ''}`}>
                  <TableCell className="font-mono">{r.cliente_fatu}</TableCell>
                  <TableCell className="max-w-[120px] truncate">{r.nome_clien}</TableCell>
                  <TableCell className="font-mono">{r.contrato}</TableCell>
                  <TableCell className="font-mono">{r.produto}</TableCell>
                  <TableCell className="max-w-[150px] truncate">{r.descpro}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.quant}</TableCell>
                  <TableCell className="text-right tabular-nums font-medium">{r.val_total}</TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-1">
                      {r.compet}
                      {r.is_duplicate === 1 && (
                        <Badge variant="outline" className="text-[9px] px-1 py-0 font-medium text-orange-600 border-orange-300 bg-orange-50 dark:bg-orange-900/20 dark:text-orange-400 dark:border-orange-700 whitespace-nowrap">Ignorado (duplicado)</Badge>
                      )}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono">
                    <span className="inline-flex items-center gap-1">
                      {r.nf_eletr}
                      {r.source === 'rps' && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400">RPS</span>
                      )}
                      {r.source === 'rec_contabil' && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400">Receita Contábil</span>
                      )}
                    </span>
                  </TableCell>
                  <TableCell>{normalizeDateField(r.emissao)}</TableCell>
                  <TableCell>{normalizeDateField(r.vencto)}</TableCell>
                  <TableCell className="text-right tabular-nums font-medium">{r.val_liqd}</TableCell>
                  <TableCell className="text-muted-foreground whitespace-nowrap">{formatDateTimeBR(r.updated_at)}</TableCell>
                </TableRow>
              ))}
              {(!records.data?.records || records.data.records.length === 0) && !records.isLoading && (
                <TableRow>
                  <TableCell colSpan={13} className="text-center py-8 text-muted-foreground">
                    Nenhum registro encontrado
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">
            Página {page} de {totalPages}
          </span>
          <div className="flex gap-1">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Anterior
            </Button>
            <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
              Próxima
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ========== Importação Tab ==========
function ImportacaoTab() {
  // Selection state
  const [selectionMode, setSelectionMode] = useState<"manual" | "all" | "recent_contracts" | "product" | "outdated">("manual");
  const [manualCodes, setManualCodes] = useState("");
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);
  const [selectedProduct, setSelectedProduct] = useState("");
  const [outdatedDatetime, setOutdatedDatetime] = useState("");

  // Period state
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  // Generation state - persisted in localStorage for resilience
  const [isGenerating, setIsGenerating] = useState(() => {
    return localStorage.getItem("ba360_import_active") === "true";
  });
  const [currentJobId, setCurrentJobId] = useState<string | null>(() => {
    return localStorage.getItem("ba360_import_jobId");
  });

  // Fallback option
  const [useFallback, setUseFallback] = useState(true);

  // Extension state
  const [extensionInstalled, setExtensionInstalled] = useState(false);
  const [extensionConfigured, setExtensionConfigured] = useState(false);
  const [totvsSessionActive, setTotvsSessionActive] = useState(false);
  const [extensionToken, setExtensionToken] = useState<string | null>(null);
  const [showSetupDialog, setShowSetupDialog] = useState(false);

  // Keep the selected job after a pause/completion so its audited result remains available on reload.
  useEffect(() => {
    if (isGenerating && currentJobId) {
      localStorage.setItem("ba360_import_active", "true");
    } else {
      localStorage.removeItem("ba360_import_active");
    }
    if (currentJobId) {
      localStorage.setItem("ba360_import_jobId", currentJobId);
    } else {
      localStorage.removeItem("ba360_import_jobId");
    }
  }, [isGenerating, currentJobId]);

  // Queries for client selection
  const allClients = trpc.totvs.getAllClientCodes.useQuery(undefined, { enabled: selectionMode === "all" });
  const recentContractClients = trpc.totvs.getRecentContractClients.useQuery(undefined, { enabled: selectionMode === "recent_contracts" });
  const productClients = trpc.totvs.getClientsByProduct.useQuery(
    { produto: selectedProduct },
    { enabled: selectionMode === "product" && !!selectedProduct }
  );
  const outdatedClients = trpc.totvs.getClientsOlderThan.useQuery(
    { datetime: outdatedDatetime },
    { enabled: selectionMode === "outdated" && !!outdatedDatetime }
  );
  const availableProducts = trpc.totvs.getAvailableProducts.useQuery();

  // Auto-reattach: check if there's an active job on mount
  const activeJob = trpc.totvs.getActiveJob.useQuery(undefined, {
    // Only check on mount or when not already tracking a job
    enabled: !currentJobId,
    refetchOnWindowFocus: false,
  });

  // Reattach to active job found on server
  useEffect(() => {
    if (activeJob.data && !currentJobId) {
      setCurrentJobId(activeJob.data.jobId);
      setIsGenerating(true);
    }
  }, [activeJob.data]);

  // Fetch once whenever a job is selected; only poll legacy progress while it is active.
  const jobProgress = trpc.totvs.jobProgress.useQuery(
    { jobId: currentJobId || "" },
    { enabled: !!currentJobId, refetchInterval: isGenerating ? 2000 : false, refetchIntervalInBackground: true }
  );
  const jobsList = trpc.totvs.listJobs.useQuery();
  const deleteJob = trpc.totvs.deleteJob.useMutation({
    onSuccess: () => { jobsList.refetch(); toast.success("Job removido"); },
  });

  // Update selectedCodes when selection mode queries return
  useEffect(() => {
    if (selectionMode === "all" && allClients.data) {
      setSelectedCodes(sanitizeClientCodes(allClients.data));
    }
  }, [selectionMode, allClients.data]);

  useEffect(() => {
    if (selectionMode === "recent_contracts" && recentContractClients.data) {
      setSelectedCodes(sanitizeClientCodes(recentContractClients.data));
    }
  }, [selectionMode, recentContractClients.data]);

  useEffect(() => {
    if (selectionMode === "product" && productClients.data) {
      setSelectedCodes(sanitizeClientCodes(productClients.data));
    }
  }, [selectionMode, productClients.data]);

  useEffect(() => {
    if (selectionMode === "outdated" && outdatedClients.data) {
      setSelectedCodes(sanitizeClientCodes(outdatedClients.data));
    }
  }, [selectionMode, outdatedClients.data]);

  const reportedJobStatus = useRef<string | null>(null);

  // Terminal states retain the selected job and surface their distinct outcome.
  useEffect(() => {
    const progress = jobProgress.data;
    if (!progress?.status || progress.status === "running") return;

    setIsGenerating(false);
    setShowStaleWarning(false);
    if (reportedJobStatus.current === progress.status) return;
    reportedJobStatus.current = progress.status;
    jobsList.refetch();

    const status = String(progress.status);
    if (status === "completed" && progress.errorCount === 0) {
      toast.success(`Concluído! ${progress.successCount} clientes confirmados, ${progress.totalRecords} registros`);
    } else if (status === "completed" || status === "completed_with_errors") {
      toast.warning(`Concluída com falhas: ${progress.errorCount} clientes exigem revisão.`);
    } else if (status === "paused") {
      toast.warning("Coleta pausada. Registros confirmados estão seguros e podem ser retomados.");
    } else if (status === "stopped") {
      toast.warning("Importação interrompida. Registros já confirmados estão seguros.");
    }
  }, [jobProgress.data?.status, jobProgress.data?.successCount, jobProgress.data?.errorCount, jobProgress.data?.totalRecords, jobsList]);

  // Detect stale jobs: if generating but no progress change for 2+ minutes, show warning
  const [lastProgressUpdate, setLastProgressUpdate] = useState(Date.now());
  const [showStaleWarning, setShowStaleWarning] = useState(false);
  const prevProcessed = useRef(0);

  useEffect(() => {
    if (jobProgress.data && isGenerating) {
      if (jobProgress.data.processedClients !== prevProcessed.current) {
        prevProcessed.current = jobProgress.data.processedClients;
        setLastProgressUpdate(Date.now());
        setShowStaleWarning(false);
      }
    }
  }, [jobProgress.data?.processedClients, isGenerating]);

  useEffect(() => {
    if (!isGenerating) return;
    const interval = setInterval(() => {
      if (Date.now() - lastProgressUpdate > 120000) {
        setShowStaleWarning(true);
      }
    }, 10000);
    return () => clearInterval(interval);
  }, [isGenerating, lastProgressUpdate]);

  // ========== Extension Communication ==========
  const checkExtensionStatus = useCallback(() => {
    window.postMessage({ type: "BA360_CHECK_EXTENSION" }, "*");
  }, []);

  const checkTotvsSession = useCallback(() => {
    window.postMessage({ type: "BA360_CHECK_TOTVS_SESSION" }, "*");
  }, []);

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.source !== window) return;
      switch (event.data?.type) {
        case "BA360_EXTENSION_STATUS":
          setExtensionInstalled(event.data.installed === true);
          setExtensionConfigured(event.data.configured === true);
          break;
        case "BA360_TOTVS_SESSION_STATUS":
          setTotvsSessionActive(event.data.loggedIn === true);
          break;
        case "BA360_TOKEN_SAVED":
          if (event.data.success) {
            setExtensionConfigured(true);
            toast.success("Token configurado na extensão!");
          }
          break;
        case "BA360_JOB_STARTED":
          if (event.data.jobId) {
            reportedJobStatus.current = null;
            setCurrentJobId(event.data.jobId);
            setIsGenerating(true);
          }
          break;
        case "BA360_GENERATE_RESULT":
          handleBatchComplete(event.data);
          break;
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { checkExtensionStatus(); checkTotvsSession(); }, 500);
    const interval = setInterval(() => { checkExtensionStatus(); checkTotvsSession(); }, 10000);
    return () => { clearTimeout(timer); clearInterval(interval); };
  }, [checkExtensionStatus, checkTotvsSession]);

  const handleBatchComplete = (data: any) => {
    const errorText = String(data.error || "");
    const errorSource = String(data.authSource || data.errorSource || data.source || data.code || "").toLowerCase();
    const lowerError = errorText.toLowerCase();
    const isAppTokenError = /token|app/.test(errorSource) || /token|401|inválido|invalido/.test(lowerError);
    const isTotvsAuthError = /totvs|session|login|auth/.test(errorSource) || /totvs|sessão|sessao|login/.test(lowerError);
    const isNetworkError = /network|connection|offline|server/.test(errorSource) || /conexão|conexao|rede|indisponível|indisponivel/.test(lowerError);

    const showBatchError = () => {
      if (isAppTokenError) {
        toast.error("Token do aplicativo inválido ou expirado. Reconfigure a extensão.", { duration: 10000 });
        handleOpenSetup();
      } else if (isTotvsAuthError) {
        toast.error("Sessão TOTVS indisponível. Entre novamente no portal TOTVS e retome a coleta.", { duration: 10000 });
      } else if (isNetworkError) {
        toast.warning("Falha de rede. A coleta foi pausada; registros confirmados permanecem seguros.", { duration: 10000 });
      } else {
        toast.error(errorText || "Falha ao comunicar com a extensão.", { duration: 10000 });
      }
    };

    if (!data.success && data.error && !data.jobId) {
      setIsGenerating(false);
      showBatchError();
      return;
    }
    if (data.jobId) setCurrentJobId(data.jobId);
    if (!data.success && data.error) {
      setIsGenerating(false);
      showBatchError();
      jobsList.refetch();
      return;
    }
    if (["paused", "stopped", "completed", "completed_with_errors"].includes(String(data.status))) {
      setIsGenerating(false);
      jobsList.refetch();
      if (data.status === "paused") {
        toast.warning("Coleta pausada. Registros confirmados estão seguros e podem ser retomados.");
      } else if (data.status === "completed_with_errors") {
        toast.warning("Coleta concluída com falhas. Revise os detalhes para retomar seletivamente.");
      }
    }
  };

  // ========== Handlers ==========
  const handleAddManualCodes = () => {
    const codes = sanitizeClientCodes(manualCodes.split(/[\n,;]+/));
    if (codes.length === 0) {
      toast.error("Nenhum código válido encontrado");
      return;
    }
    setSelectedCodes(codes);
    setManualCodes("");
    toast.success(`${codes.length} códigos adicionados na seleção`);
  };

  const handleOpenSetup = () => {
    setShowSetupDialog(true);
    fetch("/api/totvs-extension/token", { credentials: "include" })
      .then((r) => r.json())
      .then((data) => { if (data.token) setExtensionToken(data.token); })
      .catch(() => {});
  };

  const handleConfigureExtension = () => {
    if (!extensionToken) {
      toast.error("Erro ao gerar token. Recarregue a página.");
      return;
    }
    const configUrl = `${window.location.origin}/totvs?ext-token=${extensionToken}`;
    window.open(configUrl, "_blank");
    toast.success("Uma nova aba foi aberta para configurar a extensão.");
  };

  const handleGenerate = () => {
    const normalizedCodes = sanitizeClientCodes(selectedCodes);
    if (!dateFrom || !dateTo) {
      toast.error("Defina o período (data inicial e final)");
      return;
    }
    if (normalizedCodes.length === 0) {
      toast.error("Nenhum cliente selecionado");
      return;
    }
    if (!extensionInstalled || !extensionConfigured) {
      toast.error("Extensão não instalada ou não configurada.");
      handleOpenSetup();
      return;
    }
    if (!totvsSessionActive) {
      toast.error("Sessão TOTVS não ativa. Faça login no portal TOTVS primeiro.");
      window.open("https://suporte.totvs.com/portal/p/10098/autoatendimento-interno", "_blank");
      return;
    }

    setIsGenerating(true);
    setCurrentJobId(null);
    setSelectedCodes(normalizedCodes);
    reportedJobStatus.current = null;

    window.postMessage({
      type: "BA360_GENERATE_BATCH",
      clients: normalizedCodes,
      dateFrom,
      dateTo,
      useFallback,
    }, "*");
  };

  const stopJob = trpc.totvs.stopJob.useMutation({
    onSuccess: () => { jobsList.refetch(); },
  });

  const handleAbort = () => {
    if (currentJobId) {
      stopJob.mutate({ jobId: currentJobId });
    }
    setIsGenerating(false);
    setShowStaleWarning(false);
    window.postMessage({ type: "BA360_ABORT_GENERATION" }, "*");
    toast.info("Importação interrompida. Os registros já salvos estão seguros.");
  };

  const isConnected = extensionInstalled && extensionConfigured && totvsSessionActive;
  const progressData = jobProgress.data;

  const handleResume = (plan: BillingResumePlan) => {
    if (!isConnected) {
      handleOpenSetup();
      return;
    }
    const clients = sanitizeClientCodes(plan.clients);
    if (clients.length === 0) {
      toast.error("Não há clientes elegíveis para retomar.");
      return;
    }
    const normalizedPlan = { ...plan, clients };
    reportedJobStatus.current = null;
    setCurrentJobId(normalizedPlan.jobId);
    setSelectedCodes(clients);
    setDateFrom(normalizedPlan.dateFrom);
    setDateTo(normalizedPlan.dateTo);
    setUseFallback(normalizedPlan.useFallback);
    setIsGenerating(true);
    window.postMessage({ type: "BA360_RESUME_FATURAMENTO", plan: normalizedPlan }, "*");
  };

  const isLoadingSelection = (
    (selectionMode === "all" && allClients.isLoading) ||
    (selectionMode === "recent_contracts" && recentContractClients.isLoading) ||
    (selectionMode === "product" && productClients.isLoading) ||
    (selectionMode === "outdated" && outdatedClients.isLoading)
  );

  return (
    <div className="space-y-4">
      {/* Client Selection */}
      <Card className="p-4 space-y-4">
        <h3 className="text-sm font-medium flex items-center gap-2">
          <Users className="h-4 w-4" />
          Seleção de Clientes
        </h3>

        {/* Selection mode buttons */}
        <div className="flex flex-wrap gap-2">
          <Button
            variant={selectionMode === "manual" ? "default" : "outline"}
            size="sm"
            onClick={() => { setSelectionMode("manual"); setSelectedCodes([]); }}
          >
            <ClipboardList className="h-3.5 w-3.5 mr-1.5" />
            Colar códigos
          </Button>
          <Button
            variant={selectionMode === "all" ? "default" : "outline"}
            size="sm"
            onClick={() => setSelectionMode("all")}
          >
            <Users className="h-3.5 w-3.5 mr-1.5" />
            Todos os clientes
          </Button>
          <Button
            variant={selectionMode === "recent_contracts" ? "default" : "outline"}
            size="sm"
            onClick={() => setSelectionMode("recent_contracts")}
          >
            <Calendar className="h-3.5 w-3.5 mr-1.5" />
            Contratos últimos 30 dias
          </Button>
          <Button
            variant={selectionMode === "product" ? "default" : "outline"}
            size="sm"
            onClick={() => setSelectionMode("product")}
          >
            <Package className="h-3.5 w-3.5 mr-1.5" />
            Por produto
          </Button>
          <Button
            variant={selectionMode === "outdated" ? "default" : "outline"}
            size="sm"
            onClick={() => setSelectionMode("outdated")}
          >
            <Clock className="h-3.5 w-3.5 mr-1.5" />
            Desatualizados antes de...
          </Button>
        </div>

        {/* Manual code input */}
        {selectionMode === "manual" && (
          <div className="space-y-2">
            <textarea
              className="w-full h-24 text-sm border rounded-md p-3 font-mono resize-y bg-background"
              placeholder="Cole os códigos dos clientes (um por linha, ou separados por vírgula/ponto-e-vírgula)&#10;Ex: TDCL01, TDCL02, TDCL03"
              value={manualCodes}
              onChange={(e) => setManualCodes(e.target.value)}
            />
            <Button size="sm" onClick={handleAddManualCodes} disabled={!manualCodes.trim()}>
              <Plus className="h-3.5 w-3.5 mr-1.5" />
              Adicionar
            </Button>
          </div>
        )}

        {/* Product selector */}
        {selectionMode === "product" && (
          <Select value={selectedProduct || "none"} onValueChange={(v) => setSelectedProduct(v === "none" ? "" : v)}>
            <SelectTrigger className="w-[250px] text-sm">
              <SelectValue placeholder="Selecione o produto" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Selecione o produto</SelectItem>
              {availableProducts.data?.map((p) => (
                <SelectItem key={p} value={p}>{p}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {/* Outdated datetime selector */}
        {selectionMode === "outdated" && (
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Último registro anterior a:</span>
            <Input
              type="datetime-local"
              className="w-52 text-sm"
              value={outdatedDatetime}
              onChange={(e) => setOutdatedDatetime(e.target.value)}
            />
          </div>
        )}

        {/* Selection summary */}
        <div className="flex items-center gap-2 p-3 rounded-md bg-muted/50 border">
          {isLoadingSelection ? (
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-green-600" />
          )}
          <span className="text-sm font-medium">
            {isLoadingSelection ? "Carregando..." : `${selectedCodes.length} clientes na seleção`}
          </span>
        </div>
      </Card>

      {/* Period Selection */}
      <Card className="p-4 space-y-3">
        <h3 className="text-sm font-medium flex items-center gap-2">
          <Calendar className="h-4 w-4" />
          Período de Faturamento
        </h3>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Input
              type="date"
              className="w-40 text-sm"
              value={formatInputDate(dateFrom)}
              onChange={(e) => setDateFrom(parseInputDate(e.target.value))}
              disabled={isGenerating}
            />
            <span className="text-sm text-muted-foreground">a</span>
            <Input
              type="date"
              className="w-40 text-sm"
              value={formatInputDate(dateTo)}
              onChange={(e) => setDateTo(parseInputDate(e.target.value))}
              disabled={isGenerating}
            />
          </div>
          <div className="flex gap-1.5">
            {[
              { label: "Mês atual", value: "current" },
              { label: "Mês anterior", value: "previous" },
              { label: "Últimos 3m", value: "last3" },
              { label: "Este ano", value: "year" },
            ].map((shortcut) => (
              <Button
                key={shortcut.value}
                variant="outline"
                size="sm"
                className="text-xs"
                disabled={isGenerating}
                onClick={() => {
                  const dates = getDateShortcut(shortcut.value);
                  setDateFrom(dates.from);
                  setDateTo(dates.to);
                }}
              >
                {shortcut.label}
              </Button>
            ))}
          </div>
        </div>
      </Card>

      {/* Generate */}
      <Card className="p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-medium">Importar via Extensão</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              {selectedCodes.length} clientes selecionados
              {dateFrom && dateTo && ` • ${dateFrom.replace(/(\d{4})(\d{2})(\d{2})/, "$3/$2/$1")} a ${dateTo.replace(/(\d{4})(\d{2})(\d{2})/, "$3/$2/$1")}`}
            </p>
            <label className="flex items-center gap-2 mt-2 cursor-pointer">
              <input
                type="checkbox"
                checked={useFallback}
                onChange={(e) => setUseFallback(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-gray-300"
                disabled={isGenerating}
              />
              <span className="text-xs text-muted-foreground">Usar fallback NF Consulta (mais lento, recupera falhas)</span>
            </label>
          </div>
          <div className="flex items-center gap-2">
            {/* Connection Status */}
            {isConnected ? (
              <Badge variant="outline" className="text-green-600 border-green-200 bg-green-50 gap-1.5">
                <Wifi className="h-3 w-3" />
                Conectada
              </Badge>
            ) : (
              <Button size="sm" variant="outline" onClick={handleOpenSetup}>
                <KeyRound className="h-3.5 w-3.5 mr-1.5" />
                Configurar Extensão
              </Button>
            )}
            {isGenerating ? (
              <Button variant="destructive" size="sm" onClick={handleAbort}>
                Parar
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={handleGenerate}
                disabled={selectedCodes.length === 0 || !dateFrom || !dateTo}
              >
                <Play className="h-3.5 w-3.5 mr-1.5" />
                Importar
              </Button>
            )}
          </div>
        </div>

        {/* Extension not connected warning */}
        {!isConnected && (
          <div className="flex items-center gap-2 p-3 rounded-md bg-amber-50 border border-amber-200">
            <ExternalLink className="h-4 w-4 text-amber-600" />
            <div className="text-xs text-amber-700">
              {!extensionInstalled && "Extensão não detectada. "}
              {extensionInstalled && !extensionConfigured && "Token não configurado. "}
              {extensionInstalled && extensionConfigured && !totvsSessionActive && (
                <>
                  Sessão TOTVS inativa.{" "}
                  <a href="https://suporte.totvs.com/portal/p/10098/autoatendimento-interno" target="_blank" rel="noopener noreferrer" className="underline font-medium">
                    Abrir Portal TOTVS
                  </a>
                </>
              )}
            </div>
          </div>
        )}

        {/* Progress */}
        {isGenerating && progressData && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span className="font-semibold flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                {progressData.processedClients} / {progressData.totalClients}
              </span>
              <span className="text-muted-foreground flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" />
                {progressData.estimatedRemainingMs > 0
                  ? `${formatDuration(progressData.estimatedRemainingMs)} restantes`
                  : "Calculando..."}
              </span>
            </div>
            <Progress value={(progressData.processedClients / progressData.totalClients) * 100} />
            <div className="flex gap-4 text-xs text-muted-foreground">
              <span className="text-green-600">✓ {progressData.successCount} sucesso</span>
              <span className="text-red-600">✗ {progressData.errorCount} erros</span>
              <span>{progressData.totalRecords} registros</span>
            </div>
          </div>
        )}

        {isGenerating && !progressData && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Iniciando importação...
          </div>
        )}

        {/* Stale warning - no progress for 2+ minutes */}
        {isGenerating && showStaleWarning && (
          <div className="flex items-center justify-between p-3 rounded-md bg-amber-50 border border-amber-200">
            <div className="flex items-center gap-2 text-xs text-amber-700">
              <WifiOff className="h-4 w-4 text-amber-600" />
              <span>A importação parece travada (sem progresso há mais de 2 minutos). A extensão pode ter perdido a conexão.</span>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => {
                  setShowStaleWarning(false);
                  setLastProgressUpdate(Date.now());
                  // Try to re-trigger the extension
                  window.postMessage({ type: "BA360_CHECK_EXTENSION" }, "*");
                  toast.info("Verificando conexão com a extensão...");
                }}
              >
                Verificar
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs text-red-600 hover:text-red-700"
                onClick={handleAbort}
              >
                Parar
              </Button>
            </div>
          </div>
        )}

        {/* Completed job summary */}
        {!isGenerating && progressData && progressData.status === "completed" && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-sm font-medium text-green-700">
              <CheckCircle2 className="h-4 w-4" />
              Importação concluída
            </div>
            <div className="flex gap-4 text-xs text-muted-foreground">
              <span className="text-green-600">✓ {progressData.successCount} clientes ok</span>
              <span className="text-red-600">✗ {progressData.errorCount} com erro</span>
              <span>{progressData.totalRecords} registros salvos</span>
            </div>
            {progressData.errors && progressData.errors.length > 0 && (
              <div className="max-h-[150px] overflow-y-auto border rounded-md p-2 bg-red-50/50 space-y-0.5 mt-2">
                {progressData.errors.map((e: any, i: number) => (
                  <div key={i} className="text-xs font-mono flex gap-2">
                    <span className="font-medium">{e.code}</span>
                    <span className="text-red-600">{e.error}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Card>

      {currentJobId && (
        <BillingImportRecovery
          jobId={currentJobId}
          isGenerating={isGenerating}
          connectionReady={isConnected}
          onConfigure={handleOpenSetup}
          onResume={handleResume}
        />
      )}

      {/* Job History */}
      {jobsList.data && jobsList.data.length > 0 && (
        <Card className="p-4 space-y-3">
          <h3 className="text-sm font-medium flex items-center gap-2">
            <History className="h-4 w-4" />
            Histórico de Importações
          </h3>
          <div className="space-y-2">
            {jobsList.data.slice(0, 10).map((job) => {
              const jobStatus = importJobStatusMeta(String(job.status), Number(job.errorCount || 0));
              const isSelected = currentJobId === job.id;
              return (
              <div
                key={job.id}
                className={`flex items-center justify-between gap-3 p-3 border rounded-md transition-colors ${isSelected ? "border-primary bg-primary/5" : "hover:bg-muted/30"}`}
              >
                <div className="flex items-center gap-3">
                  <Badge variant="outline" className={jobStatus.className}>
                    {jobStatus.label}
                  </Badge>
                  <div className="text-xs text-muted-foreground">
                    <span className="font-medium">{job.totalRecords} registros</span>
                    {" • "}
                    {job.successCount} clientes ok
                    {job.errorCount > 0 && `, ${job.errorCount} erros`}
                    {" • "}
                    {job.dateFrom && job.dateTo && `${job.dateFrom.replace(/(\d{4})(\d{2})(\d{2})/, "$3/$2/$1")} a ${job.dateTo.replace(/(\d{4})(\d{2})(\d{2})/, "$3/$2/$1")}`}
                    {" • "}
                    {new Date(job.startedAt).toLocaleString("pt-BR")}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => {
                      setCurrentJobId(job.id);
                      if (job.status === "running") {
                        reportedJobStatus.current = null;
                        setIsGenerating(true);
                        toast.info("Reatachado ao job em andamento. Monitorando progresso...");
                      }
                    }}
                  >
                    Ver detalhes
                  </Button>
                  {job.status === "running" && !isGenerating && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => {
                        setCurrentJobId(job.id);
                        setIsGenerating(true);
                        toast.info("Reatachado ao job em andamento. Monitorando progresso...");
                      }}
                    >
                      Monitorar
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs text-red-600 hover:text-red-700"
                    onClick={() => {
                      if (window.confirm("Excluir esta importação também remove os registros financeiros vinculados a ela. Esta ação não pode ser desfeita. Deseja continuar?")) {
                        deleteJob.mutate({ jobId: job.id });
                      }
                    }}
                    title="Excluir importação e registros financeiros"
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            )})}
          </div>
        </Card>
      )}

      {/* Setup Dialog */}
      <Dialog open={showSetupDialog} onOpenChange={setShowSetupDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5" />
              Configurar Extensão TOTVS
            </DialogTitle>
            <DialogDescription>
              A extensão Chrome faz as requisições diretamente ao portal TOTVS e envia os resultados para o ADM Lexos.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <div className="flex items-center gap-3 p-3 rounded-md border">
                {extensionInstalled ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <XCircle className="h-4 w-4 text-red-500" />}
                <span className="text-sm">Extensão instalada</span>
              </div>
              <div className="flex items-center gap-3 p-3 rounded-md border">
                {extensionConfigured ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <XCircle className="h-4 w-4 text-red-500" />}
                <span className="text-sm">Token configurado</span>
              </div>
              <div className="flex items-center gap-3 p-3 rounded-md border">
                {totvsSessionActive ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <XCircle className="h-4 w-4 text-red-500" />}
                <span className="text-sm">Sessão TOTVS ativa</span>
              </div>
            </div>

            <div className="space-y-3 p-4 rounded-md border bg-muted/30">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <div className="flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold bg-primary text-primary-foreground">1</div>
                  <span className="text-sm font-medium">Instalar extensão</span>
                </div>
                <div className="ml-8">
                  <a
                    href="/api/totvs-extension/download"
                    download="adm-lexos-extension-v5.9.9.zip"
                    className="text-xs text-primary underline hover:no-underline"
                    onClick={() => toast.info("Download iniciado. Descompacte e instale em chrome://extensions com Modo Desenvolvedor.")}
                  >
                    Baixar extensão (.zip)
                  </a>
                  <p className="text-xs text-muted-foreground mt-1">
                    Descompacte e instale em <code className="px-1 py-0.5 bg-muted rounded">chrome://extensions</code> (Modo Desenvolvedor)
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <div className="flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold bg-primary text-primary-foreground">2</div>
                  <span className="text-sm font-medium">Configurar token</span>
                </div>
                <div className="ml-8">
                  <Button size="sm" variant="outline" className="h-7 text-xs" onClick={handleConfigureExtension}>
                    Configurar Token na Extensão
                  </Button>
                  <p className="text-xs text-muted-foreground mt-1">
                    Abre uma nova aba que configura automaticamente o token na extensão.
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <div className="flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold bg-primary text-primary-foreground">3</div>
                  <span className="text-sm font-medium">Login no Portal TOTVS</span>
                </div>
                <div className="ml-8">
                  <a href="https://suporte.totvs.com/portal/p/10098/autoatendimento-interno" target="_blank" rel="noopener noreferrer" className="text-xs text-primary underline hover:no-underline">
                    Abrir Portal TOTVS →
                  </a>
                  <p className="text-xs text-muted-foreground mt-1">
                    Faça login normalmente. A extensão usará sua sessão automaticamente.
                  </p>
                </div>
              </div>
            </div>

            <p className="text-xs text-muted-foreground">
              Após os 3 passos, volte aqui e clique em "Importar". A extensão fará as requisições diretamente usando sua sessão do portal.
            </p>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowSetupDialog(false)}>
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
