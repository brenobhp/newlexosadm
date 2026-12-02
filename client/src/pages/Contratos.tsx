import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { trpc } from "@/lib/trpc";
import { sanitizeClientCodes } from "@shared/clientCode";
import { useAuth } from "@/_core/hooks/useAuth";
import { useCanExport } from "@/hooks/useCanExport";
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
  DialogTrigger,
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
  FileText,
} from "lucide-react";
import { toast } from "sonner";

// ========== Helper Functions ==========
function normalizeDateField(val: any): string | null {
  if (!val) return null;
  if (typeof val === "string" && val.startsWith("1900-01-01")) return null;
  if (val instanceof Date) {
    if (val.getFullYear() === 1900) return null;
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

function formatDuration(ms: number): string {
  if (ms <= 0) return "";
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  if (minutes > 0) return `~${minutes}min ${seconds}s`;
  return `~${seconds}s`;
}

// ========== Main Component ==========
export default function ContratosPage() {
  return <ContratosContent />;
}

function ContratosContent() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [activeTab, setActiveTab] = useState<"contratos" | "importacao" | "importacao_clientes" | "importacao_contatos" | "importacao_categorias">("contratos");

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Contratos</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Registros de contratos importados do TOTVS/Empodera
        </p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b">
        <button
          onClick={() => setActiveTab("contratos")}
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "contratos"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          Contratos
        </button>
        {isAdmin && (
          <button
            onClick={() => setActiveTab("importacao")}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === "importacao"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            Importação Contratos
          </button>
        )}
        {isAdmin && (
          <button
            onClick={() => setActiveTab("importacao_clientes")}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === "importacao_clientes"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            Importação Clientes
          </button>
        )}
        {isAdmin && (
          <button
            onClick={() => setActiveTab("importacao_contatos")}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === "importacao_contatos"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            Importação Contatos
          </button>
        )}
        {isAdmin && (
          <button
            onClick={() => setActiveTab("importacao_categorias")}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === "importacao_categorias"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            Importação Categorias
          </button>
        )}

      </div>

      {activeTab === "contratos" && <ContratosTab />}
      {activeTab === "importacao" && isAdmin && <ImportacaoContratosTab />}
      {activeTab === "importacao_clientes" && isAdmin && <ImportacaoClientesTab />}
      {activeTab === "importacao_contatos" && isAdmin && <ImportacaoContatosEmpoderaTab />}
      {activeTab === "importacao_categorias" && isAdmin && <ImportacaoCategoriasTab />}

    </div>
  );
}

