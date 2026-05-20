import { useState, useMemo, useRef, useEffect, useCallback } from "react";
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
} from "lucide-react";
import { toast } from "sonner";

// ========== Types ==========
interface BillingRecord {
  CLIEN_FATU: string;
  NOME_CLIEN: string;
  CONTRATO: string;
  PROPOSTA: string;
  COND_PAGTO: string;
  PRODUTO: string;
  DESCPRO: string;
  QUANT: string;
  UN: string;
  VAL_UNIT: string;
  VAL_TOTAL: string;
  PER_RATEIO: string;
  QTD_RATEIO: string;
  COMPET: string;
  RPS: string;
  NF_ELETR: string;
  EMISSAO: string;
  VENCTO: string;
  PARCELA: string;
  VAL_LIQD: string;
  MENNOTA: string;
}

interface LogEntry {
  code: string;
  status: "success" | "error" | "pending";
  message?: string;
  recordCount?: number;
}

// ========== Helper Functions ==========
function formatDateBR(dateStr: string): string {
  if (!dateStr || dateStr.length < 8) return dateStr;
  if (dateStr.includes("/")) return dateStr;
  return `${dateStr.substring(6, 8)}/${dateStr.substring(4, 6)}/${dateStr.substring(0, 4)}`;
}

function parseDecimalBR(val: string): number {
  if (!val) return 0;
  const cleaned = val.replace(/\./g, "").replace(",", ".");
  return parseFloat(cleaned) || 0;
}

