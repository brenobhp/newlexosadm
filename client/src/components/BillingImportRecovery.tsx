import { useEffect, useMemo, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { useCanExport } from "@/hooks/useCanExport";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  BillingImportClient,
  BillingImportOverview,
} from "@shared/billingImport";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Copy,
  Loader2,
  Play,
  Search,
  WifiOff,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

type ClientFilter = "attention" | "pending" | "error" | "all";
export const BILLING_DETAILS_TIMEOUT_MS = 20_000;

function formatDate(value: string) {
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(value || "");
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value || "—";
}

function statusMeta(status: string) {
  switch (status) {
    case "running":
      return {
        label: "Em andamento",
        className: "text-blue-700 border-blue-200 bg-blue-50",
      };
    case "paused":
      return {
        label: "Pausada",
        className: "text-amber-700 border-amber-200 bg-amber-50",
      };
    case "completed_with_errors":
      return {
        label: "Concluída com falhas",
        className: "text-amber-700 border-amber-200 bg-amber-50",
      };
    case "completed":
      return {
        label: "Concluída",
        className: "text-green-700 border-green-200 bg-green-50",
      };
    case "stopped":
      return {
        label: "Interrompida",
        className: "text-slate-700 border-slate-200 bg-slate-50",
      };
    default:
      return {
        label: status || "Desconhecido",
        className: "text-muted-foreground",
      };
  }
}

function clientStatusMeta(client: BillingImportClient) {
  if (client.status === "pending")
    return {
      label: "Pendente",
      className: "text-amber-700 border-amber-200 bg-amber-50",
    };
  if (client.status === "error")
    return {
      label: "Falha",
      className: "text-red-700 border-red-200 bg-red-50",
    };
  if (client.recordCount === 0)
    return {
      label: "Sem faturamento",
      className: "text-slate-700 border-slate-200 bg-slate-50",
    };
  return {
    label: "Confirmado",
    className: "text-green-700 border-green-200 bg-green-50",
  };
}

export interface BillingImportRecoveryProps {
  jobId: string;
  isGenerating: boolean;
  onRequestResume: (jobId: string, mode: "unfinished" | "errors") => void;
  resumePreparing: boolean;
  resumeBusy: boolean;
  connectionReady: boolean;
  connectionMessage: string;
  onVerifyConnection: () => void;
  onClose: () => void;
}

