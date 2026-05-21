import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
  Trash2,
  Play,
  Copy,
  Download,
  CheckCircle2,
  XCircle,
  Loader2,
  Search,
  RotateCcw,
  ExternalLink,
  KeyRound,
  Plug,
  Clock,
  History,
} from "lucide-react";
import { toast } from "sonner";

// ========== Types ==========
interface BillingRecord {
  id: number;
  clienteFatu: string;
  nomeClien: string | null;
  contrato: string | null;
  proposta: string | null;
  condPagto: string | null;
  produto: string | null;
  descpro: string | null;
  quant: string | null;
  un: string | null;
  valUnit: string | null;
  valTotal: string | null;
  perRateio: string | null;
  qtdRateio: string | null;
  compet: string | null;
  rps: string | null;
  nfEletr: string | null;
  emissao: string | null;
  vencto: string | null;
  parcela: string | null;
  valLiqd: string | null;
  mennota: string | null;
}

/** Normalize a date field that may come as a Date object (from Drizzle/superjson) to dd/mm/yyyy string */
function normalizeDateField(val: any): string | null {
  if (!val) return null;
  if (val instanceof Date) {
    const d = val.getDate().toString().padStart(2, '0');
    const m = (val.getMonth() + 1).toString().padStart(2, '0');
    const y = val.getFullYear();
    return `${d}/${m}/${y}`;
  }
  if (typeof val === 'string') {
    // If ISO format (2026-05-04 or 2026-05-04T00:00:00.000Z), convert to dd/mm/yyyy
    if (/^\d{4}-\d{2}-\d{2}/.test(val)) {
      const parts = val.substring(0, 10).split('-');
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return val;
  }
  return String(val);
}

/** Normalize a record from tRPC (Date objects → strings) */
function normalizeRecord(r: any): BillingRecord {
  return {
    ...r,
    emissao: normalizeDateField(r.emissao),
    vencto: normalizeDateField(r.vencto),
  };
}

// ========== Helper Functions ==========
function formatDateBR(dateStr: string): string {
  if (!dateStr || dateStr.length < 8) return dateStr;
  if (dateStr.includes("/")) return dateStr;
  return `${dateStr.substring(6, 8)}/${dateStr.substring(4, 6)}/${dateStr.substring(0, 4)}`;
}

function parseDecimalBR(val: string | null): number {
  if (!val) return 0;
  // If the value contains a comma, it's Brazilian format (1.085,36)
  if (val.includes(',')) {
    const cleaned = val.replace(/\./g, "").replace(",", ".");
    return parseFloat(cleaned) || 0;
  }
  // Otherwise it's already in decimal format (1085.36)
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
    case "current": {
      return {
        from: `${year}${pad(month)}01`,
        to: `${year}${pad(month)}${pad(lastDay(year, month))}`,
      };
    }
    case "previous": {
      const prevMonth = month === 1 ? 12 : month - 1;
      const prevYear = month === 1 ? year - 1 : year;
      return {
        from: `${prevYear}${pad(prevMonth)}01`,
        to: `${prevYear}${pad(prevMonth)}${pad(lastDay(prevYear, prevMonth))}`,
      };
    }
    case "last3": {
      const startMonth = month <= 3 ? month + 9 : month - 3;
      const startYear = month <= 3 ? year - 1 : year;
      return {
        from: `${startYear}${pad(startMonth + 1)}01`,
        to: `${year}${pad(month)}${pad(lastDay(year, month))}`,
      };
    }
    case "year": {
      return {
        from: `${year}0101`,
        to: `${year}${pad(month)}${pad(lastDay(year, month))}`,
      };
    }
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

// ========== Main Component ==========
export default function TotvsPage() {
  const { user } = useAuth();

  if (user?.email !== "breno.pinheiro@totvs.com.br") {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-muted-foreground">Acesso restrito.</p>
      </div>
    );
  }

  return <TotvsContent />;
}

function TotvsContent() {
  // ========== State ==========
  const [activeTab, setActiveTab] = useState<"clientes" | "gerar" | "resultados">("clientes");
  const [newCodes, setNewCodes] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [currentJobId, setCurrentJobId] = useState<string | null>(null);
  const [results, setResults] = useState<BillingRecord[]>([]);
  const [searchFilter, setSearchFilter] = useState("");
  const [clienteFilter, setClienteFilter] = useState("all");
  const [vencimentoFrom, setVencimentoFrom] = useState("");
  const [vencimentoTo, setVencimentoTo] = useState("");
  const [showSetupDialog, setShowSetupDialog] = useState(false);

  // Extension state
  const [extensionInstalled, setExtensionInstalled] = useState(false);
  const [extensionConfigured, setExtensionConfigured] = useState(false);
  const [totvsSessionActive, setTotvsSessionActive] = useState(false);
  const [extensionToken, setExtensionToken] = useState<string | null>(null);

  // ========== Queries ==========
  const clientesList = trpc.totvs.clientes.list.useQuery();
  const jobsList = trpc.totvs.listJobs.useQuery();

  // Job progress polling (only when generating)
  const jobProgress = trpc.totvs.jobProgress.useQuery(
    { jobId: currentJobId || "" },
    {
      enabled: !!currentJobId && isGenerating,
      refetchInterval: isGenerating ? 2000 : false,
    }
  );

  // Job results (after generation completes)
  const jobResults = trpc.totvs.getResults.useQuery(
    { jobId: currentJobId || "" },
    {
      enabled: !!currentJobId && !isGenerating,
    }
  );

  // ========== Mutations ==========
  const addClientes = trpc.totvs.clientes.add.useMutation({
    onSuccess: (data) => {
      clientesList.refetch();
      setNewCodes("");
      toast.success(`${data.inserted} clientes adicionados`);
    },
  });
  const removeClientes = trpc.totvs.clientes.remove.useMutation({
    onSuccess: () => {
      clientesList.refetch();
      setSelectedIds(new Set());
      toast.success("Clientes removidos");
    },
  });
  const deleteJob = trpc.totvs.deleteJob.useMutation({
    onSuccess: () => {
      jobsList.refetch();
      toast.success("Job removido");
    },
  });

  // ========== Extension Communication ==========
  const checkExtensionStatus = useCallback(() => {
    window.postMessage({ type: "BA360_CHECK_EXTENSION" }, "*");
  }, []);

  const checkTotvsSession = useCallback(() => {
    window.postMessage({ type: "BA360_CHECK_TOTVS_SESSION" }, "*");
  }, []);

  // Listen for extension messages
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
          // Extension created the job — start polling immediately
          if (event.data.jobId) {
            setCurrentJobId(event.data.jobId);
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

  // Check extension status on mount and periodically
  useEffect(() => {
    const timer = setTimeout(() => {
      checkExtensionStatus();
      checkTotvsSession();
    }, 500);

    const interval = setInterval(() => {
      checkExtensionStatus();
      checkTotvsSession();
    }, 10000);

    return () => {
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, [checkExtensionStatus, checkTotvsSession]);

  // When job progress shows completed, stop generating
  useEffect(() => {
    if (jobProgress.data?.status === "completed" && isGenerating) {
      setIsGenerating(false);
      toast.success(
        `Concluído! ${jobProgress.data.successCount} clientes ok, ${jobProgress.data.errorCount} com erro, ${jobProgress.data.totalRecords} registros`
      );
      setActiveTab("resultados");
      jobsList.refetch();
    }
  }, [jobProgress.data?.status]);

  // Load results when jobResults data arrives
  useEffect(() => {
    if (jobResults.data?.records) {
      setResults(jobResults.data.records.map(normalizeRecord));
    }
  }, [jobResults.data]);

  // Handle batch generation complete message from extension
  const handleBatchComplete = (data: any) => {
    if (!data.success && data.error && !data.jobId) {
      // Error before job was created
      setIsGenerating(false);
      toast.error(data.error);
      return;
    }

    if (data.jobId) {
      setCurrentJobId(data.jobId);
    }

    // The polling will detect completion via job status
    // But if extension reports session expired, show error immediately
    if (!data.success && data.error) {
      setIsGenerating(false);
      toast.error(data.error);
      jobsList.refetch();
    }
  };

  // ========== Setup Dialog ==========
  const handleOpenSetup = () => {
    setShowSetupDialog(true);
    fetch("/api/totvs-extension/token", { credentials: "include" })
      .then((r) => r.json())
      .then((data) => {
        if (data.token) setExtensionToken(data.token);
      })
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

  // ========== Client Management ==========
  const handleAddCodes = () => {
    const codes = newCodes
      .split(/[\n,;]+/)
      .map((c) => c.trim())
      .filter(Boolean);
    if (codes.length === 0) {
      toast.error("Nenhum código válido encontrado");
      return;
    }
    addClientes.mutate({ codes });
  };

  const handleRemoveSelected = () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    removeClientes.mutate({ ids });
  };

  const toggleSelectAll = () => {
    if (!clientesList.data) return;
    if (selectedIds.size === clientesList.data.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(clientesList.data.map((c) => c.id)));
    }
  };

  // ========== Generation ==========
  const handleGenerate = async () => {
    if (!dateFrom || !dateTo) {
      toast.error("Defina o período (data inicial e final)");
      return;
    }

    const selectedCodes = clientesList.data
      ?.filter((c) => selectedIds.has(c.id))
      .map((c) => c.customerCode) || [];

    if (selectedCodes.length === 0) {
      toast.error("Selecione ao menos um cliente");
      return;
    }

    if (!extensionInstalled || !extensionConfigured) {
      toast.error("Extensão não instalada ou não configurada. Clique em 'Configurar Extensão'.");
      handleOpenSetup();
      return;
    }

    if (!totvsSessionActive) {
      toast.error("Sessão TOTVS não ativa. Faça login no portal TOTVS primeiro.");
      window.open("https://suporte.totvs.com/portal/p/10098/autoatendimento-interno", "_blank");
      return;
    }

    setIsGenerating(true);
    setActiveTab("gerar");
    setResults([]);
    setCurrentJobId(null);

    // Send generation request to extension via postMessage
    window.postMessage({
      type: "BA360_GENERATE_BATCH",
      clients: selectedCodes,
      dateFrom,
      dateTo,
    }, "*");
  };

  const handleAbort = () => {
    setIsGenerating(false);
    toast.info("Geração interrompida no frontend (extensão pode continuar em background)");
  };

  // ========== Load previous job results ==========
  const handleLoadJob = (jobId: string) => {
    setCurrentJobId(jobId);
    setIsGenerating(false);
    setActiveTab("resultados");
  };

  // ========== Filtered results ==========
  const filteredResults = useMemo(() => {
    let filtered = results;
    if (clienteFilter !== "all") {
      filtered = filtered.filter((r) => r.clienteFatu === clienteFilter);
    }
    if (searchFilter) {
      const search = searchFilter.toLowerCase();
      filtered = filtered.filter(
        (r) =>
          r.produto?.toLowerCase().includes(search) ||
          r.descpro?.toLowerCase().includes(search) ||
          r.nfEletr?.toLowerCase().includes(search) ||
          r.nomeClien?.toLowerCase().includes(search) ||
          r.contrato?.toLowerCase().includes(search)
      );
    }
    if (vencimentoFrom) {
      filtered = filtered.filter((r) => {
        if (!r.vencto) return false;
        const normalized = r.vencto.includes("/")
          ? r.vencto.split("/").reverse().join("")
          : r.vencto.replace(/-/g, "");
        return normalized >= vencimentoFrom;
      });
    }
    if (vencimentoTo) {
      filtered = filtered.filter((r) => {
        if (!r.vencto) return false;
        const normalized = r.vencto.includes("/")
          ? r.vencto.split("/").reverse().join("")
          : r.vencto.replace(/-/g, "");
        return normalized <= vencimentoTo;
      });
    }
    return filtered;
  }, [results, clienteFilter, searchFilter, vencimentoFrom, vencimentoTo]);

  const totals = useMemo(() => {
    const valTotal = filteredResults.reduce((sum, r) => sum + parseDecimalBR(r.valTotal), 0);
    const valLiqd = filteredResults.reduce((sum, r) => sum + parseDecimalBR(r.valLiqd), 0);
    return { count: filteredResults.length, valTotal, valLiqd };
  }, [filteredResults]);

  const uniqueClients = useMemo(() => {
    const set = new Map<string, string>();
    results.forEach((r) => {
      if (r.clienteFatu && !set.has(r.clienteFatu)) {
        set.set(r.clienteFatu, r.nomeClien || r.clienteFatu);
      }
    });
    return Array.from(set.entries());
  }, [results]);

  // ========== Export ==========
  const handleExportCSV = () => {
    const headers = [
      "CLIEN_FATU", "NOME_CLIEN", "CONTRATO", "PROPOSTA", "COND_PAGTO",
      "PRODUTO", "DESCPRO", "QUANT", "UN", "VAL_UNIT", "VAL_TOTAL",
      "PER_RATEIO", "QTD_RATEIO", "COMPET", "RPS", "NF_ELETR",
      "EMISSAO", "VENCTO", "PARCELA", "VAL_LIQD", "MENNOTA",
    ];
    const fieldMap: Record<string, keyof BillingRecord> = {
      CLIEN_FATU: "clienteFatu", NOME_CLIEN: "nomeClien", CONTRATO: "contrato",
      PROPOSTA: "proposta", COND_PAGTO: "condPagto", PRODUTO: "produto",
      DESCPRO: "descpro", QUANT: "quant", UN: "un", VAL_UNIT: "valUnit",
      VAL_TOTAL: "valTotal", PER_RATEIO: "perRateio", QTD_RATEIO: "qtdRateio",
      COMPET: "compet", RPS: "rps", NF_ELETR: "nfEletr", EMISSAO: "emissao",
      VENCTO: "vencto", PARCELA: "parcela", VAL_LIQD: "valLiqd", MENNOTA: "mennota",
    };
    const rows = filteredResults.map((r) =>
      headers.map((h) => {
        const val = (r[fieldMap[h]] as string) || "";
        if (val.includes(",") || val.includes('"') || val.includes("\n")) {
          return `"${val.replace(/"/g, '""')}"`;
        }
        return val;
      }).join(",")
    );
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ficha_faturamento_${dateFrom}_${dateTo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("CSV exportado");
  };

  const handleExportExcel = async () => {
    const XLSX = await import("xlsx");
    const headers = [
      "CLIEN_FATU", "NOME_CLIEN", "CONTRATO", "PROPOSTA", "COND_PAGTO",
      "PRODUTO", "DESCPRO", "QUANT", "UN", "VAL_UNIT", "VAL_TOTAL",
      "PER_RATEIO", "QTD_RATEIO", "COMPET", "RPS", "NF_ELETR",
      "EMISSAO", "VENCTO", "PARCELA", "VAL_LIQD", "MENNOTA",
    ];
    const fieldMap: Record<string, keyof BillingRecord> = {
      CLIEN_FATU: "clienteFatu", NOME_CLIEN: "nomeClien", CONTRATO: "contrato",
      PROPOSTA: "proposta", COND_PAGTO: "condPagto", PRODUTO: "produto",
      DESCPRO: "descpro", QUANT: "quant", UN: "un", VAL_UNIT: "valUnit",
      VAL_TOTAL: "valTotal", PER_RATEIO: "perRateio", QTD_RATEIO: "qtdRateio",
      COMPET: "compet", RPS: "rps", NF_ELETR: "nfEletr", EMISSAO: "emissao",
      VENCTO: "vencto", PARCELA: "parcela", VAL_LIQD: "valLiqd", MENNOTA: "mennota",
    };
    const data = filteredResults.map((r) =>
      headers.reduce((obj, h) => ({ ...obj, [h]: (r[fieldMap[h]] as string) || "" }), {})
    );
    const ws = XLSX.utils.json_to_sheet(data, { header: headers });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Ficha Faturamento");
    XLSX.writeFile(wb, `ficha_faturamento_${dateFrom}_${dateTo}.xlsx`);
    toast.success("Excel exportado");
  };

  // Connection status derived from extension state
  const isConnected = extensionInstalled && extensionConfigured && totvsSessionActive;

  // Progress data from polling
  const progressData = jobProgress.data;

  // ========== Render ==========
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Ficha de Faturamento TOTVS</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Gere fichas de faturamento consolidadas para múltiplos clientes via extensão Chrome
          </p>
        </div>

        {/* Connection Status */}
        <div className="flex items-center gap-3">
          {isConnected ? (
            <Badge variant="outline" className="text-green-600 border-green-200 bg-green-50 gap-1.5">
              <Wifi className="h-3 w-3" />
              Extensão Conectada
            </Badge>
          ) : (
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-amber-600 border-amber-200 bg-amber-50 gap-1.5">
                {!extensionInstalled ? (
                  <>
                    <WifiOff className="h-3 w-3" />
                    Extensão não detectada
                  </>
                ) : !extensionConfigured ? (
                  <>
                    <Plug className="h-3 w-3" />
                    Token não configurado
                  </>
                ) : (
                  <>
                    <WifiOff className="h-3 w-3" />
                    Sessão TOTVS inativa
                  </>
                )}
              </Badge>
              <Button size="sm" onClick={handleOpenSetup}>
                <KeyRound className="h-3.5 w-3.5 mr-1.5" />
                Configurar
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b">
        <button
          onClick={() => setActiveTab("clientes")}
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "clientes"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          Clientes ({clientesList.data?.length || 0})
        </button>
        <button
          onClick={() => setActiveTab("gerar")}
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "gerar"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          Gerar Fichas
        </button>
        <button
          onClick={() => setActiveTab("resultados")}
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "resultados"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          Resultados {results.length > 0 && `(${results.length})`}
        </button>
      </div>

      {/* Tab: Clientes */}
      {activeTab === "clientes" && (
        <div className="space-y-4">
          {/* Add clients */}
          <Card className="p-4 space-y-3">
            <h3 className="text-sm font-medium">Adicionar Clientes</h3>
            <textarea
              className="w-full h-24 text-sm border rounded-md p-3 font-mono resize-y bg-background"
              placeholder="Cole os códigos dos clientes (um por linha, ou separados por vírgula/ponto-e-vírgula)&#10;Ex: TDCL01, TDCL02, TDCL03"
              value={newCodes}
              onChange={(e) => setNewCodes(e.target.value)}
            />
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                onClick={handleAddCodes}
                disabled={!newCodes.trim() || addClientes.isPending}
              >
                <Plus className="h-3.5 w-3.5 mr-1.5" />
                Adicionar
              </Button>
              {newCodes.trim() && (
                <span className="text-xs text-muted-foreground">
                  {newCodes.split(/[\n,;]+/).filter((c) => c.trim()).length} códigos detectados
                </span>
              )}
            </div>
          </Card>

          {/* Client list */}
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium">
                Lista de Clientes
                {clientesList.data && (
                  <span className="text-muted-foreground font-normal ml-2">
                    ({selectedIds.size} de {clientesList.data.length} selecionados)
                  </span>
                )}
              </h3>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={toggleSelectAll}>
                  {selectedIds.size === (clientesList.data?.length || 0)
                    ? "Desmarcar todos"
                    : "Selecionar todos"}
                </Button>
                {selectedIds.size > 0 && (
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={handleRemoveSelected}
                    disabled={removeClientes.isPending}
                  >
                    <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                    Remover ({selectedIds.size})
                  </Button>
                )}
              </div>
            </div>

            {clientesList.data && clientesList.data.length > 0 ? (
              <div className="max-h-[400px] overflow-y-auto border rounded-md">
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-0">
                  {clientesList.data.map((cliente) => (
                    <label
                      key={cliente.id}
                      className={`flex items-center gap-2 px-3 py-2 text-xs font-mono cursor-pointer border-b border-r hover:bg-muted/50 transition-colors ${
                        selectedIds.has(cliente.id) ? "bg-primary/5" : ""
                      }`}
                    >
                      <Checkbox
                        checked={selectedIds.has(cliente.id)}
                        onCheckedChange={(checked) => {
                          const next = new Set(selectedIds);
                          if (checked) next.add(cliente.id);
                          else next.delete(cliente.id);
                          setSelectedIds(next);
                        }}
                      />
                      {cliente.customerCode}
                    </label>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-8">
                Nenhum cliente cadastrado. Cole os códigos acima para começar.
              </p>
            )}
          </Card>
        </div>
      )}

      {/* Tab: Gerar */}
      {activeTab === "gerar" && (
        <div className="space-y-4">
          {/* Period selection */}
          <Card className="p-4 space-y-3">
            <h3 className="text-sm font-medium">Período</h3>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label className="text-xs text-muted-foreground">De:</label>
                <Input
                  type="date"
                  className="w-40 text-sm"
                  value={formatInputDate(dateFrom)}
                  onChange={(e) => setDateFrom(parseInputDate(e.target.value))}
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs text-muted-foreground">Até:</label>
                <Input
                  type="date"
                  className="w-40 text-sm"
                  value={formatInputDate(dateTo)}
                  onChange={(e) => setDateTo(parseInputDate(e.target.value))}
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

          {/* Generate button */}
          <Card className="p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-medium">Gerar Fichas via Extensão</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {selectedIds.size} clientes selecionados
                  {dateFrom && dateTo && ` • ${formatDateBR(dateFrom)} a ${formatDateBR(dateTo)}`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {isGenerating ? (
                  <Button variant="destructive" size="sm" onClick={handleAbort}>
                    Parar
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    onClick={handleGenerate}
                    disabled={selectedIds.size === 0 || !dateFrom || !dateTo}
                  >
                    <Play className="h-3.5 w-3.5 mr-1.5" />
                    Gerar via Extensão
                  </Button>
                )}
              </div>
            </div>

            {/* Status indicators */}
            {!isConnected && (
              <div className="flex items-center gap-2 p-3 rounded-md bg-amber-50 border border-amber-200">
                <ExternalLink className="h-4 w-4 text-amber-600" />
                <div className="text-xs text-amber-700">
                  {!extensionInstalled && "Extensão não detectada. "}
                  {extensionInstalled && !extensionConfigured && "Token não configurado. "}
                  {extensionInstalled && extensionConfigured && !totvsSessionActive && (
                    <>
                      Sessão TOTVS inativa.{" "}
                      <a
                        href="https://suporte.totvs.com/portal/p/10098/autoatendimento-interno"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline font-medium"
                      >
                        Abrir Portal TOTVS
                      </a>
                    </>
                  )}
                  {!extensionInstalled && (
                    <button onClick={handleOpenSetup} className="underline font-medium ml-1">
                      Configurar agora
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Progress (real-time from DB polling) */}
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
                <Progress
                  value={(progressData.processedClients / progressData.totalClients) * 100}
                />
                <div className="flex gap-4 text-xs text-muted-foreground">
                  <span className="text-green-600">
                    ✓ {progressData.successCount} sucesso
                  </span>
                  <span className="text-red-600">
                    ✗ {progressData.errorCount} erros
                  </span>
                  <span>{progressData.totalRecords} registros</span>
                </div>
              </div>
            )}

            {/* Generating but no progress data yet */}
            {isGenerating && !progressData && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Iniciando geração...
              </div>
            )}

            {/* Completed job summary */}
            {!isGenerating && progressData && progressData.status === "completed" && (
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm font-medium text-green-700">
                  <CheckCircle2 className="h-4 w-4" />
                  Geração concluída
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

          {/* Job History */}
          {jobsList.data && jobsList.data.length > 0 && (
            <Card className="p-4 space-y-3">
              <h3 className="text-sm font-medium flex items-center gap-2">
                <History className="h-4 w-4" />
                Histórico de Gerações
              </h3>
              <div className="space-y-2">
                {jobsList.data.slice(0, 10).map((job) => (
                  <div
                    key={job.id}
                    className="flex items-center justify-between p-3 border rounded-md hover:bg-muted/30 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <Badge
                        variant="outline"
                        className={
                          job.status === "completed"
                            ? "text-green-600 border-green-200 bg-green-50"
                            : "text-amber-600 border-amber-200 bg-amber-50"
                        }
                      >
                        {job.status === "completed" ? "Concluído" : "Em andamento"}
                      </Badge>
                      <div className="text-xs text-muted-foreground">
                        <span className="font-medium">{job.totalRecords} registros</span>
                        {" • "}
                        {job.successCount} clientes ok
                        {job.errorCount > 0 && `, ${job.errorCount} erros`}
                        {" • "}
                        {job.dateFrom && job.dateTo && `${formatDateBR(job.dateFrom)} a ${formatDateBR(job.dateTo)}`}
                        {" • "}
                        {new Date(job.startedAt).toLocaleString("pt-BR")}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => handleLoadJob(job.id)}
                      >
                        Ver Resultados
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs text-red-600 hover:text-red-700"
                        onClick={() => deleteJob.mutate({ jobId: job.id })}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Tab: Resultados */}
      {activeTab === "resultados" && (
        <div className="space-y-4">
          {results.length === 0 && !jobResults.isLoading ? (
            <div className="text-center py-12 text-muted-foreground">
              <p>Nenhum resultado carregado. Gere as fichas ou selecione um job do histórico.</p>
            </div>
          ) : jobResults.isLoading ? (
            <div className="flex items-center justify-center py-12 gap-2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Carregando resultados...
            </div>
          ) : (
            <>
              {/* Filters and export */}
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative flex-1 max-w-xs">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    placeholder="Buscar produto, NF, contrato..."
                    className="pl-9 text-sm"
                    value={searchFilter}
                    onChange={(e) => setSearchFilter(e.target.value)}
                  />
                </div>
                <Select value={clienteFilter} onValueChange={setClienteFilter}>
                  <SelectTrigger className="w-[200px] text-sm">
                    <SelectValue placeholder="Todos os clientes" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos os clientes</SelectItem>
                    {uniqueClients.map(([code, name]) => (
                      <SelectItem key={code} value={code}>
                        {code} - {name.substring(0, 30)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <div className="flex items-center gap-2">
                  <label className="text-xs text-muted-foreground">Venc:</label>
                  <Input
                    type="date"
                    className="w-36 text-xs"
                    value={formatInputDate(vencimentoFrom)}
                    onChange={(e) => setVencimentoFrom(parseInputDate(e.target.value))}
                  />
                  <span className="text-xs text-muted-foreground">a</span>
                  <Input
                    type="date"
                    className="w-36 text-xs"
                    value={formatInputDate(vencimentoTo)}
                    onChange={(e) => setVencimentoTo(parseInputDate(e.target.value))}
                  />
                </div>
                <div className="flex gap-2 ml-auto">
                  <Button variant="outline" size="sm" onClick={handleExportCSV}>
                    <Download className="h-3.5 w-3.5 mr-1.5" />
                    CSV
                  </Button>
                  <Button variant="outline" size="sm" onClick={handleExportExcel}>
                    <Download className="h-3.5 w-3.5 mr-1.5" />
                    Excel
                  </Button>
                </div>
              </div>

              {/* Results table */}
              <div className="border rounded-md">
                <div className="max-h-[500px] overflow-auto">
                  <Table>
                    <TableHeader className="sticky top-0 bg-background z-10">
                      <TableRow>
                        <TableHead className="text-xs">Cliente</TableHead>
                        <TableHead className="text-xs">Nome</TableHead>
                        <TableHead className="text-xs">Contrato</TableHead>
                        <TableHead className="text-xs">Produto</TableHead>
                        <TableHead className="text-xs">Descrição</TableHead>
                        <TableHead className="text-xs text-right">Qtd</TableHead>
                        <TableHead className="text-xs text-right">Vl Unit</TableHead>
                        <TableHead className="text-xs text-right">Vl Total</TableHead>
                        <TableHead className="text-xs">NF</TableHead>
                        <TableHead className="text-xs">Emissão</TableHead>
                        <TableHead className="text-xs">Vencimento</TableHead>
                        <TableHead className="text-xs text-right">Vl Líquido</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredResults.slice(0, 500).map((r) => (
                        <TableRow key={r.id} className="text-xs">
                          <TableCell className="font-mono">{r.clienteFatu}</TableCell>
                          <TableCell className="max-w-[150px] truncate">{r.nomeClien}</TableCell>
                          <TableCell className="font-mono">{r.contrato}</TableCell>
                          <TableCell className="font-mono">{r.produto}</TableCell>
                          <TableCell className="max-w-[200px] truncate">{r.descpro}</TableCell>
                          <TableCell className="text-right tabular-nums">{r.quant}</TableCell>
                          <TableCell className="text-right tabular-nums">{r.valUnit}</TableCell>
                          <TableCell className="text-right tabular-nums font-medium">{r.valTotal}</TableCell>
                          <TableCell className="font-mono">{r.nfEletr}</TableCell>
                          <TableCell>{r.emissao}</TableCell>
                          <TableCell>{r.vencto}</TableCell>
                          <TableCell className="text-right tabular-nums font-medium">{r.valLiqd}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                    <TableFooter>
                      <TableRow className="text-xs font-medium">
                        <TableCell colSpan={7}>
                          Total: {totals.count} registros
                          {filteredResults.length > 500 && (
                            <span className="text-muted-foreground ml-2">(mostrando primeiros 500)</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatCurrencyBR(totals.valTotal)}
                        </TableCell>
                        <TableCell colSpan={3}></TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatCurrencyBR(totals.valLiqd)}
                        </TableCell>
                      </TableRow>
                    </TableFooter>
                  </Table>
                </div>
              </div>
            </>
          )}
        </div>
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
              A extensão Chrome faz as requisições diretamente ao portal TOTVS e envia os resultados para o Base Ativa 360.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Status indicators */}
            <div className="space-y-2">
              <div className="flex items-center gap-3 p-3 rounded-md border">
                {extensionInstalled ? (
                  <CheckCircle2 className="h-4 w-4 text-green-600" />
                ) : (
                  <XCircle className="h-4 w-4 text-red-500" />
                )}
                <span className="text-sm">Extensão instalada</span>
              </div>
              <div className="flex items-center gap-3 p-3 rounded-md border">
                {extensionConfigured ? (
                  <CheckCircle2 className="h-4 w-4 text-green-600" />
                ) : (
                  <XCircle className="h-4 w-4 text-red-500" />
                )}
                <span className="text-sm">Token configurado</span>
              </div>
              <div className="flex items-center gap-3 p-3 rounded-md border">
                {totvsSessionActive ? (
                  <CheckCircle2 className="h-4 w-4 text-green-600" />
                ) : (
                  <XCircle className="h-4 w-4 text-red-500" />
                )}
                <span className="text-sm">Sessão TOTVS ativa</span>
              </div>
            </div>

            {/* Steps */}
            <div className="space-y-3 p-4 rounded-md border bg-muted/30">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <div className="flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold bg-primary text-primary-foreground">
                    1
                  </div>
                  <span className="text-sm font-medium">Instalar extensão</span>
                </div>
                <div className="ml-8">
                  <a
                    href="/api/totvs-extension/download"
                    className="text-xs text-primary underline hover:no-underline"
                    onClick={(e) => {
                      e.preventDefault();
                      toast.info("Baixe o .zip, descompacte e instale em chrome://extensions com Modo Desenvolvedor.");
                      window.open("/api/totvs-extension/download", "_blank");
                    }}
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
                  <div className="flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold bg-primary text-primary-foreground">
                    2
                  </div>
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
                  <div className="flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold bg-primary text-primary-foreground">
                    3
                  </div>
                  <span className="text-sm font-medium">Login no Portal TOTVS</span>
                </div>
                <div className="ml-8">
                  <a
                    href="https://suporte.totvs.com/portal/p/10098/autoatendimento-interno"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-primary underline hover:no-underline"
                  >
                    Abrir Portal TOTVS →
                  </a>
                  <p className="text-xs text-muted-foreground mt-1">
                    Faça login normalmente. A extensão usará sua sessão automaticamente.
                  </p>
                </div>
              </div>
            </div>

            <p className="text-xs text-muted-foreground">
              Após os 3 passos, volte aqui e clique em "Gerar via Extensão". A extensão fará as requisições diretamente usando sua sessão do portal.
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