function formatCurrencyBR(val: number): string {
  return val.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
  });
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
      const pm = month === 1 ? 12 : month - 1;
      const py = month === 1 ? year - 1 : year;
      return {
        from: `${py}${pad(pm)}01`,
        to: `${py}${pad(pm)}${pad(lastDay(py, pm))}`,
      };
    }
    case "last3": {
      const startMonth = month - 2 <= 0 ? month - 2 + 12 : month - 2;
      const startYear = month - 2 <= 0 ? year - 1 : year;
      return {
        from: `${startYear}${pad(startMonth)}01`,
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
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [results, setResults] = useState<BillingRecord[]>([]);
  const [errors, setErrors] = useState<{ code: string; error: string }[]>([]);
  const [searchFilter, setSearchFilter] = useState("");
  const [clienteFilter, setClienteFilter] = useState("all");
  const [vencimentoFrom, setVencimentoFrom] = useState("");
  const [vencimentoTo, setVencimentoTo] = useState("");
  const [startTime, setStartTime] = useState<number | null>(null);
  const [showSetupDialog, setShowSetupDialog] = useState(false);
  const abortRef = useRef(false);

  // Extension state
  const [extensionInstalled, setExtensionInstalled] = useState(false);
  const [extensionConfigured, setExtensionConfigured] = useState(false);
  const [totvsSessionActive, setTotvsSessionActive] = useState(false);
  const [extensionToken, setExtensionToken] = useState<string | null>(null);

  // ========== Queries ==========
  const clientesList = trpc.totvs.clientes.list.useQuery();
  const utils = trpc.useUtils();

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

        case "BA360_GENERATE_RESULT":
          handleBatchResult(event.data);
          break;
      }
    };

    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  // Check extension status on mount and periodically
  useEffect(() => {
    // Initial check with small delay to let extension content script load
    const timer = setTimeout(() => {
      checkExtensionStatus();
      checkTotvsSession();
    }, 500);

    // Periodic check every 10s
    const interval = setInterval(() => {
      checkExtensionStatus();
      checkTotvsSession();
    }, 10000);

    return () => {
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, [checkExtensionStatus, checkTotvsSession]);

  // Handle batch generation result from extension
  const handleBatchResult = (data: any) => {
    setIsGenerating(false);

    if (!data.success && data.error) {
      toast.error(data.error);
      return;
    }

    if (data.results) {
      const newLogs: LogEntry[] = [];
      const allErrors: { code: string; error: string }[] = [];

      for (const r of data.results) {
        if (r.success) {
          newLogs.push({ code: r.clientCode, status: "success", recordCount: r.rowCount });
        } else {
          newLogs.push({ code: r.clientCode, status: "error", message: r.error });
          allErrors.push({ code: r.clientCode, error: r.error });
        }
      }

      setLogs(newLogs);
      setErrors(allErrors);
      setProgress({ current: data.totalClients, total: data.totalClients });

      // Fetch results from backend (extension sent them there)
      fetchResultsFromBackend();

      toast.success(
        `Concluído! ${data.successCount} clientes ok, ${data.errorCount} com erro`
      );
      setActiveTab("resultados");
    }
  };

  // Fetch stored results from backend
  const storedResults = trpc.totvs.getResults.useQuery(undefined, {
    enabled: false, // Manual fetch only
  });

  const fetchResultsFromBackend = async () => {
    const result = await storedResults.refetch();
    if (result.data?.hasResults) {
      setResults(result.data.records as BillingRecord[]);
      setErrors(result.data.errors);
    }
  };

  // ========== Setup Dialog ==========
  const handleOpenSetup = () => {
    setShowSetupDialog(true);
    // Generate extension token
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
    setProgress({ current: 0, total: selectedCodes.length });
    setLogs(selectedCodes.map((code) => ({ code, status: "pending" as const })));
    setResults([]);
    setErrors([]);
    setStartTime(Date.now());
    abortRef.current = false;

    // Send generation request to extension via postMessage
    window.postMessage({
      type: "BA360_GENERATE_BATCH",
      clients: selectedCodes,
      dateFrom,
      dateTo,
    }, "*");
  };

  const handleAbort = () => {
    abortRef.current = true;
    setIsGenerating(false);
    toast.info("Geração interrompida (a extensão pode continuar em background)");
  };

  // ========== Export ==========
  const filteredResults = useMemo(() => {
    let filtered = results;
    if (clienteFilter !== "all") {
      filtered = filtered.filter((r) => r.CLIEN_FATU === clienteFilter);
    }
    if (searchFilter) {
      const search = searchFilter.toLowerCase();
      filtered = filtered.filter(
        (r) =>
          r.PRODUTO?.toLowerCase().includes(search) ||
          r.DESCPRO?.toLowerCase().includes(search) ||
          r.NF_ELETR?.toLowerCase().includes(search) ||
          r.NOME_CLIEN?.toLowerCase().includes(search) ||
          r.CONTRATO?.toLowerCase().includes(search)
      );
    }
    if (vencimentoFrom) {
      filtered = filtered.filter((r) => {
        if (!r.VENCTO) return false;
        const normalized = r.VENCTO.includes("/")
          ? r.VENCTO.split("/").reverse().join("")
          : r.VENCTO.replace(/-/g, "");
        return normalized >= vencimentoFrom;
      });
    }
    if (vencimentoTo) {
      filtered = filtered.filter((r) => {
        if (!r.VENCTO) return false;
        const normalized = r.VENCTO.includes("/")
          ? r.VENCTO.split("/").reverse().join("")
          : r.VENCTO.replace(/-/g, "");
        return normalized <= vencimentoTo;
      });
    }
    return filtered;
  }, [results, clienteFilter, searchFilter, vencimentoFrom, vencimentoTo]);

  const totals = useMemo(() => {
    const valTotal = filteredResults.reduce((sum, r) => sum + parseDecimalBR(r.VAL_TOTAL), 0);
    const valLiqd = filteredResults.reduce((sum, r) => sum + parseDecimalBR(r.VAL_LIQD), 0);
    return { count: filteredResults.length, valTotal, valLiqd };
  }, [filteredResults]);

  const uniqueClients = useMemo(() => {
    const set = new Map<string, string>();
    results.forEach((r) => {
      if (r.CLIEN_FATU && !set.has(r.CLIEN_FATU)) {
        set.set(r.CLIEN_FATU, r.NOME_CLIEN || r.CLIEN_FATU);
      }
    });
    return Array.from(set.entries());
  }, [results]);

  const handleCopyTSV = () => {
    const headers = [
      "Cliente", "Nome", "Contrato", "Proposta", "Produto", "Descrição",
      "Qtd", "Vl Unit", "Vl Total", "Competência", "NF", "Emissão",
      "Vencimento", "Parcela", "Vl Líquido",
    ];
    const rows = filteredResults.map((r) =>
      [
        r.CLIEN_FATU, r.NOME_CLIEN, r.CONTRATO, r.PROPOSTA, r.PRODUTO,
        r.DESCPRO, r.QUANT, r.VAL_UNIT, r.VAL_TOTAL, r.COMPET,
        r.NF_ELETR, r.EMISSAO, r.VENCTO, r.PARCELA, r.VAL_LIQD,
      ].join("\t")
    );
    const tsv = [headers.join("\t"), ...rows].join("\n");
    navigator.clipboard.writeText(tsv).then(
      () => toast.success(`${filteredResults.length} registros copiados para a área de transferência`),
      () => toast.error("Erro ao copiar")
    );
  };

  const handleExportCSV = () => {
    const headers = [
      "CLIEN_FATU", "NOME_CLIEN", "CONTRATO", "PROPOSTA", "COND_PAGTO",
      "PRODUTO", "DESCPRO", "QUANT", "UN", "VAL_UNIT", "VAL_TOTAL",
      "PER_RATEIO", "QTD_RATEIO", "COMPET", "RPS", "NF_ELETR",
      "EMISSAO", "VENCTO", "PARCELA", "VAL_LIQD", "MENNOTA",
    ];
    const rows = filteredResults.map((r) =>
      headers.map((h) => {
        const val = (r as any)[h] || "";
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
    const data = filteredResults.map((r) =>
      headers.reduce((obj, h) => ({ ...obj, [h]: (r as any)[h] || "" }), {})
    );
    const ws = XLSX.utils.json_to_sheet(data, { header: headers });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Ficha Faturamento");
    XLSX.writeFile(wb, `ficha_faturamento_${dateFrom}_${dateTo}.xlsx`);
    toast.success("Excel exportado");
  };

  // ========== Time Estimate ==========
  const timeEstimate = useMemo(() => {
    if (!startTime || progress.current === 0) return "";
    const elapsed = Date.now() - startTime;
    const avgPerItem = elapsed / progress.current;
    const remaining = (progress.total - progress.current) * avgPerItem;
    const minutes = Math.floor(remaining / 60000);
    const seconds = Math.floor((remaining % 60000) / 1000);
    if (minutes > 0) return `~${minutes}min ${seconds}s restantes`;
    return `~${seconds}s restantes`;
  }, [startTime, progress]);

  // Connection status derived from extension state
  const isConnected = extensionInstalled && extensionConfigured && totvsSessionActive;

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

            {/* Progress */}
            {(isGenerating || progress.current > 0) && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium">
                    {isGenerating ? (
                      <span className="flex items-center gap-2">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Gerando via extensão...
                      </span>
                    ) : (
                      `${progress.current} / ${progress.total} clientes`
                    )}
                  </span>
                  <span className="text-muted-foreground">{timeEstimate}</span>
                </div>
                {!isGenerating && progress.total > 0 && (
                  <Progress value={(progress.current / progress.total) * 100} />
                )}
                {isGenerating && (
                  <Progress value={undefined} className="animate-pulse" />
                )}
                <div className="flex gap-4 text-xs text-muted-foreground">
                  <span className="text-green-600">
                    ✓ {logs.filter((l) => l.status === "success").length} sucesso
                  </span>
                  <span className="text-red-600">
                    ✗ {logs.filter((l) => l.status === "error").length} erros
                  </span>
                  <span>{results.length} registros</span>
                </div>
              </div>
            )}

            {/* Log */}
            {logs.length > 0 && !isGenerating && (
              <div className="max-h-[200px] overflow-y-auto border rounded-md p-2 bg-muted/30 space-y-0.5">
                {logs.map((log, i) => (
                  <div key={i} className="flex items-center gap-2 text-xs font-mono">
                    {log.status === "success" ? (
                      <CheckCircle2 className="h-3 w-3 text-green-600 shrink-0" />
                    ) : log.status === "error" ? (
                      <XCircle className="h-3 w-3 text-red-600 shrink-0" />
                    ) : (
                      <Loader2 className="h-3 w-3 text-muted-foreground shrink-0 animate-spin" />
                    )}
                    <span className="font-medium">{log.code}</span>
                    {log.status === "success" ? (
                      <span className="text-muted-foreground">
                        {log.recordCount} registros
                      </span>
                    ) : log.status === "error" ? (
                      <span className="text-red-600">{log.message}</span>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Errors summary */}
          {errors.length > 0 && !isGenerating && (
            <Card className="p-4 border-red-200 bg-red-50/50">
              <h4 className="text-sm font-medium text-red-700 mb-2">
                {errors.length} clientes com erro
              </h4>
              <div className="max-h-[150px] overflow-y-auto space-y-1">
                {errors.map((e, i) => (
                  <div key={i} className="text-xs font-mono flex gap-2">
                    <span className="font-medium">{e.code}</span>
                    <span className="text-red-600">{e.error}</span>
                  </div>
                ))}
              </div>
              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => {
                  const failedCodes = errors.map((e) => e.code);
                  const failedIds = clientesList.data
                    ?.filter((c) => failedCodes.includes(c.customerCode))
                    .map((c) => c.id) || [];
                  setSelectedIds(new Set(failedIds));
                  toast.info("Clientes com erro selecionados. Clique em Gerar novamente.");
                }}
              >
                <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                Selecionar apenas os que falharam
              </Button>
            </Card>
          )}
        </div>
      )}

      {/* Tab: Resultados */}
      {activeTab === "resultados" && (
        <div className="space-y-4">
          {results.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <p>Nenhum resultado ainda. Gere as fichas primeiro.</p>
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
                  <Button variant="outline" size="sm" onClick={handleCopyTSV}>
                    <Copy className="h-3.5 w-3.5 mr-1.5" />
                    Copiar para Sheets
                  </Button>
                  <Button variant="outline" size="sm" onClick={handleExportCSV}>
                    <Download className="h-3.5 w-3.5 mr-1.5" />
                    Exportar CSV
                  </Button>
                  <Button variant="outline" size="sm" onClick={handleExportExcel}>
                    <Download className="h-3.5 w-3.5 mr-1.5" />
                    Exportar Excel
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
                      {filteredResults.slice(0, 500).map((r, i) => (
                        <TableRow key={i} className="text-xs">
                          <TableCell className="font-mono">{r.CLIEN_FATU}</TableCell>
                          <TableCell className="max-w-[150px] truncate">{r.NOME_CLIEN}</TableCell>
                          <TableCell className="font-mono">{r.CONTRATO}</TableCell>
                          <TableCell className="font-mono">{r.PRODUTO}</TableCell>
                          <TableCell className="max-w-[200px] truncate">{r.DESCPRO}</TableCell>
                          <TableCell className="text-right tabular-nums">{r.QUANT}</TableCell>
                          <TableCell className="text-right tabular-nums">{r.VAL_UNIT}</TableCell>
                          <TableCell className="text-right tabular-nums font-medium">{r.VAL_TOTAL}</TableCell>
                          <TableCell className="font-mono">{r.NF_ELETR}</TableCell>
                          <TableCell>{r.EMISSAO}</TableCell>
                          <TableCell>{r.VENCTO}</TableCell>
                          <TableCell className="text-right tabular-nums font-medium">{r.VAL_LIQD}</TableCell>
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