export function BillingImportRecovery({
  jobId,
  isGenerating,
  onRequestResume,
  resumePreparing,
  resumeBusy,
  connectionReady,
  connectionMessage,
  onVerifyConnection,
  onClose,
}: BillingImportRecoveryProps) {
  const canExport = useCanExport();
  const utils = trpc.useUtils();
  const [filter, setFilter] = useState<ClientFilter>("attention");
  const [search, setSearch] = useState("");
  const [loadTimedOut, setLoadTimedOut] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { setLoadTimedOut(false); setFilter("attention"); setSearch(""); }, [jobId]);

  const overviewQuery = trpc.totvs.importOverview.useQuery(
    { jobId },
    {
      enabled: Boolean(jobId) && !loadTimedOut,
      retry: false,
      trpc: { abortOnUnmount: true },
      refetchInterval: (query: {
        state?: { data?: BillingImportOverview | null; error?: unknown };
      }) => (!loadTimedOut && !query.state?.error && query.state?.data?.jobId === jobId && query.state.data.status === "running" ? 2000 : false),
      refetchIntervalInBackground: false,
    }
  );
  const overview = overviewQuery.data?.jobId === jobId ? overviewQuery.data : undefined;
  useEffect(() => {
    if (overview || !overviewQuery.isFetching || loadTimedOut) return;
    const timer = setTimeout(() => {
      setLoadTimedOut(true);
      void utils.totvs.importOverview.cancel({ jobId });
    }, BILLING_DETAILS_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [jobId, overview, overviewQuery.isFetching, loadTimedOut, loadAttempt, utils]);

  const retryDetails = async () => {
    await utils.totvs.importOverview.cancel({ jobId });
    if (!mounted.current) return;
    setLoadTimedOut(false);
    setLoadAttempt(attempt => attempt + 1);
    void overviewQuery.refetch();
  };
  const closeBlocked = isGenerating || resumeBusy || resumePreparing;
  const closeDetails = () => { if (!closeBlocked) onClose(); };
  const queryFailed = Boolean(overviewQuery.isError || loadTimedOut);
  const errorCode = overviewQuery.error?.data?.code;
  const detailsError = loadTimedOut
    ? "A consulta de detalhes demorou mais de 20 segundos. Isso não significa que uma importação esteja em execução."
    : errorCode === "NOT_FOUND"
      ? "Esta importação não foi localizada. O vínculo salvo nesta aba pode ser antigo."
      : errorCode === "FORBIDDEN" || errorCode === "UNAUTHORIZED"
        ? "Não foi possível acessar estes detalhes com a sessão atual do ADM."
        : "Não foi possível carregar os detalhes da importação. Verifique a conexão com o ADM e tente novamente.";

  const filteredClients = useMemo(() => {
    if (!overview) return [];
    const needle = search.trim().toLocaleLowerCase("pt-BR");
    return overview.clients.filter(client => {
      const matchesFilter =
        filter === "all" ||
        (filter === "attention" &&
          (client.status === "pending" || client.status === "error")) ||
        client.status === filter;
      const matchesSearch =
        !needle ||
        client.code.toLocaleLowerCase("pt-BR").includes(needle) ||
        (client.name || "").toLocaleLowerCase("pt-BR").includes(needle);
      return matchesFilter && matchesSearch;
    });
  }, [filter, overview, search]);

  const isRunning = overview?.status === "running";
  const canStartResume = Boolean(
    overview?.canResume && (!isRunning || overview.stale)
  );
  const unfinishedEligible =
    (overview?.pendingCount || 0) + (overview?.errorCount || 0);
  const errorEligible = overview?.errorCount || 0;
  const resumeBlocked =
    !connectionReady ||
    !canStartResume ||
    (isGenerating && !overview?.stale) ||
    resumeBusy || resumePreparing || queryFailed || overviewQuery.isFetching;

  const copyVisibleCodes = async () => {
    const content = [
      "CÓDIGO\tERRO",
      ...filteredClients.map(client => `${client.code}\t${(client.error || "").replace(/[\t\r\n]+/g, " ")}`),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(content);
      toast.success(`${filteredClients.length} códigos copiados`);
    } catch {
      toast.error("Não foi possível copiar os códigos.");
    }
  };

  const requestResume = (mode: "unfinished" | "errors") => {
    if (!connectionReady) {
      onVerifyConnection();
      return;
    }
    if (!overview || resumeBlocked) return;
    onRequestResume(overview.jobId, mode);
  };

  if (!overview) {
    const loading = overviewQuery.isFetching && !queryFailed;
    return (
      <Card className="p-4 space-y-3 text-sm">
        <div className="flex items-center gap-2" role={queryFailed ? "alert" : "status"}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />}
          <span>{loading ? "Carregando detalhes da importação..." : queryFailed ? detailsError : "Detalhes por cliente indisponíveis para esta importação."}</span>
        </div>
        <p className="text-xs text-muted-foreground">A consulta não inicia nem repete a coleta. Histórico e registros salvos permanecem preservados.</p>
        <div className="flex flex-wrap gap-2">
          {!loading && <Button variant="outline" size="sm" onClick={() => { void retryDetails(); }}>Tentar novamente</Button>}
          <Button variant="outline" size="sm" onClick={closeDetails} disabled={closeBlocked}>Fechar detalhes</Button>
        </div>
      </Card>
    );
  }

  const status = statusMeta(overview.status);
  const explainResume = !overview.resumable
    ? "Importação antiga sem seleção completa: não é possível identificar todos os pendentes com segurança. A retomada seletiva vale para importações iniciadas com a nova extensão."
    : unfinishedEligible === 0
      ? "Todos os clientes foram confirmados; não há pendências para retomar."
    : !overview.canResume
      ? "Você não tem permissão para retomar esta importação."
      : isRunning && !overview.stale
        ? "A importação ainda está ativa. Retomada manual fica disponível se ela ficar sem atualização."
        : null;

  return (
    <Card className="p-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-medium">Detalhes da importação</h3>
            <Badge variant="outline" className={status.className}>
              {status.label}
            </Badge>
            {overview.stale && (
              <Badge
                variant="outline"
                className="text-amber-700 border-amber-200 bg-amber-50"
              >
                Sem atualização
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Período: {formatDate(overview.dateFrom)} a{" "}
            {formatDate(overview.dateTo)} · Fallback NF Consulta:{" "}
            {overview.useFallback ? "ativado" : "desativado"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canExport && (
            <Button
              variant="outline"
              size="sm"
              onClick={copyVisibleCodes}
              disabled={filteredClients.length === 0}
            >
              <Copy className="h-3.5 w-3.5 mr-1.5" />
              Copiar códigos
            </Button>
          )}
          {!connectionReady && overview.canResume && (
            <Button variant="outline" size="sm" onClick={onVerifyConnection}>
              Verificar conexão
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={closeDetails} disabled={closeBlocked}>Fechar detalhes</Button>
        </div>
      </div>

      {queryFailed && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
          <p>Não foi possível atualizar os detalhes. Exibindo a última consulta confirmada; retomada bloqueada até atualizar.</p>
          <Button variant="outline" size="sm" onClick={() => { void retryDetails(); }}>Tentar novamente</Button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-md border bg-green-50/60 px-3 py-2">
          <div className="text-xs text-muted-foreground">Confirmados</div>
          <div className="text-lg font-semibold tabular-nums text-green-700">
            {overview.successCount}
          </div>
        </div>
        <div className="rounded-md border bg-amber-50/60 px-3 py-2">
          <div className="text-xs text-muted-foreground">Pendentes</div>
          <div className="text-lg font-semibold tabular-nums text-amber-700">
            {overview.pendingCount}
          </div>
        </div>
        <div className="rounded-md border bg-red-50/60 px-3 py-2">
          <div className="text-xs text-muted-foreground">Falhas</div>
          <div className="text-lg font-semibold tabular-nums text-red-700">
            {overview.errorCount}
          </div>
        </div>
        <div className="rounded-md border px-3 py-2">
          <div className="text-xs text-muted-foreground">Registros salvos</div>
          <div className="text-lg font-semibold tabular-nums">
            {overview.totalRecords}
          </div>
        </div>
      </div>

      {(overview.stale || overview.status === "paused") && (
        <div className="flex gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            {overview.reason || "Coleta pausada ou sem atualização."} Computador
            desligado pausa coleta; clientes já confirmados permanecem seguros.
            Reabra Chrome, faça login no TOTVS e retome.
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-muted/20 p-3">
        <div className="space-y-0.5">
          <div className="text-sm font-medium">Retomada seletiva</div>
          <p className="text-xs text-muted-foreground">
            Período e fallback são preservados. Nova execução substitui worker
            antigo quando a importação estiver sem atualização.
          </p>
          {explainResume && (
            <p className="text-xs text-muted-foreground">{explainResume}</p>
          )}
          {!connectionReady && <p className="text-xs text-amber-700">{connectionMessage}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() => requestResume("unfinished")}
            disabled={resumeBlocked || unfinishedEligible === 0}
          >
            {resumePreparing ? (
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5 mr-1.5" />
            )}
            Retomar pendentes e falhos ({unfinishedEligible})
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => requestResume("errors")}
            disabled={resumeBlocked || errorEligible === 0}
          >
            Repetir somente erros ({errorEligible})
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={event => setSearch(event.target.value)}
            className="h-8 pl-8 text-xs"
            placeholder="Buscar por nome ou código"
          />
        </div>
        <Select
          value={filter}
          onValueChange={value => setFilter(value as ClientFilter)}
        >
          <SelectTrigger className="h-8 w-[190px] text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="attention">Pendentes + falhas</SelectItem>
            <SelectItem value="pending">Somente pendentes</SelectItem>
            <SelectItem value="error">Somente falhas</SelectItem>
            <SelectItem value="all">Todos os clientes</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="max-h-[340px] overflow-auto rounded-md border">
        <Table>
          <TableHeader className="sticky top-0 z-10 bg-background">
            <TableRow>
              <TableHead className="text-xs">Código</TableHead>
              <TableHead className="text-xs">Cliente</TableHead>
              <TableHead className="text-xs">Status</TableHead>
              <TableHead className="text-right text-xs">Registros</TableHead>
              <TableHead className="text-xs">Erro</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredClients.map(client => {
              const clientStatus = clientStatusMeta(client);
              return (
                <TableRow key={client.code} className="text-xs">
                  <TableCell className="font-mono font-medium">
                    {client.code}
                  </TableCell>
                  <TableCell className="max-w-[220px] truncate">
                    {client.name || "—"}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant="outline"
                      className={`text-[10px] ${clientStatus.className}`}
                    >
                      {clientStatus.label}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {client.recordCount}
                  </TableCell>
                  <TableCell className="max-w-[360px] text-red-700">
                    {client.error || "—"}
                  </TableCell>
                </TableRow>
              );
            })}
            {filteredClients.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="py-8 text-center text-xs text-muted-foreground"
                >
                  Nenhum cliente neste filtro.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {overview.status === "completed_with_errors" && (
        <div className="flex items-center gap-2 text-xs text-amber-700">
          <AlertTriangle className="h-4 w-4" />
          Conclusão parcial: revise falhas antes de considerar a coleta
          finalizada.
        </div>
      )}
      {overview.status === "completed" && overview.errorCount === 0 && (
        <div className="flex items-center gap-2 text-xs text-green-700">
          <CheckCircle2 className="h-4 w-4" />
          Coleta concluída. Clientes sem registros foram confirmados como sem
          faturamento no período.
        </div>
      )}
      {overview.status === "running" && (
        <div className="flex items-center gap-2 text-xs text-blue-700">
          <Clock3 className="h-4 w-4" />
          Acompanhando atualizações a cada 2 segundos.
        </div>
      )}
      {overview.status === "stopped" && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <XCircle className="h-4 w-4" />
          Importação interrompida. Registros já confirmados permanecem seguros.
        </div>
      )}
    </Card>
  );
}