// ========== Contratos Tab (Main Listing) ==========
function ContratosTab() {
  const canExport = useCanExport();
  const [page, setPage] = useState(1);
  const [pageSize] = useState(50);
  const [search, setSearch] = useState("");
  const [produtoFilter, setProdutoFilter] = useState("");
  const [tipoContratoFilter, setTipoContratoFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [updatedFrom, setUpdatedFrom] = useState("");
  const [updatedTo, setUpdatedTo] = useState("");

  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  // Reset page when filters change
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, produtoFilter, tipoContratoFilter, statusFilter, updatedFrom, updatedTo]);

  const records = trpc.contratos.listContratos.useQuery({
    page,
    pageSize,
    search: debouncedSearch || undefined,
    produto: produtoFilter || undefined,
    tipoContrato: tipoContratoFilter || undefined,
    statusContrato: statusFilter || undefined,
    updatedAfter: updatedFrom || undefined,
    updatedBefore: updatedTo || undefined,
  });

  const distinctProdutos = trpc.contratos.distinctProdutos.useQuery();
  const distinctTipoContrato = trpc.contratos.distinctTipoContrato.useQuery();
  const distinctStatus = trpc.contratos.distinctStatus.useQuery();

  const totalPages = Math.ceil((records.data?.total || 0) / pageSize);

  const exportUtils = trpc.useUtils();
  const [isExporting, setIsExporting] = useState(false);

  const handleCopyToClipboard = async () => {
    setIsExporting(true);
    try {
      const result = await exportUtils.contratos.exportAllContratos.fetch({
        search: debouncedSearch || undefined,
        produto: produtoFilter || undefined,
        tipoContrato: tipoContratoFilter || undefined,
        statusContrato: statusFilter || undefined,
        updatedAfter: updatedFrom || undefined,
        updatedBefore: updatedTo || undefined,
      });

      const allRecords = result?.rows;
      if (!allRecords || allRecords.length === 0) {
        toast.error("Nenhum dado para exportar", { duration: 10000 });
        return;
      }

      const headers = [
        "CODIGO_T", "CONTRATO", "ITEM", "PRODUTO", "DESC_PRODUTO", "TIPO_CONTRATO",
        "STATUS", "DATA_ASSINATURA", "DATA_SITUACAO", "QTD", "VL_UNITARIO",
        "VL_TOTAL_BRUTO", "VL_TOTAL_CONTRATO", "CLIENTE_NOME", "ORG_NOME", "ATUALIZADO_EM",
      ];

      const lines = [headers.join('\t')];
      for (const r of allRecords) {
        const cells = [
          r.codigo_t || '',
          r.numero_contrato || '',
          r.item || '',
          r.codigo_produto || '',
          r.descricao_produto || '',
          r.plano_tipo_contrato || '',
          r.status_contrato || '',
          normalizeDateField(r.data_assinatura_item) || '',
          normalizeDateField(r.data_situacao) || '',
          r.quantidade_item || '',
          r.valor_unitario || '',
          r.valor_total_bruto || '',
          r.valor_total_contrato || '',
          r.cliente_nome || '',
          r.org_nome || '',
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

  const hasFilters = debouncedSearch || produtoFilter || tipoContratoFilter || statusFilter || updatedFrom || updatedTo;

  const clearFilters = () => {
    setSearch("");
    setProdutoFilter("");
    setTipoContratoFilter("");
    setStatusFilter("");
    setUpdatedFrom("");
    setUpdatedTo("");
  };

  return (
    <div className="space-y-4">
      {/* Filters */}
      <Card className="p-4 space-y-3">
        {/* Row 1: Search + Copy */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Buscar por cliente, contrato, produto ou organização..."
              className="pl-9 text-sm"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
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

        {/* Row 2: Produto, Tipo Contrato, Status */}
        <div className="flex flex-wrap items-center gap-3">
          <Select value={produtoFilter || "all"} onValueChange={(v) => setProdutoFilter(v === "all" ? "" : v)}>
            <SelectTrigger className="w-[180px] text-sm">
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
          <Select value={statusFilter || "all"} onValueChange={(v) => setStatusFilter(v === "all" ? "" : v)}>
            <SelectTrigger className="w-[160px] text-sm">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os status</SelectItem>
              {distinctStatus.data?.map((s) => (
                <SelectItem key={s} value={s}>{s}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Row 3: Date filters */}
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground whitespace-nowrap">Atualizado:</span>
            <Input type="date" className="w-36 text-xs h-8" value={updatedFrom} onChange={(e) => setUpdatedFrom(e.target.value)} />
            <span className="text-muted-foreground">a</span>
            <Input type="date" className="w-36 text-xs h-8" value={updatedTo} onChange={(e) => setUpdatedTo(e.target.value)} />
          </div>
        </div>
      </Card>

      {/* Summary */}
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <span>
          <strong className="text-foreground">{records.data?.total || 0}</strong> contratos encontrados
        </span>
        {records.isLoading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </div>

      {/* Table */}
      <div className="border rounded-md">
        <div className="max-h-[500px] overflow-auto">
          <Table>
            <TableHeader className="sticky top-0 bg-background z-10">
              <TableRow>
                <TableHead className="text-xs">Cliente</TableHead>
                <TableHead className="text-xs">Nome</TableHead>
                <TableHead className="text-xs">Contrato</TableHead>
                <TableHead className="text-xs">Item</TableHead>
                <TableHead className="text-xs">Produto</TableHead>
                <TableHead className="text-xs">Tipo Contrato</TableHead>
                <TableHead className="text-xs">Status</TableHead>
                <TableHead className="text-xs">Assinatura</TableHead>
                <TableHead className="text-xs text-right">Qtd</TableHead>
                <TableHead className="text-xs text-right">Vl Total</TableHead>
                <TableHead className="text-xs">Atualizado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {records.data?.rows?.map((r: any) => (
                <TableRow key={r.id} className="text-xs">
                  <TableCell className="font-mono">{r.codigo_t}</TableCell>
                  <TableCell className="max-w-[120px] truncate">{r.cliente_nome}</TableCell>
                  <TableCell className="font-mono">{r.numero_contrato}</TableCell>
                  <TableCell className="font-mono">{r.item || "—"}</TableCell>
                  <TableCell className="font-mono">{r.codigo_produto}</TableCell>
                  <TableCell className="max-w-[140px] truncate">{r.plano_tipo_contrato || "—"}</TableCell>
                  <TableCell>
                    <Badge
                      variant="outline"
                      className={
                        r.status_contrato === "Ativo"
                          ? "text-green-600 border-green-200 bg-green-50 text-[10px]"
                          : r.status_contrato === "Cancelado"
                          ? "text-red-600 border-red-200 bg-red-50 text-[10px]"
                          : "text-amber-600 border-amber-200 bg-amber-50 text-[10px]"
                      }
                    >
                      {r.status_contrato || "—"}
                    </Badge>
                  </TableCell>
                  <TableCell>{normalizeDateField(r.data_assinatura_item) || "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.quantidade_item || "—"}</TableCell>
                  <TableCell className="text-right tabular-nums font-medium">{r.valor_total_contrato || "—"}</TableCell>
                  <TableCell className="text-muted-foreground whitespace-nowrap">{formatDateTimeBR(r.updated_at)}</TableCell>
                </TableRow>
              ))}
              {(!records.data?.rows || records.data.rows.length === 0) && !records.isLoading && (
                <TableRow>
                  <TableCell colSpan={11} className="text-center py-8 text-muted-foreground">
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

// ========== Importação Contratos Tab ==========
function ImportacaoContratosTab() {
  // Selection state
  const [selectionMode, setSelectionMode] = useState<"manual" | "all" | "recent_contracts" | "product" | "outdated">("manual");
  const [manualCodes, setManualCodes] = useState("");
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);
  const [selectedProduct, setSelectedProduct] = useState("");
  const [outdatedDatetime, setOutdatedDatetime] = useState("");

  // Generation state - persisted in localStorage for resilience
  const [isGenerating, setIsGenerating] = useState(() => {
    return localStorage.getItem("ba360_contratos_import_active") === "true";
  });
  const [currentJobId, setCurrentJobId] = useState<string | null>(() => {
    return localStorage.getItem("ba360_contratos_import_jobId");
  });

  // Extension state
  const [extensionInstalled, setExtensionInstalled] = useState(false);
  const [extensionConfigured, setExtensionConfigured] = useState(false);
  const [empoderaAuthActive, setEmpoderaAuthActive] = useState(false);
  const [extensionToken, setExtensionToken] = useState<string | null>(null);
  const [showSetupDialog, setShowSetupDialog] = useState(false);

  // Persist import state to localStorage
  useEffect(() => {
    if (isGenerating && currentJobId) {
      localStorage.setItem("ba360_contratos_import_active", "true");
      localStorage.setItem("ba360_contratos_import_jobId", currentJobId);
    } else if (!isGenerating) {
      localStorage.removeItem("ba360_contratos_import_active");
      localStorage.removeItem("ba360_contratos_import_jobId");
    }
  }, [isGenerating, currentJobId]);

  // Queries for client selection
  const allClients = trpc.contratos.getAllClientCodes.useQuery(undefined, { enabled: selectionMode === "all" });
  const recentContractClients = trpc.contratos.getRecentContractClients.useQuery(undefined, { enabled: selectionMode === "recent_contracts" });
  const productClients = trpc.contratos.getClientsByProduct.useQuery(
    { produto: selectedProduct },
    { enabled: selectionMode === "product" && !!selectedProduct }
  );
  const outdatedClients = trpc.contratos.getClientsOlderThan.useQuery(
    { datetime: outdatedDatetime },
    { enabled: selectionMode === "outdated" && !!outdatedDatetime }
  );
  const availableProducts = trpc.contratos.getAvailableProducts.useQuery();

  // Auto-reattach: check if there's an active job on mount
  const activeJob = trpc.contratos.getActiveContratosJob.useQuery(undefined, {
    enabled: !currentJobId,
    refetchOnWindowFocus: false,
  });

  // Reattach to active job found on server
  useEffect(() => {
    if (activeJob.data && !currentJobId) {
      setCurrentJobId(activeJob.data.job_id);
      setIsGenerating(true);
    }
  }, [activeJob.data]);

  // Job progress polling
  const jobProgress = trpc.contratos.contratosJobProgress.useQuery(
    { jobId: currentJobId || "" },
    { enabled: !!currentJobId, refetchInterval: isGenerating ? 2000 : false, refetchIntervalInBackground: true }
  );
  const jobsList = trpc.contratos.listContratosJobs.useQuery();
  const deleteJob = trpc.contratos.deleteContratosJob.useMutation({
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

  // When job progress shows completed/stopped, stop generating
  useEffect(() => {
    if (jobProgress.data?.status === "completed" && isGenerating) {
      setIsGenerating(false);
      toast.success(
        `Concluído! ${jobProgress.data.success_count} clientes ok, ${jobProgress.data.error_count} com erro, ${jobProgress.data.total_records} registros`
      );
      jobsList.refetch();
    }
    if (jobProgress.data?.status === "stopped" && isGenerating) {
      setIsGenerating(false);
      toast.info("Importação interrompida.");
      jobsList.refetch();
    }
  }, [jobProgress.data?.status]);

  // Detect stale jobs
  const [lastProgressUpdate, setLastProgressUpdate] = useState(Date.now());
  const [showStaleWarning, setShowStaleWarning] = useState(false);
  const prevProcessed = useRef(0);

  useEffect(() => {
    if (jobProgress.data && isGenerating) {
      if (jobProgress.data.processed_clients !== prevProcessed.current) {
        prevProcessed.current = jobProgress.data.processed_clients;
        setLastProgressUpdate(Date.now());
        setShowStaleWarning(false);
      }
    }
  }, [jobProgress.data?.processed_clients, isGenerating]);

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

  const checkEmpoderaAuth = useCallback(() => {
    window.postMessage({ type: "BA360_CHECK_EMPODERA_AUTH" }, "*");
  }, []);

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.source !== window) return;
      switch (event.data?.type) {
        case "BA360_EXTENSION_STATUS":
          setExtensionInstalled(event.data.installed === true);
          setExtensionConfigured(event.data.configured === true);
          break;
        case "BA360_EMPODERA_AUTH_STATUS":
          setEmpoderaAuthActive(event.data.hasAuth === true);
          break;
        case "BA360_TOKEN_SAVED":
          if (event.data.success) {
            setExtensionConfigured(true);
            toast.success("Token configurado na extensão!");
          }
          break;
        case "BA360_JOB_STARTED":
          if (event.data.jobId) setCurrentJobId(event.data.jobId);
          break;
        case "BA360_CONTRATOS_RESULT":
          handleBatchComplete(event.data);
          break;
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { checkExtensionStatus(); checkEmpoderaAuth(); }, 500);
    const interval = setInterval(() => { checkExtensionStatus(); checkEmpoderaAuth(); }, 10000);
    return () => { clearTimeout(timer); clearInterval(interval); };
  }, [checkExtensionStatus, checkEmpoderaAuth]);

  const handleBatchComplete = (data: any) => {
    if (data.authExpired) {
      setIsGenerating(false);
      setEmpoderaAuthActive(false);
      toast.error(data.error || "A API de contratos recusou a sessão Empodera. Refaça o login no Empodera.", { duration: 10000 });
      jobsList.refetch();
      return;
    }
    if (!data.success && data.error && !data.jobId) {
      setIsGenerating(false);
      if (data.error?.toLowerCase().includes("token") || data.error?.includes("inválido") || data.error?.includes("401")) {
        toast.error("Token inválido ou expirado. Reconfigure a extensão.", { duration: 10000 });
        handleOpenSetup();
      } else {
        toast.error(data.error, { duration: 10000 });
      }
      return;
    }
    if (data.jobId) setCurrentJobId(data.jobId);
    if (!data.success && data.error) {
      setIsGenerating(false);
      if (data.error?.toLowerCase().includes("token") || data.error?.includes("inválido") || data.error?.includes("401")) {
        toast.error("Token inválido ou expirado. Reconfigure a extensão.", { duration: 10000 });
        handleOpenSetup();
      } else {
        toast.error(data.error, { duration: 10000 });
        jobsList.refetch();
      }
    }
  };

  // ========== Handlers ==========
  const handleAddManualCodes = () => {
    const codes = manualCodes
      .split(/[\n,;]+/)
      .map((c) => c.trim().toUpperCase())
      .filter(Boolean);
    if (codes.length === 0) {
      toast.error("Nenhum código válido encontrado");
      return;
    }
    const unique = sanitizeClientCodes(codes);
    if (!unique.length) { toast.error("Nenhum Código T válido encontrado"); return; }
    setSelectedCodes(unique);
    setManualCodes("");
    toast.success(`${unique.length} códigos adicionados na seleção`);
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
    const configUrl = `${window.location.origin}/contratos?ext-token=${extensionToken}`;
    window.open(configUrl, "_blank");
    toast.success("Uma nova aba foi aberta para configurar a extensão.");
  };

  const handleGenerate = () => {
    const validCodes = sanitizeClientCodes(selectedCodes);
    if (validCodes.length === 0) {
      toast.error("Nenhum cliente selecionado");
      return;
    }
    if (!extensionInstalled || !extensionConfigured) {
      toast.error("Extensão não instalada ou não configurada.");
      handleOpenSetup();
      return;
    }
    if (!empoderaAuthActive) {
      toast.error("Autenticação Empodera não detectada. Navegue no Empodera primeiro.");
      window.open("https://empodera.totvs.com", "_blank");
      return;
    }

    setIsGenerating(true);
    setCurrentJobId(null);

    window.postMessage({
      type: "BA360_START_CONTRATOS",
      clients: validCodes,
    }, "*");
  };

  const stopJob = trpc.contratos.stopContratosJob.useMutation({
    onSuccess: () => { jobsList.refetch(); },
  });

  const handleAbort = () => {
    if (currentJobId) {
      stopJob.mutate({ jobId: currentJobId });
    }
    setIsGenerating(false);
    setShowStaleWarning(false);
    window.postMessage({ type: "BA360_ABORT_CONTRATOS" }, "*");
    toast.info("Importação interrompida. Os registros já salvos estão seguros.");
  };

  const isConnected = extensionInstalled && extensionConfigured && empoderaAuthActive;
  const progressData = jobProgress.data;

  // Calculate ETA
  const estimatedRemainingMs = (() => {
    if (!progressData || !progressData.started_at || !progressData.processed_clients || progressData.processed_clients === 0) return 0;
    const elapsed = Date.now() - new Date(progressData.started_at).getTime();
    const avgPerClient = elapsed / progressData.processed_clients;
    const remaining = progressData.total_clients - progressData.processed_clients;
    return remaining * avgPerClient;
  })();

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
              placeholder={"Cole os códigos dos clientes (um por linha, ou separados por vírgula/ponto-e-vírgula)\nEx: TDCL01, TDCL02, TDCL03"}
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

      {/* Generate */}
      <Card className="p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-medium">Importar via Extensão (Empodera)</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              {selectedCodes.length} clientes selecionados
            </p>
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
                disabled={selectedCodes.length === 0}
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
              {extensionInstalled && extensionConfigured && !empoderaAuthActive && (
                <>
                  Autenticação Empodera não detectada.{" "}
                  <a href="https://empodera.totvs.com" target="_blank" rel="noopener noreferrer" className="underline font-medium">
                    Abrir Empodera
                  </a>
                  {" "}e navegue em qualquer página para capturar os headers.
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
                {progressData.processed_clients} / {progressData.total_clients}
              </span>
              <span className="text-muted-foreground flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" />
                {estimatedRemainingMs > 0
                  ? `${formatDuration(estimatedRemainingMs)} restantes`
                  : "Calculando..."}
              </span>
            </div>
            <Progress value={(progressData.processed_clients / progressData.total_clients) * 100} />
            <div className="flex gap-4 text-xs text-muted-foreground">
              <span className="text-green-600">✓ {progressData.success_count} sucesso</span>
              <span className="text-red-600">✗ {progressData.error_count} erros</span>
              <span>{progressData.total_records} registros</span>
            </div>
          </div>
        )}

        {isGenerating && !progressData && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Iniciando importação...
          </div>
        )}

        {/* Stale warning */}
        {isGenerating && showStaleWarning && (
          <div className="flex items-center justify-between p-3 rounded-md bg-amber-50 border border-amber-200">
            <div className="flex items-center gap-2 text-xs text-amber-700">
              <WifiOff className="h-4 w-4 text-amber-600" />
              <span>A importação parece travada (sem progresso há mais de 2 minutos). A extensão pode ter perdido a conexão com o Empodera.</span>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => {
                  setShowStaleWarning(false);
                  setLastProgressUpdate(Date.now());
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
                onClick={() => {
                  setIsGenerating(false);
                  setShowStaleWarning(false);
                  toast.info("Importação marcada como parada. Os registros já salvos estão seguros.");
                }}
              >
                Parar
              </Button>
            </div>
          </div>
        )}

        {/* Completed job summary */}
        {!isGenerating && progressData && (progressData.status === "completed" || progressData.status === "stopped") && (
          <div className="space-y-2">
            <div className={`flex items-center gap-2 text-sm font-medium ${progressData.status === "completed" ? "text-green-700" : "text-amber-700"}`}>
              <CheckCircle2 className="h-4 w-4" />
              {progressData.status === "completed" ? "Importação concluída" : "Importação interrompida"}
            </div>
            <div className="flex gap-4 text-xs text-muted-foreground">
              <span className="text-green-600">✓ {progressData.success_count} clientes ok</span>
              <span className="text-red-600">✗ {progressData.error_count} com erro</span>
              <span>{progressData.total_records} registros salvos</span>
            </div>
            {progressData.errors_json && Array.isArray(progressData.errors_json) && progressData.errors_json.length > 0 && (
              <div className="max-h-[150px] overflow-y-auto border rounded-md p-2 bg-red-50/50 space-y-0.5 mt-2">
                {progressData.errors_json.map((e: any, i: number) => (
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

      {/* Job History */}
      {jobsList.data && jobsList.data.length > 0 && (
        <Card className="p-4 space-y-3">
          <h3 className="text-sm font-medium flex items-center gap-2">
            <History className="h-4 w-4" />
            Histórico de Importações
          </h3>
          <div className="space-y-2">
            {jobsList.data.slice(0, 10).map((job: any) => (
              <div
                key={job.job_id}
                className="flex items-center justify-between p-3 border rounded-md hover:bg-muted/30 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <Badge
                    variant="outline"
                    className={
                      job.status === "completed"
                        ? "text-green-600 border-green-200 bg-green-50"
                        : job.status === "stopped"
                        ? "text-red-600 border-red-200 bg-red-50"
                        : "text-amber-600 border-amber-200 bg-amber-50"
                    }
                  >
                    {job.status === "completed" ? "Concluído" : job.status === "stopped" ? "Parado" : "Em andamento"}
                  </Badge>
                  <div className="text-xs text-muted-foreground">
                    <span className="font-medium">{job.total_records} registros</span>
                    {" • "}
                    {job.success_count} clientes ok
                    {job.error_count > 0 && `, ${job.error_count} erros`}
                    {" • "}
                    {new Date(job.started_at).toLocaleString("pt-BR")}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {job.status === "running" && !isGenerating && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => {
                        setCurrentJobId(job.job_id);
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
                    onClick={() => deleteJob.mutate({ jobId: job.job_id })}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Setup Dialog */}
      <Dialog open={showSetupDialog} onOpenChange={setShowSetupDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5" />
              Configurar Extensão para Contratos
            </DialogTitle>
            <DialogDescription>
              A extensão Chrome captura a autenticação do Empodera e extrai os contratos diretamente da API.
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
                {empoderaAuthActive ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <XCircle className="h-4 w-4 text-red-500" />}
                <span className="text-sm">Autenticação Empodera capturada</span>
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
                    download="adm-lexos-extension-v5.9.13.zip"
                    className="text-xs text-primary underline hover:no-underline"
                    onClick={() => toast.info("Download iniciado. Descompacte e instale em chrome://extensions com Modo Desenvolvedor.")}
                  >
                    Baixar extensão v5.9.13 (.zip)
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
                  <span className="text-sm font-medium">Login no Empodera</span>
                </div>
                <div className="ml-8">
                  <a href="https://empodera.totvs.com" target="_blank" rel="noopener noreferrer" className="text-xs text-primary underline hover:no-underline">
                    Abrir Empodera TOTVS →
                  </a>
                  <p className="text-xs text-muted-foreground mt-1">
                    Faça login e navegue em qualquer página. A extensão capturará os headers de autenticação automaticamente.
                  </p>
                </div>
              </div>
            </div>

            <p className="text-xs text-muted-foreground">
              Após os 3 passos, volte aqui e clique em "Importar". A extensão fará as requisições diretamente usando sua sessão do Empodera.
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

// ========== Importação Clientes Tab ==========
function ImportacaoClientesTab() {
  // Generation state - persisted in localStorage for resilience
  const [isGenerating, setIsGenerating] = useState(() => {
    return localStorage.getItem("ba360_clientes_import_active") === "true";
  });
  const [currentJobId, setCurrentJobId] = useState<string | null>(() => {
    return localStorage.getItem("ba360_clientes_import_jobId");
  });

  // Extension state
  const [extensionInstalled, setExtensionInstalled] = useState(false);
  const [extensionConfigured, setExtensionConfigured] = useState(false);
  const [empoderaAuthActive, setEmpoderaAuthActive] = useState(false);
  const [extensionToken, setExtensionToken] = useState<string | null>(null);
  const [showSetupDialog, setShowSetupDialog] = useState(false);
  const [checkingConnection, setCheckingConnection] = useState(false);
  const [empoderaAuthError, setEmpoderaAuthError] = useState<string | null>(null);
  const [extensionVersion, setExtensionVersion] = useState<string | null>(null);
  const [empoderaAuthSource, setEmpoderaAuthSource] = useState<string | null>(null);

  // Persist import state to localStorage
  useEffect(() => {
    if (isGenerating && currentJobId) {
      localStorage.setItem("ba360_clientes_import_active", "true");
      localStorage.setItem("ba360_clientes_import_jobId", currentJobId);
    } else if (!isGenerating) {
      localStorage.removeItem("ba360_clientes_import_active");
      localStorage.removeItem("ba360_clientes_import_jobId");
    }
  }, [isGenerating, currentJobId]);

  // Auto-reattach: check if there's an active job on mount
  const activeJob = trpc.contratos.getActiveClientesJob.useQuery(undefined, {
    enabled: !currentJobId,
    refetchOnWindowFocus: false,
  });

  // Reattach to active job found on server
  useEffect(() => {
    if (activeJob.data && !currentJobId) {
      setCurrentJobId(activeJob.data.job_id);
      setIsGenerating(true);
    }
  }, [activeJob.data]);

  // Job progress polling
  const jobProgress = trpc.contratos.clientesJobProgress.useQuery(
    { jobId: currentJobId || "" },
    { enabled: !!currentJobId, refetchInterval: isGenerating ? 2000 : false, refetchIntervalInBackground: true }
  );
  const jobsList = trpc.contratos.listClientesJobs.useQuery();
  const deleteJob = trpc.contratos.deleteClientesJob.useMutation({
    onSuccess: () => { jobsList.refetch(); toast.success("Job removido"); },
  });

  // When job progress shows completed/stopped, stop generating
  useEffect(() => {
    if (jobProgress.data?.status === "completed" && isGenerating) {
      setIsGenerating(false);
      toast.success(
        `Concluído! ${jobProgress.data.success_count} clientes importados, ${jobProgress.data.error_count} com erro, ${jobProgress.data.total_records} registros totais`
      );
      jobsList.refetch();
    }
    if (jobProgress.data?.status === "stopped" && isGenerating) {
      setIsGenerating(false);
      toast.info("Importação interrompida.");
      jobsList.refetch();
    }
  }, [jobProgress.data?.status]);

  // Detect stale jobs
  const [lastProgressUpdate, setLastProgressUpdate] = useState(Date.now());
  const [showStaleWarning, setShowStaleWarning] = useState(false);
  const prevProcessed = useRef(0);

  useEffect(() => {
    if (jobProgress.data && isGenerating) {
      if (jobProgress.data.processed_clients !== prevProcessed.current) {
        prevProcessed.current = jobProgress.data.processed_clients;
        setLastProgressUpdate(Date.now());
        setShowStaleWarning(false);
      }
    }
  }, [jobProgress.data?.processed_clients, isGenerating]);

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

  const checkEmpoderaAuth = useCallback(() => {
    window.postMessage({ type: "BA360_CHECK_EMPODERA_AUTH" }, "*");
  }, []);

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.source !== window) return;
      switch (event.data?.type) {
        case "BA360_EXTENSION_STATUS":
          setExtensionInstalled(event.data.installed === true);
          setExtensionConfigured(event.data.configured === true);
          setExtensionVersion(event.data.version || null);
          break;
        case "BA360_EMPODERA_AUTH_STATUS":
          setEmpoderaAuthActive(event.data.hasAuth === true);
          setEmpoderaAuthError(event.data.error || null);
          if (event.data.version) setExtensionVersion(event.data.version);
          setEmpoderaAuthSource(event.data.authSource || null);
          setCheckingConnection(false);
          break;
        case "BA360_TOKEN_SAVED":
          if (event.data.success) {
            setExtensionConfigured(true);
            toast.success("Token configurado na extensão!");
          }
          break;
        case "BA360_JOB_STARTED":
          if (event.data.jobId) setCurrentJobId(event.data.jobId);
          break;
        case "BA360_CLIENTES_RESULT":
          handleBatchComplete(event.data);
          break;
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { checkExtensionStatus(); checkEmpoderaAuth(); }, 500);
    const interval = setInterval(() => { checkExtensionStatus(); checkEmpoderaAuth(); }, 10000);
    return () => { clearTimeout(timer); clearInterval(interval); };
  }, [checkExtensionStatus, checkEmpoderaAuth]);

  const handleCheckConnection = () => {
    setCheckingConnection(true);
    checkExtensionStatus();
    checkEmpoderaAuth();
  };
  useEffect(() => {
    if (!checkingConnection) return;
    const timeout = setTimeout(() => {
      setCheckingConnection(false);
      toast.error("Extensão não respondeu. Recarregue esta página após atualizar a extensão.");
    }, 8000);
    return () => clearTimeout(timeout);
  }, [checkingConnection]);
  useEffect(() => {
    window.addEventListener("focus", checkEmpoderaAuth);
    return () => window.removeEventListener("focus", checkEmpoderaAuth);
  }, [checkEmpoderaAuth]);
  const handleBatchComplete = (data: any) => {
    if (!data.success && data.error && !data.jobId) {
      setIsGenerating(false);
      if (data.error?.toLowerCase().includes("token") || data.error?.includes("inválido") || data.error?.includes("401")) {
        toast.error("Token inválido ou expirado. Reconfigure a extensão.", { duration: 10000 });
        handleOpenSetup();
      } else {
        toast.error(data.error, { duration: 10000 });
      }
      return;
    }
    if (data.jobId) setCurrentJobId(data.jobId);
    if (!data.success && data.error) {
      setIsGenerating(false);
      if (data.error?.toLowerCase().includes("token") || data.error?.includes("inválido") || data.error?.includes("401")) {
        toast.error("Token inválido ou expirado. Reconfigure a extensão.", { duration: 10000 });
        handleOpenSetup();
      } else {
        toast.error(data.error, { duration: 10000 });
        jobsList.refetch();
      }
    }
  };

  // ========== Handlers ==========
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
    const configUrl = `${window.location.origin}/contratos?ext-token=${extensionToken}`;
    window.open(configUrl, "_blank");
    toast.success("Uma nova aba foi aberta para configurar a extensão.");
  };

  const handleGenerate = () => {
    if (!extensionInstalled || !extensionConfigured) {
      toast.error("Extensão não instalada ou não configurada.");
      handleOpenSetup();
      return;
    }
    if (!empoderaAuthActive) {
      handleCheckConnection();
      toast.error("Verifique a conexão. Se persistir, recarregue a aba Empodera (F5) e abra Clientes.");
      setShowSetupDialog(true);
      return;
    }

    setIsGenerating(true);
    setCurrentJobId(null);

    window.postMessage({
      type: "BA360_START_CLIENTES",
    }, "*");
  };

  const stopJob = trpc.contratos.stopClientesJob.useMutation({
    onSuccess: () => { jobsList.refetch(); },
  });

  const handleAbort = () => {
    if (currentJobId) {
      stopJob.mutate({ jobId: currentJobId });
    }
    setIsGenerating(false);
    setShowStaleWarning(false);
    window.postMessage({ type: "BA360_ABORT_CLIENTES" }, "*");
    toast.info("Importação interrompida. Os registros já salvos estão seguros.");
  };

  const isConnected = extensionInstalled && extensionConfigured && empoderaAuthActive;
  const progressData = jobProgress.data;

  // Calculate ETA - for clientes, total_clients = estimated pages, processed_clients = pages processed
  const estimatedRemainingMs = (() => {
    if (!progressData || !progressData.started_at || !progressData.processed_clients || progressData.processed_clients === 0) return 0;
    const elapsed = Date.now() - new Date(progressData.started_at).getTime();
    const avgPerPage = elapsed / progressData.processed_clients;
    const remaining = progressData.total_clients - progressData.processed_clients;
    return remaining * avgPerPage;
  })();

  const progressPercent = progressData && progressData.total_clients > 0
    ? Math.min(100, Math.round((progressData.processed_clients / progressData.total_clients) * 100))
    : 0;

  return (
    <div className="space-y-4">
      {/* Connection Status */}
      <Card className="p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            {isConnected ? (
              <Badge variant="outline" className="gap-1.5 text-green-600 border-green-200 bg-green-50">
                <Wifi className="h-3 w-3" />
                Extensão conectada
              </Badge>
            ) : (
              <Badge variant="outline" className="gap-1.5 text-amber-600 border-amber-200 bg-amber-50">
                <WifiOff className="h-3 w-3" />
                Extensão desconectada
              </Badge>
            )}
            {isConnected && (
              <span className="text-xs text-muted-foreground">
                Pronto para importar clientes do Empodera
              </span>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={handleOpenSetup}>
              <Plug className="h-3.5 w-3.5 mr-1.5" />
              Configurar
            </Button>
          </div>
        </div>
      </Card>

      {/* Action Card */}
      <Card className="p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-medium flex items-center gap-2">
              <Users className="h-4 w-4" />
              Importar Clientes do Empodera
            </h3>
            <p className="text-xs text-muted-foreground mt-1">
              Importa todos os clientes cadastrados no Empodera TOTVS via paginação automática.
              Os dados importados são: código, nome, nome fantasia, CNPJ, status ativo e MRR Real.
            </p>
          </div>
          {!isGenerating ? (
            <Button onClick={handleGenerate} disabled={!isConnected}>
              <Play className="h-4 w-4 mr-2" />
              Importar Clientes
            </Button>
          ) : (
            <Button variant="destructive" onClick={handleAbort}>
              <XCircle className="h-4 w-4 mr-2" />
              Parar
            </Button>
          )}
        </div>
      </Card>

      {/* Progress Card */}
      {isGenerating && progressData && (
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              Importação em andamento...
            </h3>
            {estimatedRemainingMs > 0 && (
              <span className="text-xs text-muted-foreground flex items-center gap-1">
                <Clock className="h-3 w-3" />
                ETA: {formatDuration(estimatedRemainingMs)}
              </span>
            )}
          </div>

          <Progress value={progressPercent} className="h-2" />

          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              Páginas processadas: {progressData.processed_clients}/{progressData.total_clients}
            </span>
            <span>
              {progressData.total_records} clientes importados
            </span>
          </div>

          <div className="flex gap-4 text-xs">
            <span className="text-green-600">
              <CheckCircle2 className="h-3 w-3 inline mr-1" />
              {progressData.success_count} ok
            </span>
            {progressData.error_count > 0 && (
              <span className="text-red-500">
                <XCircle className="h-3 w-3 inline mr-1" />
                {progressData.error_count} erros
              </span>
            )}
          </div>

          {showStaleWarning && (
            <div className="p-2 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-700">
              ⚠️ Sem progresso há mais de 2 minutos. Verifique se a aba do Empodera está aberta e a extensão ativa.
            </div>
          )}
        </Card>
      )}

      {/* Completed job result */}
      {!isGenerating && progressData && progressData.status === "completed" && (
        <Card className="p-4 space-y-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-green-600" />
            <span className="text-sm font-medium">Importação concluída</span>
          </div>
          <div className="flex gap-4 text-xs text-muted-foreground">
            <span>{progressData.total_records} clientes importados</span>
            <span>{progressData.success_count} páginas ok</span>
            {progressData.error_count > 0 && <span className="text-red-500">{progressData.error_count} erros</span>}
          </div>
        </Card>
      )}

      {/* Job History */}
      {jobsList.data && jobsList.data.length > 0 && (
        <Card className="p-4 space-y-3">
          <h3 className="text-sm font-medium flex items-center gap-2">
            <History className="h-4 w-4" />
            Histórico de Importações
          </h3>
          <div className="space-y-2">
            {jobsList.data.map((job: any) => (
              <div key={job.job_id} className="flex items-center justify-between p-3 rounded-md border text-sm">
                <div className="flex items-center gap-3">
                  <Badge variant={job.status === "completed" ? "default" : job.status === "running" ? "secondary" : "outline"} className="text-xs">
                    {job.status === "completed" ? "Concluído" : job.status === "running" ? "Em andamento" : "Parado"}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    {formatDateTimeBR(job.started_at)}
                  </span>
                  <span className="text-xs">
                    {job.total_records} clientes • {job.processed_clients}/{job.total_clients} páginas
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  {job.status === "running" && job.job_id !== currentJobId && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => { setCurrentJobId(job.job_id); setIsGenerating(true); }}
                    >
                      Monitorar
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs text-red-600 hover:text-red-700"
                    onClick={() => deleteJob.mutate({ jobId: job.job_id })}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Setup Dialog */}
      <Dialog open={showSetupDialog} onOpenChange={setShowSetupDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5" />
              Configurar Extensão para Clientes
            </DialogTitle>
            <DialogDescription>
              A extensão usa a sessão do Empodera aberto no mesmo perfil do Chrome e consulta a API de clientes.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <div className="flex items-center gap-3 p-3 rounded-md border">
                {extensionInstalled ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <XCircle className="h-4 w-4 text-red-500" />}
                <span className="text-sm">Extensão instalada{extensionVersion ? ` (v${extensionVersion})` : ""}</span>
              </div>
              <div className="flex items-center gap-3 p-3 rounded-md border">
                {extensionConfigured ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <XCircle className="h-4 w-4 text-red-500" />}
                <span className="text-sm">Token configurado</span>
              </div>
              <div className="flex items-center gap-3 p-3 rounded-md border">
                {empoderaAuthActive ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <XCircle className="h-4 w-4 text-red-500" />}
                <span className="text-sm">Autenticação Empodera detectada
                  {empoderaAuthActive && empoderaAuthSource === "localStorage" ? " — sessão local" : ""}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <Button variant="outline" size="sm" onClick={handleCheckConnection} disabled={checkingConnection}>
                {checkingConnection ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Plug className="h-4 w-4 mr-2" />}
                {checkingConnection ? "Verificando..." : "Verificar conexão"}
              </Button>
              {!empoderaAuthActive && <p className="text-xs text-amber-700">
                {empoderaAuthError || "Mantenha o Empodera aberto no mesmo perfil do Chrome. Após atualizar a extensão, recarregue as duas abas."}
              </p>}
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
                    download="adm-lexos-extension-v5.9.13.zip"
                    className="text-xs text-primary underline hover:no-underline"
                    onClick={() => toast.info("Download iniciado. Descompacte e instale em chrome://extensions com Modo Desenvolvedor.")}
                  >
                    Baixar extensão v5.9.13 (.zip)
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
                  <span className="text-sm font-medium">Login no Empodera</span>
                </div>
                <div className="ml-8">
                  <a href="https://empodera.totvs.com" target="_blank" rel="noopener noreferrer" className="text-xs text-primary underline hover:no-underline">
                    Abrir Empodera TOTVS →
                  </a>
                  <p className="text-xs text-muted-foreground mt-1">
                    Faça login e mantenha o Empodera aberto. Após atualizar a extensão, recarregue as duas abas e clique em Verificar conexão. Não é necessário navegar para capturar headers.
                  </p>
                </div>
              </div>
            </div>

            <p className="text-xs text-muted-foreground">
              Após os 3 passos, volte aqui e clique em "Importar Clientes". A extensão lê automaticamente todas as páginas de clientes do Empodera.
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


// ========== Importação Contatos Empodera Tab ==========
function ImportacaoContatosEmpoderaTab() {
  // Generation state - persisted in localStorage for resilience
  const [isGenerating, setIsGenerating] = useState(() => {
    return localStorage.getItem("ba360_contatos_import_active") === "true";
  });
  const [currentJobId, setCurrentJobId] = useState<string | null>(() => {
    return localStorage.getItem("ba360_contatos_import_jobId");
  });

  // Extension state
  const [extensionInstalled, setExtensionInstalled] = useState(false);
  const [extensionConfigured, setExtensionConfigured] = useState(false);
  const [empoderaAuthActive, setEmpoderaAuthActive] = useState(false);
  const [extensionToken, setExtensionToken] = useState<string | null>(null);
  const [showSetupDialog, setShowSetupDialog] = useState(false);

  // Persist import state to localStorage
  useEffect(() => {
    if (isGenerating && currentJobId) {
      localStorage.setItem("ba360_contatos_import_active", "true");
      localStorage.setItem("ba360_contatos_import_jobId", currentJobId);
    } else if (!isGenerating) {
      localStorage.removeItem("ba360_contatos_import_active");
      localStorage.removeItem("ba360_contatos_import_jobId");
    }
  }, [isGenerating, currentJobId]);

  // Auto-reattach: check if there's an active job on mount
  const activeJob = trpc.contratos.getActiveClientesJob.useQuery(undefined, {
    enabled: !currentJobId,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (activeJob.data && !currentJobId) {
      // Only reattach if it's a contatos job
      if (activeJob.data.job_id?.startsWith('contjob_')) {
        setCurrentJobId(activeJob.data.job_id);
        setIsGenerating(true);
      }
    }
  }, [activeJob.data]);

  // Job progress polling
  const jobProgress = trpc.contratos.clientesJobProgress.useQuery(
    { jobId: currentJobId || "" },
    { enabled: !!currentJobId, refetchInterval: isGenerating ? 2000 : false, refetchIntervalInBackground: true }
  );
  const jobsList = trpc.contratos.listClientesJobs.useQuery();
  const deleteJob = trpc.contratos.deleteClientesJob.useMutation({
    onSuccess: () => { jobsList.refetch(); toast.success("Job removido"); },
  });

  // When job progress shows completed/stopped, stop generating
  useEffect(() => {
    if (jobProgress.data?.status === "completed" && isGenerating) {
      setIsGenerating(false);
      toast.success(
        `Concluído! ${jobProgress.data.total_records} clientes processados`
      );
      jobsList.refetch();
    }
    if (jobProgress.data?.status === "stopped" && isGenerating) {
      setIsGenerating(false);
      toast.info("Importação interrompida.");
      jobsList.refetch();
    }
  }, [jobProgress.data?.status]);

  // Detect stale jobs
  const [lastProgressUpdate, setLastProgressUpdate] = useState(Date.now());
  const [showStaleWarning, setShowStaleWarning] = useState(false);
  const prevProcessed = useRef(0);

  useEffect(() => {
    if (jobProgress.data && isGenerating) {
      if (jobProgress.data.processed_clients !== prevProcessed.current) {
        prevProcessed.current = jobProgress.data.processed_clients;
        setLastProgressUpdate(Date.now());
        setShowStaleWarning(false);
      }
    }
  }, [jobProgress.data?.processed_clients, isGenerating]);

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

  const checkEmpoderaAuth = useCallback(() => {
    window.postMessage({ type: "BA360_CHECK_EMPODERA_AUTH" }, "*");
  }, []);

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.source !== window) return;
      switch (event.data?.type) {
        case "BA360_EXTENSION_STATUS":
          setExtensionInstalled(event.data.installed === true);
          setExtensionConfigured(event.data.configured === true);
          break;
        case "BA360_EMPODERA_AUTH_STATUS":
          setEmpoderaAuthActive(event.data.hasAuth === true);
          break;
        case "BA360_TOKEN_SAVED":
          if (event.data.success) {
            setExtensionConfigured(true);
            toast.success("Token configurado na extensão!");
          }
          break;
        case "BA360_JOB_STARTED":
          if (event.data.jobId) setCurrentJobId(event.data.jobId);
          break;
        case "BA360_CONTATOS_RESULT":
          handleBatchComplete(event.data);
          break;
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { checkExtensionStatus(); checkEmpoderaAuth(); }, 500);
    const interval = setInterval(() => { checkExtensionStatus(); checkEmpoderaAuth(); }, 10000);
    return () => { clearTimeout(timer); clearInterval(interval); };
  }, [checkExtensionStatus, checkEmpoderaAuth]);

  const handleBatchComplete = (data: any) => {
    if (!data.success && data.error && !data.jobId) {
      setIsGenerating(false);
      if (data.error?.toLowerCase().includes("token") || data.error?.includes("inválido") || data.error?.includes("401")) {
        toast.error("Token inválido ou expirado. Reconfigure a extensão.", { duration: 10000 });
        handleOpenSetup();
      } else {
        toast.error(data.error, { duration: 10000 });
      }
      return;
    }
    if (data.jobId) setCurrentJobId(data.jobId);
    if (data.success) {
      // Job completed successfully - trigger refetch to detect completed status
      jobProgress.refetch();
      jobsList.refetch();
      return;
    }
    if (!data.success && data.error) {
      setIsGenerating(false);
      if (data.error?.toLowerCase().includes("token") || data.error?.includes("inválido") || data.error?.includes("401")) {
        toast.error("Token inválido ou expirado. Reconfigure a extensão.", { duration: 10000 });
        handleOpenSetup();
      } else {
        toast.error(data.error, { duration: 10000 });
        jobsList.refetch();
      }
    }
  };

  // ========== Handlers ==========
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
    const configUrl = `${window.location.origin}/contratos?ext-token=${extensionToken}`;
    window.open(configUrl, "_blank");
    toast.success("Uma nova aba foi aberta para configurar a extensão.");
  };

  const handleGenerate = () => {
    if (!extensionInstalled || !extensionConfigured) {
      toast.error("Extensão não instalada ou não configurada.");
      handleOpenSetup();
      return;
    }
    if (!empoderaAuthActive) {
      toast.error("Autenticação Empodera não detectada. Navegue no Empodera primeiro.");
      window.open("https://empodera.totvs.com", "_blank");
      return;
    }

    setIsGenerating(true);
    setCurrentJobId(null);

    window.postMessage({
      type: "BA360_START_CONTATOS",
    }, "*");
  };

  const stopJob = trpc.contratos.stopClientesJob.useMutation({
    onSuccess: () => { jobsList.refetch(); },
  });

  const handleAbort = () => {
    if (currentJobId) {
      stopJob.mutate({ jobId: currentJobId });
    }
    setIsGenerating(false);
    setShowStaleWarning(false);
    window.postMessage({ type: "BA360_ABORT_CONTATOS" }, "*");
    toast.info("Importação interrompida. Os registros já salvos estão seguros.");
  };

  const isConnected = extensionInstalled && extensionConfigured && empoderaAuthActive;
  const progressData = jobProgress.data;

  const estimatedRemainingMs = (() => {
    if (!progressData || !progressData.started_at || !progressData.processed_clients || progressData.processed_clients === 0) return 0;
    const elapsed = Date.now() - new Date(progressData.started_at).getTime();
    const avgPerClient = elapsed / progressData.processed_clients;
    const remaining = progressData.total_clients - progressData.processed_clients;
    return remaining * avgPerClient;
  })();

  const progressPercent = progressData && progressData.total_clients > 0
    ? Math.min(100, Math.round((progressData.processed_clients / progressData.total_clients) * 100))
    : 0;

  // Filter only contatos jobs (start with contjob_)
  const contatosJobs = jobsList.data?.filter((j: any) => j.job_id?.startsWith('contjob_')) || [];

  return (
    <div className="space-y-4">
      {/* Connection Status */}
      <Card className="p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            {isConnected ? (
              <Badge variant="outline" className="gap-1.5 text-green-600 border-green-200 bg-green-50">
                <Wifi className="h-3 w-3" />
                Extensão conectada
              </Badge>
            ) : (
              <Badge variant="outline" className="gap-1.5 text-amber-600 border-amber-200 bg-amber-50">
                <WifiOff className="h-3 w-3" />
                Extensão desconectada
              </Badge>
            )}
            {isConnected && (
              <span className="text-xs text-muted-foreground">
                Pronto para importar contatos do Empodera
              </span>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={handleOpenSetup}>
              <Plug className="h-3.5 w-3.5 mr-1.5" />
              Configurar
            </Button>
          </div>
        </div>
      </Card>

      {/* Action Card */}
      <Card className="p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-medium flex items-center gap-2">
              <Users className="h-4 w-4" />
              Importar Contatos do Empodera
            </h3>
            <p className="text-xs text-muted-foreground mt-1">
              Importa contatos de cada cliente do Empodera. Contatos INTERNOS são vinculados à unidade de venda.
              Contatos EXTERNOS/PROTHEUS/ZENDESK alimentam a tabela de contatos do cliente.
              Também importa a Unidade de Venda de cada cliente.
            </p>
          </div>
          {!isGenerating ? (
            <Button onClick={handleGenerate} disabled={!isConnected}>
              <Play className="h-4 w-4 mr-2" />
              Importar Contatos
            </Button>
          ) : (
            <Button variant="destructive" onClick={handleAbort}>
              <XCircle className="h-4 w-4 mr-2" />
              Parar
            </Button>
          )}
        </div>
      </Card>

      {/* Progress Card */}
      {isGenerating && progressData && (
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              Importação em andamento...
            </h3>
            {estimatedRemainingMs > 0 && (
              <span className="text-xs text-muted-foreground flex items-center gap-1">
                <Clock className="h-3 w-3" />
                ETA: {formatDuration(estimatedRemainingMs)}
              </span>
            )}
          </div>

          <Progress value={progressPercent} className="h-2" />

          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              Clientes processados: {progressData.processed_clients}/{progressData.total_clients}
            </span>
            <span>
              {progressData.total_records} contatos importados
            </span>
          </div>

          <div className="flex gap-4 text-xs">
            <span className="text-green-600">
              <CheckCircle2 className="h-3 w-3 inline mr-1" />
              {progressData.success_count} ok
            </span>
            {progressData.error_count > 0 && (
              <span className="text-red-500">
                <XCircle className="h-3 w-3 inline mr-1" />
                {progressData.error_count} erros
              </span>
            )}
          </div>

          {showStaleWarning && (
            <div className="p-2 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-700">
              ⚠️ Sem progresso há mais de 2 minutos. Verifique se a aba do Empodera está aberta e a extensão ativa.
            </div>
          )}
        </Card>
      )}

      {/* Completed job result */}
      {!isGenerating && progressData && progressData.status === "completed" && currentJobId?.startsWith('contjob_') && (
        <Card className="p-4 space-y-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-green-600" />
            <span className="text-sm font-medium">Importação concluída</span>
          </div>
          <div className="flex gap-4 text-xs text-muted-foreground">
            <span>{progressData.total_records} contatos importados</span>
            <span>{progressData.processed_clients}/{progressData.total_clients} clientes processados</span>
            {progressData.error_count > 0 && <span className="text-red-500">{progressData.error_count} erros</span>}
          </div>
        </Card>
      )}

      {/* Job History */}
      {contatosJobs.length > 0 && (
        <Card className="p-4 space-y-3">
          <h3 className="text-sm font-medium flex items-center gap-2">
            <History className="h-4 w-4" />
            Histórico de Importações de Contatos
          </h3>
          <div className="space-y-2">
            {contatosJobs.map((job: any) => (
              <div key={job.job_id} className="flex items-center justify-between p-3 rounded-md border text-sm">
                <div className="flex items-center gap-3">
                  <Badge variant={job.status === "completed" ? "default" : job.status === "running" ? "secondary" : "outline"} className="text-xs">
                    {job.status === "completed" ? "Concluído" : job.status === "running" ? "Em andamento" : "Parado"}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    {formatDateTimeBR(job.started_at)}
                  </span>
                  <span className="text-xs">
                    {job.total_records} contatos • {job.processed_clients}/{job.total_clients} clientes
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  {job.status === "running" && job.job_id !== currentJobId && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => { setCurrentJobId(job.job_id); setIsGenerating(true); }}
                    >
                      Monitorar
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs text-red-600 hover:text-red-700"
                    onClick={() => deleteJob.mutate({ jobId: job.job_id })}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Setup Dialog */}
      <Dialog open={showSetupDialog} onOpenChange={setShowSetupDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5" />
              Configurar Extensão para Contatos
            </DialogTitle>
            <DialogDescription>
              A extensão Chrome captura a autenticação do Empodera e extrai contatos + unidade de venda de cada cliente.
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
                {empoderaAuthActive ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <XCircle className="h-4 w-4 text-red-500" />}
                <span className="text-sm">Autenticação Empodera capturada</span>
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
                    download="adm-lexos-extension-v5.9.13.zip"
                    className="text-xs text-primary underline hover:no-underline"
                    onClick={() => toast.info("Download iniciado. Descompacte e instale em chrome://extensions com Modo Desenvolvedor.")}
                  >
                    Baixar extensão v5.9.13 (.zip)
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
                  <span className="text-sm font-medium">Login no Empodera</span>
                </div>
                <div className="ml-8">
                  <a href="https://empodera.totvs.com" target="_blank" rel="noopener noreferrer" className="text-xs text-primary underline hover:no-underline">
                    Abrir Empodera TOTVS →
                  </a>
                  <p className="text-xs text-muted-foreground mt-1">
                    Faça login e navegue em qualquer página. A extensão capturará os headers de autenticação automaticamente.
                  </p>
                </div>
              </div>
            </div>

            <p className="text-xs text-muted-foreground">
              Após os 3 passos, volte aqui e clique em "Importar Contatos". A extensão lê cada cliente e extrai contatos + unidade de venda.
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

// ========== Importação Categorias Tab ==========

const CATEGORIAS_SQL_HELP = `DECLARE @DataCorte DATETIME = DATEADD(day, -30, GETDATE());

WITH VendasPorCategoria AS (
    SELECT
        pr.TenantId,
        c.CategoriaRaiz,
        COUNT(*) AS Vendas
    FROM Pedido p WITH (NOLOCK)
    INNER JOIN PedidoItem pi WITH (NOLOCK)
        ON pi.PedidoId = p.PedidoId
    INNER JOIN Produto pr WITH (NOLOCK)
        ON pr.ProdutoId = pi.ProdutoId
    CROSS APPLY (
        SELECT CASE
            WHEN CHARINDEX(' > ', pr.CategoriaMercadoLivre) > 0
                THEN LEFT(pr.CategoriaMercadoLivre,
                          CHARINDEX(' > ', pr.CategoriaMercadoLivre) - 1)
            ELSE pr.CategoriaMercadoLivre
        END AS CategoriaRaiz
    ) c
    WHERE p.Data >= @DataCorte
    GROUP BY pr.TenantId, c.CategoriaRaiz
),
ComTotal AS (
    SELECT *,
        SUM(Vendas) OVER (PARTITION BY TenantId) AS TotalTenant
    FROM VendasPorCategoria
),
Ranqueado AS (
    SELECT *,
        ROW_NUMBER() OVER (PARTITION BY TenantId ORDER BY Vendas DESC) AS Posicao
    FROM ComTotal
    WHERE CategoriaRaiz IS NOT NULL
)
SELECT
    TenantId,
    CategoriaRaiz,
    Vendas,
    CAST(100.0 * Vendas / TotalTenant AS DECIMAL(5,2)) AS PercentualVendas
FROM Ranqueado
WHERE Posicao <= 3
ORDER BY TenantId, Vendas DESC;`;

const CATEGORIAS_TARGET_FIELDS = [
  { key: "tenantId", label: "TenantId", required: true },
  { key: "categoriaRaiz", label: "CategoriaRaiz", required: true },
  { key: "vendas", label: "Vendas", required: true },
  { key: "percentualVendas", label: "PercentualVendas", required: true },
];

const CATEGORIAS_COLUMN_MAP: Record<string, string> = {
  "tenantid": "tenantId",
  "tenant_id": "tenantId",
  "tenant id": "tenantId",
  "categoriaraiz": "categoriaRaiz",
  "categoria_raiz": "categoriaRaiz",
  "categoria raiz": "categoriaRaiz",
  "categoria": "categoriaRaiz",
  "vendas": "vendas",
  "qtd_vendas": "vendas",
  "quantidade": "vendas",
  "percentualvendas": "percentualVendas",
  "percentual_vendas": "percentualVendas",
  "percentual vendas": "percentualVendas",
  "percentual": "percentualVendas",
  "%": "percentualVendas",
};

interface CategoriasParsedRow {
  tenantId: number;
  categoriaRaiz: string;
  vendas: number;
  percentualVendas: number;
}

function ImportacaoCategoriasTab() {
  const [pastedText, setPastedText] = useState("");
  const [preview, setPreview] = useState<{ headers: string[]; rows: string[][] } | null>(null);
  const [columnOverrides, setColumnOverrides] = useState<Record<number, string>>({});
  const [parsedData, setParsedData] = useState<CategoriasParsedRow[] | null>(null);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ current: number; total: number } | null>(null);
  const [importResult, setImportResult] = useState<{ inserted: number; updated: number; errors: any[] } | null>(null);

  const importMutation = trpc.importacao.categoriasOrganizacao.useMutation();

  function parseTabSeparated(text: string): { headers: string[]; rows: string[][] } {
    const lines = text.trim().split("\n").filter((l) => l.trim());
    if (lines.length === 0) return { headers: [], rows: [] };
    const headers = lines[0].split("\t").map((h) => h.trim());
    const rows = lines.slice(1).map((line) => line.split("\t").map((c) => c.trim()));
    return { headers, rows };
  }

  // Compute mapping status for each header
  const headerMappings = useMemo(() => {
    if (!preview) return [];
    return preview.headers.map((header, idx) => {
      const override = columnOverrides[idx];
      const autoMatch = CATEGORIAS_COLUMN_MAP[header.toLowerCase()];
      const mappedTo = override || autoMatch || null;
      const targetLabel = mappedTo ? CATEGORIAS_TARGET_FIELDS.find(f => f.key === mappedTo)?.label || mappedTo : null;
      return { header, idx, mappedTo, targetLabel, isAutoMapped: !!autoMatch && !override, isManualMapped: !!override, isUnmapped: !mappedTo };
    });
  }, [preview, columnOverrides]);

  const usedFields = useMemo(() => {
    const used = new Set<string>();
    headerMappings.forEach(m => { if (m.mappedTo) used.add(m.mappedTo); });
    return used;
  }, [headerMappings]);

  const mappedCount = headerMappings.filter(m => !m.isUnmapped).length;
  const unmappedCount = headerMappings.filter(m => m.isUnmapped).length;
  const missingRequired = CATEGORIAS_TARGET_FIELDS.filter(f => f.required && !usedFields.has(f.key));

  function handlePreview() {
    const { headers, rows } = parseTabSeparated(pastedText);
    if (headers.length === 0) {
      toast.error("Nenhum dado encontrado. Verifique se copiou corretamente do Management Studio.");
      return;
    }
    setPreview({ headers, rows });
    setColumnOverrides({});
    setParsedData(null);
    setImportResult(null);
  }

  function handleOverrideChange(headerIdx: number, targetKey: string) {
    const newOverrides = { ...columnOverrides };
    if (targetKey === "__none__") {
      delete newOverrides[headerIdx];
    } else {
      newOverrides[headerIdx] = targetKey;
    }
    setColumnOverrides(newOverrides);
    setParsedData(null);
  }

  function handleConfirmMapping() {
    if (!preview) return;
    if (missingRequired.length > 0) {
      toast.error(`Campos obrigatórios não mapeados: ${missingRequired.map(f => f.label).join(", ")}`);
      return;
    }

    const finalMap: Record<string, number> = {};
    headerMappings.forEach(m => {
      if (m.mappedTo) finalMap[m.mappedTo] = m.idx;
    });

    const rows: CategoriasParsedRow[] = [];
    for (const row of preview.rows) {
      const tenantId = parseInt(row[finalMap["tenantId"]] || "", 10);
      if (isNaN(tenantId)) continue;

      const categoriaRaiz = (row[finalMap["categoriaRaiz"]] || "").trim();
      if (!categoriaRaiz) continue;

      let rawVendas = row[finalMap["vendas"]] || "0";
      rawVendas = rawVendas.replace(/\s/g, "").replace(/\./g, "").replace(",", ".");
      const vendas = parseInt(rawVendas, 10);
      if (isNaN(vendas)) continue;

      let rawPerc = row[finalMap["percentualVendas"]] || "0";
      rawPerc = rawPerc.replace(/\s/g, "").replace(",", ".");
      const percentualVendas = parseFloat(rawPerc);
      if (isNaN(percentualVendas)) continue;

      rows.push({ tenantId, categoriaRaiz, vendas, percentualVendas });
    }

    if (rows.length === 0) {
      toast.error("Nenhuma linha válida encontrada após o mapeamento");
      return;
    }

    setParsedData(rows);
    toast.success(`${rows.length} registros de ${new Set(rows.map(r => r.tenantId)).size} tenants identificados`);
  }

  async function handleImport() {
    if (!parsedData) return;
    setImporting(true);
    setImportResult(null);
    try {
      const BATCH_SIZE = 500;
      const totalBatches = Math.ceil(parsedData.length / BATCH_SIZE);
      let totalInserted = 0;
      let totalUpdated = 0;
      const allErrors: any[] = [];

      for (let i = 0; i < totalBatches; i++) {
        setImportProgress({ current: i + 1, total: totalBatches });
        const batch = parsedData.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE);
        const result = await importMutation.mutateAsync({ rows: batch });
        totalInserted += result.inserted || 0;
        totalUpdated += result.updated || 0;
        if (result.errors) allErrors.push(...result.errors);
      }

      setImportResult({ inserted: totalInserted, updated: totalUpdated, errors: allErrors });
      if (allErrors.length === 0) {
        toast.success(`Importação concluída: ${totalInserted} inseridos, ${totalUpdated} atualizados`);
      } else {
        toast.warning(`Importação com ${allErrors.length} erros`);
      }
      setParsedData(null);
      setPreview(null);
      setPastedText("");
    } catch (err: any) {
      toast.error(`Erro: ${err.message}`);
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  }

  function handleReset() {
    setPastedText("");
    setPreview(null);
    setParsedData(null);
    setColumnOverrides({});
    setImportResult(null);
    setImportProgress(null);
  }

  return (
    <div className="space-y-6">
      {/* Header with SQL Helper */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Importar Categorias de Produtos</h2>
          <p className="text-sm text-muted-foreground">
            Cole o resultado da consulta SQL do Management Studio. Importa as top 3 categorias de produtos vendidos por organização.
          </p>
        </div>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="outline" size="sm">
              <FileText className="w-4 h-4 mr-1" /> SQL Helper
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-3xl max-h-[80vh] overflow-auto">
            <DialogHeader>
              <DialogTitle>Consulta SQL — Categorias por Organização</DialogTitle>
              <DialogDescription>
                Execute esta consulta no Management Studio (LexosBackoffice_prod) e copie o resultado com header (Ctrl+Shift+C).
              </DialogDescription>
            </DialogHeader>
            <div className="relative">
              <pre className="bg-muted p-4 rounded-md text-xs font-mono whitespace-pre-wrap overflow-auto max-h-[60vh]">{CATEGORIAS_SQL_HELP}</pre>
              <Button
                variant="outline"
                size="sm"
                className="absolute top-2 right-2"
                onClick={() => {
                  navigator.clipboard.writeText(CATEGORIAS_SQL_HELP);
                  toast.success("SQL copiado!");
                }}
              >
                <Copy className="w-3 h-3 mr-1" /> Copiar
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {/* Step 1: Paste data */}
      <Card className="p-6">
        {!preview && !importResult && (
          <div className="space-y-3">
            <textarea
              className="w-full h-40 p-3 border rounded-md font-mono text-xs bg-muted/30 resize-y"
              placeholder="Cole aqui os dados do Management Studio (tab-separated com header)..."
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
            />
            <Button onClick={handlePreview} disabled={!pastedText.trim()}>
              <Search className="h-4 w-4 mr-2" />
              Pré-visualizar
            </Button>
          </div>
        )}

        {/* Step 2: Column mapping */}
        {preview && !parsedData && !importResult && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Badge variant="secondary" className="text-xs">
                  {preview.rows.length} linhas
                </Badge>
                <Badge variant="secondary" className="text-xs">
                  {preview.headers.length} colunas
                </Badge>
                <Badge className="text-xs bg-emerald-100 text-emerald-700 border-emerald-300">
                  <CheckCircle2 className="h-3 w-3 mr-1" />
                  {mappedCount} mapeadas
                </Badge>
                {unmappedCount > 0 && (
                  <Badge className="text-xs bg-orange-100 text-orange-700 border-orange-300">
                    <XCircle className="h-3 w-3 mr-1" />
                    {unmappedCount} ignoradas
                  </Badge>
                )}
              </div>
              <Button variant="ghost" size="sm" onClick={handleReset}>
                Voltar
              </Button>
            </div>

            {/* Column Mapping Panel */}
            <div className="border rounded-lg p-4 space-y-3 bg-muted/30">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">Mapeamento de Colunas</span>
                {missingRequired.length === 0 ? (
                  <Badge className="text-[10px] bg-emerald-100 text-emerald-700">
                    <CheckCircle2 className="h-3 w-3 mr-0.5" /> Pronto para importar
                  </Badge>
                ) : (
                  <Badge className="text-[10px] bg-orange-100 text-orange-700">
                    Faltam: {missingRequired.map(f => f.label).join(", ")}
                  </Badge>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {headerMappings.map((mapping) => (
                  <div
                    key={mapping.idx}
                    className={`flex items-center gap-2 p-2 rounded-md border text-xs ${
                      mapping.isUnmapped
                        ? "border-orange-300 bg-orange-50"
                        : mapping.isManualMapped
                        ? "border-blue-300 bg-blue-50"
                        : "border-emerald-300 bg-emerald-50"
                    }`}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="font-mono truncate text-[11px]" title={mapping.header}>
                        {mapping.header}
                      </div>
                    </div>
                    <Select
                      value={mapping.mappedTo || "__none__"}
                      onValueChange={(val) => handleOverrideChange(mapping.idx, val)}
                    >
                      <SelectTrigger className="w-[140px] h-7 text-[11px]">
                        <SelectValue placeholder="Selecionar..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">
                          <span className="text-muted-foreground">— Ignorar —</span>
                        </SelectItem>
                        {CATEGORIAS_TARGET_FIELDS.map((field) => (
                          <SelectItem
                            key={field.key}
                            value={field.key}
                            disabled={usedFields.has(field.key) && mapping.mappedTo !== field.key}
                          >
                            {field.label} {field.required ? "*" : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>
            </div>

            {/* Preview table */}
            <div className="max-h-48 overflow-auto border rounded">
              <table className="w-full text-xs">
                <thead className="bg-muted sticky top-0">
                  <tr>
                    {preview.headers.map((h, i) => {
                      const m = headerMappings[i];
                      return (
                        <th key={i} className={`px-2 py-1 text-left ${m?.isUnmapped ? 'text-muted-foreground/50' : ''}`}>
                          {m?.targetLabel || h}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.slice(0, 8).map((row, idx) => (
                    <tr key={idx} className="border-t">
                      {row.map((cell, ci) => {
                        const m = headerMappings[ci];
                        return (
                          <td key={ci} className={`px-2 py-1 font-mono ${m?.isUnmapped ? 'text-muted-foreground/40' : ''}`}>
                            {cell}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <Button onClick={handleConfirmMapping} disabled={missingRequired.length > 0}>
              <CheckCircle2 className="w-4 h-4 mr-2" />
              Confirmar Mapeamento
            </Button>
          </div>
        )}

        {/* Step 3: Confirm and import */}
        {parsedData && !importResult && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Badge variant="default">{parsedData.length} registros</Badge>
                <Badge variant="secondary">{new Set(parsedData.map(r => r.tenantId)).size} tenants</Badge>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setParsedData(null)}>
                Voltar ao mapeamento
              </Button>
            </div>

            <div className="max-h-60 overflow-auto border rounded">
              <table className="w-full text-xs">
                <thead className="bg-muted sticky top-0">
                  <tr>
                    <th className="px-2 py-1 text-left">TenantId</th>
                    <th className="px-2 py-1 text-left">Categoria</th>
                    <th className="px-2 py-1 text-right">Vendas</th>
                    <th className="px-2 py-1 text-right">%</th>
                  </tr>
                </thead>
                <tbody>
                  {parsedData.slice(0, 20).map((row, idx) => (
                    <tr key={idx} className="border-t">
                      <td className="px-2 py-1 font-mono">{row.tenantId}</td>
                      <td className="px-2 py-1">{row.categoriaRaiz}</td>
                      <td className="px-2 py-1 text-right">{row.vendas}</td>
                      <td className="px-2 py-1 text-right">{row.percentualVendas.toFixed(2)}%</td>
                    </tr>
                  ))}
                  {parsedData.length > 20 && (
                    <tr className="border-t">
                      <td colSpan={4} className="px-2 py-1 text-center text-muted-foreground">
                        ... +{parsedData.length - 20} registros
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Progress bar during import */}
            {importing && importProgress && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Processando lote {importProgress.current} de {importProgress.total}...</span>
                  <span className="font-medium">{Math.round((importProgress.current / importProgress.total) * 100)}%</span>
                </div>
                <Progress value={(importProgress.current / importProgress.total) * 100} className="h-2" />
                <p className="text-xs text-muted-foreground">
                  Estimativa: ~{Math.max(1, Math.ceil((importProgress.total - importProgress.current) * 0.5))}s restantes
                </p>
              </div>
            )}

            <Button onClick={handleImport} disabled={importing}>
              {importing ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Importando...
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 mr-2" />
                  Importar {parsedData.length} registros
                </>
              )}
            </Button>
          </div>
        )}

        {/* Step 4: Results */}
        {importResult && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              <div>
                <p className="font-medium">Importação concluída</p>
                <p className="text-sm text-muted-foreground">
                  {importResult.inserted} inseridos, {importResult.updated} atualizados
                  {importResult.errors.length > 0 && `, ${importResult.errors.length} erros`}
                </p>
              </div>
            </div>
            {importResult.errors.length > 0 && (
              <div className="max-h-32 overflow-auto border rounded p-2 bg-red-50">
                {importResult.errors.slice(0, 10).map((err: any, i: number) => (
                  <p key={i} className="text-xs text-red-700">Linha {err.line}: {err.error}</p>
                ))}
              </div>
            )}
            <Button variant="outline" onClick={handleReset}>
              Nova importação
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

// ========== IMPORTAÇÃO VENDAS TAB ==========

const SQL_HELPER_VENDAS = `DECLARE @DataInicio DATE = '2025-01-01';
DECLARE @DataFim DATE = '2025-01-31';

SELECT
    pr.TenantId,
    CAST(p.Data AS DATE) AS Dia,
    CASE
        WHEN CHARINDEX(' > ', pr.CategoriaMercadoLivre) > 0
            THEN LEFT(pr.CategoriaMercadoLivre, CHARINDEX(' > ', pr.CategoriaMercadoLivre) - 1)
        ELSE pr.CategoriaMercadoLivre
    END AS CategoriaRaiz,
    p.Plataforma,
    CASE WHEN p.IsFulfillment = 1 THEN 1 ELSE 0 END AS IsFulfillment,
    p.PlataformaLabel,
    COUNT(*) AS Itens,
    COUNT(DISTINCT p.PedidoId) AS Pedidos,
    SUM(pi.Quantidade) AS Unidades,
    SUM(pi.GmvTotalRateado) AS GmvTotalRateado
FROM Pedido p WITH (NOLOCK)
INNER JOIN PedidoItem pi WITH (NOLOCK) ON pi.PedidoId = p.PedidoId
INNER JOIN Produto pr WITH (NOLOCK) ON pr.ProdutoId = pi.ProdutoId
WHERE p.Data >= @DataInicio AND p.Data <= @DataFim
GROUP BY
    pr.TenantId,
    CAST(p.Data AS DATE),
    CASE
        WHEN CHARINDEX(' > ', pr.CategoriaMercadoLivre) > 0
            THEN LEFT(pr.CategoriaMercadoLivre, CHARINDEX(' > ', pr.CategoriaMercadoLivre) - 1)
        ELSE pr.CategoriaMercadoLivre
    END,
    p.Plataforma,
    CASE WHEN p.IsFulfillment = 1 THEN 1 ELSE 0 END,
    p.PlataformaLabel
ORDER BY pr.TenantId, CAST(p.Data AS DATE);`;

const EXPECTED_COLUMNS_VENDAS = [
  { key: "tenantId", label: "TenantId", type: "number" as const },
  { key: "dia", label: "Dia", type: "date" as const },
  { key: "categoriaRaiz", label: "CategoriaRaiz", type: "string" as const },
  { key: "plataforma", label: "Plataforma", type: "string" as const },
  { key: "isFulfillment", label: "IsFulfillment", type: "number" as const },
  { key: "plataformaLabel", label: "PlataformaLabel", type: "string" as const },
  { key: "itens", label: "Itens", type: "number" as const },
  { key: "pedidos", label: "Pedidos", type: "number" as const },
  { key: "unidades", label: "Unidades", type: "number" as const },
  { key: "gmvTotalRateado", label: "GmvTotalRateado", type: "number" as const },
];

function ImportacaoVendasTab() {
  const [file, setFile] = useState<File | null>(null);
  const [rawText, setRawText] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [previewRows, setPreviewRows] = useState<string[][]>([]);
  const [totalRows, setTotalRows] = useState(0);
  const [columnMapping, setColumnMapping] = useState<Record<string, number>>({});
  const [step, setStep] = useState<"upload" | "mapping" | "importing" | "done">("upload");
  const [progress, setProgress] = useState({ processed: 0, total: 0, errors: 0 });
  const [importErrors, setImportErrors] = useState<{ line: number; error: string }[]>([]);
  const [showSqlHelper, setShowSqlHelper] = useState(false);
  const [allParsedRows, setAllParsedRows] = useState<string[][]>([]);
  const [startTime, setStartTime] = useState<number | null>(null);

  const stats = trpc.vendasDiarias.stats.useQuery();
  const importMutation = trpc.importacao.vendasDiarias.useMutation();
  const deleteMesMutation = trpc.importacao.deleteVendasMes.useMutation();
  const utils = trpc.useUtils();

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setFile(f);

    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target?.result as string;
      setRawText(text);
      parseCSV(text);
    };
    reader.readAsText(f);
  };

  const handlePaste = () => {
    if (!rawText.trim()) return;
    parseCSV(rawText);
  };

  const parseCSV = (text: string) => {
    const lines = text.trim().split(/\r?\n/);
    if (lines.length < 2) {
      toast.error("Arquivo deve ter pelo menos 2 linhas (cabeçalho + dados)");
      return;
    }

    // Detect separator (tab or comma or semicolon)
    const firstLine = lines[0];
    let separator = "\t";
    if (firstLine.includes("\t")) separator = "\t";
    else if (firstLine.split(";").length > firstLine.split(",").length) separator = ";";
    else separator = ",";

    const headerRow = firstLine.split(separator).map((h) => h.trim().replace(/^"|"$/g, ""));
    setHeaders(headerRow);

    const dataRows = lines.slice(1).map((line) =>
      line.split(separator).map((cell) => cell.trim().replace(/^"|"$/g, ""))
    );
    setAllParsedRows(dataRows);
    setTotalRows(dataRows.length);
    setPreviewRows(dataRows.slice(0, 5));

    // Auto-map columns
    const mapping: Record<string, number> = {};
    for (const col of EXPECTED_COLUMNS_VENDAS) {
      const idx = headerRow.findIndex(
        (h) => h.toLowerCase().replace(/[_\s]/g, "") === col.label.toLowerCase().replace(/[_\s]/g, "")
      );
      if (idx >= 0) mapping[col.key] = idx;
    }
    setColumnMapping(mapping);
    setStep("mapping");
  };

  const allMapped = EXPECTED_COLUMNS_VENDAS.every((col) => columnMapping[col.key] !== undefined);

  const handleImport = async () => {
    if (!allMapped) {
      toast.error("Mapeie todas as colunas antes de importar");
      return;
    }

    setStep("importing");
    setStartTime(Date.now());
    setProgress({ processed: 0, total: allParsedRows.length, errors: 0 });
    setImportErrors([]);

    const BATCH_SIZE = 2000;
    let totalProcessed = 0;
    let totalErrors = 0;
    const allErrors: { line: number; error: string }[] = [];

    for (let i = 0; i < allParsedRows.length; i += BATCH_SIZE) {
      const batch = allParsedRows.slice(i, i + BATCH_SIZE);
      const rows = batch.map((row) => {
        const tenantId = parseInt(row[columnMapping["tenantId"]] || "0");
        const diaRaw = row[columnMapping["dia"]] || "";
        // Parse date: could be "2025-01-01", "01/01/2025", "Jan 1 2025", etc.
        let dia = diaRaw;
        if (/^\d{2}\/\d{2}\/\d{4}$/.test(diaRaw)) {
          const [d, m, y] = diaRaw.split("/");
          dia = `${y}-${m}-${d}`;
        } else if (/^\d{4}-\d{2}-\d{2}/.test(diaRaw)) {
          dia = diaRaw.substring(0, 10);
        }
        const categoriaRaiz = row[columnMapping["categoriaRaiz"]] || null;
        const plataforma = row[columnMapping["plataforma"]] || "";
        const isFulfillment = parseInt(row[columnMapping["isFulfillment"]] || "0") || 0;
        const plataformaLabel = row[columnMapping["plataformaLabel"]] || plataforma;
        const itens = parseInt(row[columnMapping["itens"]] || "0") || 0;
        const pedidos = parseInt(row[columnMapping["pedidos"]] || "0") || 0;
        const unidades = parseInt(row[columnMapping["unidades"]] || "0") || 0;
        const gmvRaw = row[columnMapping["gmvTotalRateado"]] || "0";
        const gmvTotalRateado = parseFloat(gmvRaw.replace(",", ".")) || 0;

        return { tenantId, dia, categoriaRaiz, plataforma, isFulfillment, plataformaLabel, itens, pedidos, unidades, gmvTotalRateado };
      }).filter((r) => r.tenantId > 0 && r.dia);

      try {
        const result = await importMutation.mutateAsync({ rows });
        totalProcessed += batch.length;
        if (result.errors?.length) {
          totalErrors += result.errors.length;
          allErrors.push(...result.errors);
        }
      } catch (err: any) {
        totalErrors += batch.length;
        allErrors.push({ line: i + 1, error: err.message || String(err) });
      }

      setProgress({ processed: totalProcessed, total: allParsedRows.length, errors: totalErrors });
    }

    setImportErrors(allErrors);
    setStep("done");
    utils.vendasDiarias.stats.invalidate();
  };

  const handleReset = () => {
    setFile(null);
    setRawText("");
    setHeaders([]);
    setPreviewRows([]);
    setTotalRows(0);
    setColumnMapping({});
    setStep("upload");
    setProgress({ processed: 0, total: 0, errors: 0 });
    setImportErrors([]);
    setAllParsedRows([]);
    setStartTime(null);
  };

  const handleDeleteMes = async (mesAno: string) => {
    if (!confirm(`Deseja deletar todos os registros de ${mesAno}?`)) return;
    try {
      const result = await deleteMesMutation.mutateAsync({ mesAno });
      toast.success(`${result.deleted} registros deletados`);
      utils.vendasDiarias.stats.invalidate();
    } catch (err: any) {
      toast.error(err.message || "Erro ao deletar");
    }
  };

  const elapsed = startTime ? Date.now() - startTime : 0;
  const rate = progress.processed > 0 ? elapsed / progress.processed : 0;
  const remaining = rate * (progress.total - progress.processed);
  const progressPct = progress.total > 0 ? (progress.processed / progress.total) * 100 : 0;

  return (
    <div className="space-y-4">
      {/* SQL Helper */}
      <Card className="p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-muted-foreground" />
            <span className="font-medium">Importação de Vendas Diárias</span>
          </div>
          <div className="flex gap-2">
            <Dialog open={showSqlHelper} onOpenChange={setShowSqlHelper}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <FileText className="h-4 w-4 mr-1" /> SQL Helper
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-3xl max-h-[80vh] overflow-auto">
                <DialogHeader>
                  <DialogTitle>Consulta SQL - Vendas Diárias</DialogTitle>
                  <DialogDescription>Execute no Management Studio e cole/importe o resultado aqui</DialogDescription>
                </DialogHeader>
                <pre className="bg-muted p-4 rounded text-xs overflow-auto max-h-[50vh] whitespace-pre-wrap">{SQL_HELPER_VENDAS}</pre>
                <DialogFooter>
                  <Button onClick={() => { navigator.clipboard.writeText(SQL_HELPER_VENDAS); toast.success("SQL copiado!"); }}>
                    <Copy className="h-4 w-4 mr-1" /> Copiar SQL
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </div>
        <p className="text-sm text-muted-foreground mt-2">
          Importa dados de vendas por dia/tenant/categoria/plataforma. Suporta arquivos CSV, TSV ou dados colados do Management Studio.
          Colunas: TenantId, Dia, CategoriaRaiz, Plataforma, IsFulfillment, PlataformaLabel, Itens, Pedidos, Unidades, GmvTotalRateado.
        </p>
      </Card>

      {/* Stats */}
      {stats.data && stats.data.totalRegistros > 0 && (
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-2">
            <Package className="h-4 w-4 text-muted-foreground" />
            <span className="font-medium text-sm">Dados Importados</span>
          </div>
          <div className="grid grid-cols-3 gap-4 text-sm">
            <div>
              <span className="text-muted-foreground">Total registros:</span>{" "}
              <span className="font-medium">{stats.data.totalRegistros.toLocaleString("pt-BR")}</span>
            </div>
            <div>
              <span className="text-muted-foreground">Tenants:</span>{" "}
              <span className="font-medium">{stats.data.tenants}</span>
            </div>
            <div>
              <span className="text-muted-foreground">Meses:</span>{" "}
              <span className="font-medium">{stats.data.meses.length}</span>
            </div>
          </div>
          {stats.data.meses.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {stats.data.meses.map((m: string) => (
                <Badge key={m} variant="outline" className="flex items-center gap-1">
                  {m}
                  <button
                    onClick={() => handleDeleteMes(m)}
                    className="ml-1 text-destructive hover:text-destructive/80"
                    title="Deletar mês"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Upload Step */}
      {step === "upload" && (
        <Card className="p-6">
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-2">Upload de arquivo (CSV/TSV)</label>
              <Input type="file" accept=".csv,.tsv,.txt" onChange={handleFileSelect} />
            </div>
            <div className="relative">
              <div className="absolute inset-0 flex items-center"><span className="w-full border-t" /></div>
              <div className="relative flex justify-center text-xs uppercase"><span className="bg-background px-2 text-muted-foreground">ou cole os dados</span></div>
            </div>
            <div>
              <textarea
                className="w-full h-40 p-3 border rounded-md text-xs font-mono resize-none"
                placeholder="Cole aqui o resultado do Management Studio (com cabeçalho)..."
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
              />
              <Button onClick={handlePaste} className="mt-2" disabled={!rawText.trim()}>
                Processar dados colados
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Mapping Step */}
      {step === "mapping" && (
        <Card className="p-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-medium">Mapeamento de Colunas</h3>
              <Badge variant="outline">{totalRows.toLocaleString("pt-BR")} linhas detectadas</Badge>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {EXPECTED_COLUMNS_VENDAS.map((col) => (
                <div key={col.key} className="flex items-center gap-2">
                  <span className="text-sm min-w-[130px]">{col.label}:</span>
                  <Select
                    value={columnMapping[col.key]?.toString() ?? ""}
                    onValueChange={(v) => setColumnMapping((prev) => ({ ...prev, [col.key]: parseInt(v) }))}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Selecione..." />
                    </SelectTrigger>
                    <SelectContent>
                      {headers.map((h, idx) => (
                        <SelectItem key={idx} value={idx.toString()}>
                          {h}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {columnMapping[col.key] !== undefined && (
                    <CheckCircle2 className="h-4 w-4 text-green-500 shrink-0" />
                  )}
                </div>
              ))}
            </div>

            {/* Preview */}
            {previewRows.length > 0 && (
              <div className="mt-4">
                <h4 className="text-sm font-medium mb-2">Preview (5 primeiras linhas)</h4>
                <div className="overflow-auto max-h-48 border rounded">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {headers.map((h, i) => (
                          <TableHead key={i} className="text-xs whitespace-nowrap">{h}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {previewRows.map((row, ri) => (
                        <TableRow key={ri}>
                          {row.map((cell, ci) => (
                            <TableCell key={ci} className="text-xs whitespace-nowrap">{cell}</TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <Button onClick={handleImport} disabled={!allMapped}>
                <Play className="h-4 w-4 mr-1" /> Importar {totalRows.toLocaleString("pt-BR")} linhas
              </Button>
              <Button variant="outline" onClick={handleReset}>Cancelar</Button>
            </div>
          </div>
        </Card>
      )}

      {/* Importing Step */}
      {step === "importing" && (
        <Card className="p-6">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
              <span className="font-medium">Importando vendas...</span>
            </div>
            <Progress value={progressPct} className="h-3" />
            <div className="flex justify-between text-sm text-muted-foreground">
              <span>{progress.processed.toLocaleString("pt-BR")} / {progress.total.toLocaleString("pt-BR")} linhas</span>
              <span>{progressPct.toFixed(1)}%</span>
            </div>
            <div className="flex justify-between text-sm">
              <span>Tempo decorrido: {formatDuration(elapsed)}</span>
              <span>Estimativa restante: {formatDuration(remaining)}</span>
            </div>
            {progress.errors > 0 && (
              <div className="text-sm text-destructive">{progress.errors} erros encontrados</div>
            )}
          </div>
        </Card>
      )}

      {/* Done Step */}
      {step === "done" && (
        <Card className="p-6">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-green-500" />
              <span className="font-medium">Importação concluída!</span>
            </div>
            <div className="grid grid-cols-3 gap-4 text-sm">
              <div>
                <span className="text-muted-foreground">Processados:</span>{" "}
                <span className="font-medium">{progress.processed.toLocaleString("pt-BR")}</span>
              </div>
              <div>
                <span className="text-muted-foreground">Erros:</span>{" "}
                <span className={`font-medium ${progress.errors > 0 ? "text-destructive" : ""}`}>{progress.errors}</span>
              </div>
              <div>
                <span className="text-muted-foreground">Tempo total:</span>{" "}
                <span className="font-medium">{formatDuration(elapsed)}</span>
              </div>
            </div>
            {importErrors.length > 0 && (
              <div className="max-h-40 overflow-auto border rounded p-2">
                {importErrors.slice(0, 20).map((err, i) => (
                  <div key={i} className="text-xs text-destructive">Linha {err.line}: {err.error}</div>
                ))}
                {importErrors.length > 20 && (
                  <div className="text-xs text-muted-foreground mt-1">...e mais {importErrors.length - 20} erros</div>
                )}
              </div>
            )}
            <Button variant="outline" onClick={handleReset}>
              Nova importação
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
