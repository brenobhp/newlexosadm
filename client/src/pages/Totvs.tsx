import { useState, useMemo, useRef, useEffect } from "react";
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
import { Textarea } from "@/components/ui/textarea";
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
  status: "success" | "error";
  message?: string;
  recordCount?: number;
}

// ========== Helper Functions ==========
function formatDateBR(dateStr: string): string {
  if (!dateStr || dateStr.length < 8) return dateStr;
  // Might be DD/MM/YYYY or YYYYMMDD
  if (dateStr.includes("/")) return dateStr;
  // YYYYMMDD -> DD/MM/YYYY
  return `${dateStr.substring(6, 8)}/${dateStr.substring(4, 6)}/${dateStr.substring(0, 4)}`;
}

function parseDecimalBR(val: string): number {
  if (!val) return 0;
  // Remove dots (thousands), replace comma with dot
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

  // Access check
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
  const [showConnectDialog, setShowConnectDialog] = useState(false);
  const [cookieInput, setCookieInput] = useState("");
  const [connectStep, setConnectStep] = useState<1 | 2>(1);
  const abortRef = useRef(false);

  // ========== Queries ==========
  const sessionStatus = trpc.totvs.sessionStatus.useQuery(undefined, {
    refetchInterval: 60000,
  });
  const clientesList = trpc.totvs.clientes.list.useQuery();
  const utils = trpc.useUtils();

  // ========== Mutations ==========
  const testConnection = trpc.totvs.testConnection.useMutation();
  const saveCookies = trpc.totvs.saveCookies.useMutation({
    onSuccess: () => {
      sessionStatus.refetch();
      // Auto-test connection after saving
      testConnection.mutate(undefined, {
        onSuccess: (result) => {
          if (result.valid) {
            toast.success(`Conexão validada: ${result.message}`);
          } else {
            toast.error(`Cookies inválidos: ${result.message}. Tente copiar pela aba Network do DevTools.`);
          }
        },
      });
    },
  });
  const disconnect = trpc.totvs.disconnect.useMutation({
    onSuccess: () => {
      sessionStatus.refetch();
      toast.success("Desconectado do TOTVS");
    },
  });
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
  const generateSingle = trpc.totvs.generateSingle.useMutation();

  // ========== Login Dialog ==========
  const [extensionToken, setExtensionToken] = useState<string | null>(null);
  const [showManualFallback, setShowManualFallback] = useState(false);

  // Poll session status more frequently when connect dialog is open
  useEffect(() => {
    if (!showConnectDialog) return;
    const interval = setInterval(() => {
      sessionStatus.refetch();
    }, 3000); // Check every 3s while dialog is open
    return () => clearInterval(interval);
  }, [showConnectDialog]);

  // Auto-close dialog when connection is established
  useEffect(() => {
    if (showConnectDialog && sessionStatus.data?.connected) {
      setShowConnectDialog(false);
      toast.success("Conexão TOTVS estabelecida com sucesso!");
    }
  }, [sessionStatus.data?.connected, showConnectDialog]);

  // Listen for extension success message (app-bridge posts BA360_TOKEN_SAVED)
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.data?.type === "BA360_TOKEN_SAVED" && event.data.success) {
        toast.success("Token configurado na extensão!");
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  const handleOpenConnect = () => {
    setConnectStep(1);
    setCookieInput("");
    setShowManualFallback(false);
    setShowConnectDialog(true);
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
      toast.error("Erro ao gerar token. Recarregue a p\u00e1gina.");
      return;
    }
    // Store the token in the extension via a custom event on the page
    // The extension content script listens for this
    const appUrl = window.location.origin;
    window.postMessage(
      { type: "BA360_SET_TOKEN", token: extensionToken, appUrl },
      "*"
    );
    toast.success("Token enviado para a extens\u00e3o! Agora abra o portal TOTVS e clique no bot\u00e3o azul.");
    // Also copy to clipboard for manual config
    navigator.clipboard.writeText(extensionToken).catch(() => {});
  };

  const handleOpenTotvsPortal = () => {
    window.open(
      "https://suporte.totvs.com/portal/p/10098/autoatendimento-interno",
      "totvs_login",
      "width=900,height=700,scrollbars=yes,resizable=yes"
    );
    setConnectStep(2);
  };

  const handleSubmitCookies = () => {
    if (!cookieInput.trim()) {
      toast.error("Cole os cookies antes de confirmar");
      return;
    }
    saveCookies.mutate({ cookies: cookieInput.trim() });
    setShowConnectDialog(false);
    setCookieInput("");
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

    setIsGenerating(true);
    setActiveTab("gerar");
    setProgress({ current: 0, total: selectedCodes.length });
    setLogs([]);
    setResults([]);
    setErrors([]);
    setStartTime(Date.now());
    abortRef.current = false;

    const allRecords: BillingRecord[] = [];
    const allErrors: { code: string; error: string }[] = [];

    for (let i = 0; i < selectedCodes.length; i++) {
      if (abortRef.current) break;

      const code = selectedCodes[i];
      try {
        const result = await generateSingle.mutateAsync({
          customerCode: code,
          dateFrom,
          dateTo,
        });

        if (result.expired) {
          toast.error("Sessão TOTVS expirada. Reconecte-se.");
          sessionStatus.refetch();
          break;
        }

        if (result.success) {
          allRecords.push(...(result.records as BillingRecord[]));
          setLogs((prev) => [
            { code, status: "success", recordCount: result.records.length },
            ...prev.slice(0, 49),
          ]);
        } else {
          allErrors.push({ code, error: result.error || "Erro" });
          setLogs((prev) => [
            { code, status: "error", message: result.error || "Erro" },
            ...prev.slice(0, 49),
          ]);
        }
      } catch (e: any) {
        allErrors.push({ code, error: e.message || "Erro" });
        setLogs((prev) => [
          { code, status: "error", message: e.message || "Erro" },
          ...prev.slice(0, 49),
        ]);
      }

      setProgress({ current: i + 1, total: selectedCodes.length });
      setResults([...allRecords]);
      setErrors([...allErrors]);

      // Rate limiting: wait 800ms between requests
      if (i < selectedCodes.length - 1 && !abortRef.current) {
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
    }

    setIsGenerating(false);
    if (!abortRef.current) {
      setActiveTab("resultados");
      toast.success(
        `Concluído! ${allRecords.length} registros de ${selectedCodes.length - allErrors.length} clientes`
      );
    }
  };

  const handleAbort = () => {
    abortRef.current = true;
    toast.info("Geração interrompida");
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
    // Filter by vencimento date range
    if (vencimentoFrom) {
      filtered = filtered.filter((r) => {
        if (!r.VENCTO) return false;
        // Normalize date: could be DD/MM/YYYY or YYYYMMDD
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
      "Cliente",
      "Nome",
      "Contrato",
      "Proposta",
      "Produto",
      "Descrição",
      "Qtd",
      "Vl Unit",
      "Vl Total",
      "Competência",
      "NF",
      "Emissão",
      "Vencimento",
      "Parcela",
      "Vl Líquido",
    ];
    const rows = filteredResults.map((r) =>
      [
        r.CLIEN_FATU,
        r.NOME_CLIEN,
        r.CONTRATO,
        r.PROPOSTA,
        r.PRODUTO,
        r.DESCPRO,
        r.QUANT,
        r.VAL_UNIT,
        r.VAL_TOTAL,
        r.COMPET,
        r.NF_ELETR,
        r.EMISSAO,
        r.VENCTO,
        r.PARCELA,
        r.VAL_LIQD,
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
      "CLIEN_FATU",
      "NOME_CLIEN",
      "CONTRATO",
      "PROPOSTA",
      "COND_PAGTO",
      "PRODUTO",
      "DESCPRO",
      "QUANT",
      "UN",
      "VAL_UNIT",
      "VAL_TOTAL",
      "PER_RATEIO",
      "QTD_RATEIO",
      "COMPET",
      "RPS",
      "NF_ELETR",
      "EMISSAO",
      "VENCTO",
      "PARCELA",
      "VAL_LIQD",
      "MENNOTA",
    ];
    const rows = filteredResults.map((r) =>
      headers.map((h) => {
        const val = (r as any)[h] || "";
        // Escape quotes and wrap in quotes if contains comma/quote/newline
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
      "CLIEN_FATU",
      "NOME_CLIEN",
      "CONTRATO",
      "PROPOSTA",
      "COND_PAGTO",
      "PRODUTO",
      "DESCPRO",
      "QUANT",
      "UN",
      "VAL_UNIT",
      "VAL_TOTAL",
      "PER_RATEIO",
      "QTD_RATEIO",
      "COMPET",
      "RPS",
      "NF_ELETR",
      "EMISSAO",
      "VENCTO",
      "PARCELA",
      "VAL_LIQD",
      "MENNOTA",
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

  // ========== Render ==========
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Ficha de Faturamento TOTVS</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Gere fichas de faturamento consolidadas para múltiplos clientes
          </p>
        </div>

        {/* Connection Status */}
        <div className="flex items-center gap-3">
          {sessionStatus.data?.connected ? (
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-green-600 border-green-200 bg-green-50 gap-1.5">
                <Wifi className="h-3 w-3" />
                Conectado
              </Badge>
              <Button variant="ghost" size="sm" onClick={() => disconnect.mutate()}>
                Desconectar
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-red-600 border-red-200 bg-red-50 gap-1.5">
                <WifiOff className="h-3 w-3" />
                Desconectado
              </Badge>
              <Button size="sm" onClick={handleOpenConnect}>
                <KeyRound className="h-3.5 w-3.5 mr-1.5" />
                Conectar ao TOTVS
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
                <h3 className="text-sm font-medium">Gerar Fichas</h3>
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
                    disabled={
                      !sessionStatus.data?.connected ||
                      selectedIds.size === 0 ||
                      !dateFrom ||
                      !dateTo
                    }
                  >
                    <Play className="h-3.5 w-3.5 mr-1.5" />
                    Gerar Fichas
                  </Button>
                )}
              </div>
            </div>

            {/* Progress */}
            {(isGenerating || progress.current > 0) && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium">
                    {progress.current} / {progress.total} clientes
                  </span>
                  <span className="text-muted-foreground">{timeEstimate}</span>
                </div>
                <Progress value={(progress.current / progress.total) * 100} />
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
            {logs.length > 0 && (
              <div className="max-h-[200px] overflow-y-auto border rounded-md p-2 bg-muted/30 space-y-0.5">
                {logs.map((log, i) => (
                  <div key={i} className="flex items-center gap-2 text-xs font-mono">
                    {log.status === "success" ? (
                      <CheckCircle2 className="h-3 w-3 text-green-600 shrink-0" />
                    ) : (
                      <XCircle className="h-3 w-3 text-red-600 shrink-0" />
                    )}
                    <span className="font-medium">{log.code}</span>
                    {log.status === "success" ? (
                      <span className="text-muted-foreground">
                        {log.recordCount} registros
                      </span>
                    ) : (
                      <span className="text-red-600">{log.message}</span>
                    )}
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
                  // Retry only failed ones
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

      {/* Connection Dialog */}
      <Dialog open={showConnectDialog} onOpenChange={setShowConnectDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5" />
              Conectar ao Portal TOTVS
            </DialogTitle>
            <DialogDescription>
              Escolha o método de conexão. A extensão Chrome é a forma mais simples.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Method 1: Extension */}
            <div className="space-y-3 p-4 rounded-md border border-primary bg-primary/5">
              <div className="flex items-center gap-2">
                <div className="flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold bg-primary text-primary-foreground">
                  1
                </div>
                <span className="text-sm font-bold">Via Extensão Chrome (recomendado)</span>
              </div>
              <div className="ml-8 space-y-3">
                <p className="text-xs text-muted-foreground">
                  Instale a extensão uma vez. Depois, basta abrir o portal TOTVS e clicar no botão azul "Enviar para Base Ativa".
                </p>
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-muted-foreground w-16">Passo 1:</span>
                    <a
                      href="/api/totvs-extension/download"
                      className="text-xs text-primary underline hover:no-underline"
                      onClick={(e) => {
                        e.preventDefault();
                        toast.info("Baixe o arquivo .zip e instale em chrome://extensions com Modo Desenvolvedor ativado.");
                        window.open("/api/totvs-extension/download", "_blank");
                      }}
                    >
                      Baixar extensão (.zip)
                    </a>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-muted-foreground w-16">Passo 2:</span>
                    <span className="text-xs text-muted-foreground">Descompacte e instale em <code className="px-1 py-0.5 bg-muted rounded">chrome://extensions</code> (Modo Desenvolvedor)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-muted-foreground w-16">Passo 3:</span>
                    <Button size="sm" variant="outline" className="h-7 text-xs" onClick={handleConfigureExtension}>
                      Configurar Token na Extensão
                    </Button>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-muted-foreground w-16">Passo 4:</span>
                    <span className="text-xs text-muted-foreground">Abra o portal TOTVS e clique no botão azul "Enviar para Base Ativa"</span>
                  </div>
                  <div className="flex items-center gap-2 ml-[4.5rem]">
                    <a
                      href="https://suporte.totvs.com/portal/p/10098/autoatendimento-interno"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-primary underline hover:text-primary/80"
                    >
                      Abrir Portal TOTVS →
                    </a>
                  </div>
                </div>
              </div>
            </div>

            {/* Method 2: Manual fallback */}
            <div className="space-y-2">
              <button
                onClick={() => setShowManualFallback(!showManualFallback)}
                className="text-xs text-muted-foreground hover:text-foreground underline"
              >
                {showManualFallback ? "Ocultar método manual" : "Método alternativo (manual)"}
              </button>
              {showManualFallback && (
                <div className="space-y-3 p-4 rounded-md border border-border">
                  <div className="flex items-center gap-2">
                    <div className="flex items-center justify-center w-6 h-6 rounded-md text-xs font-bold bg-muted text-muted-foreground">
                      2
                    </div>
                    <span className="text-sm font-medium">Colagem manual de cookies</span>
                  </div>
                  <div className="ml-8 space-y-2">
                    <ol className="text-xs text-muted-foreground list-decimal list-inside space-y-1">
                      <li>Abra o portal TOTVS (certifique-se de estar logado)</li>
                      <li>Pressione <kbd className="px-1 py-0.5 text-xs bg-muted rounded border">F12</kbd> → aba <strong>Network</strong></li>
                      <li>Clique em qualquer link no portal</li>
                      <li>Clique em uma requisição para <code className="text-xs">suporte.totvs.com</code></li>
                      <li><strong>Headers</strong> → <strong>Request Headers</strong> → <strong>Cookie</strong> → botão direito → Copy value</li>
                    </ol>
                    <Button
                      size="sm"
                      variant="outline"
                      className="mt-2"
                      onClick={handleOpenTotvsPortal}
                    >
                      <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
                      Abrir Portal TOTVS
                    </Button>
                    <Textarea
                      placeholder="Cole os cookies aqui (formato: nome=valor; nome2=valor2)"
                      className="text-xs font-mono min-h-[80px] mt-2"
                      value={cookieInput}
                      onChange={(e) => setCookieInput(e.target.value)}
                    />
                    <Button
                      size="sm"
                      onClick={handleSubmitCookies}
                      disabled={!cookieInput.trim() || saveCookies.isPending}
                      className="mt-2"
                    >
                      {saveCookies.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                      ) : (
                        <Wifi className="h-3.5 w-3.5 mr-1.5" />
                      )}
                      Conectar Manualmente
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowConnectDialog(false)}>
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
