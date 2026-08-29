import { useMemo, useState } from "react";
import { trpc } from "@/lib/trpc";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AlertTriangle, Ban, CalendarClock, CircleOff, Clock3, FileWarning, Gift, Loader2, PlayCircle, RotateCcw, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  matchesFaturamentoMatrixFilters,
  type MatrixSituationFilter,
} from "@shared/faturamentoMatrixFilters";

type Segment = "HUB" | "ERP";

const ACTIVE_BASE_KINDS = new Set(["active", "contracted_no_billing", "bonus", "bonus_notice", "exemption", "notice", "observation", "reactivated"]);

function formatCurrency(value: number) {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
  });
}

function cellStyle(kind: string) {
  switch (kind) {
    case "active": return "bg-emerald-50/70 dark:bg-emerald-950/25";
    case "before": return "bg-zinc-50 dark:bg-zinc-900/35 text-zinc-500 dark:text-zinc-400";
    case "contracted_no_billing": return "bg-indigo-50/90 dark:bg-indigo-950/35 text-indigo-900 dark:text-indigo-200 ring-1 ring-inset ring-indigo-200 dark:ring-indigo-800";
    case "bonus": return "bg-cyan-100/90 dark:bg-cyan-950/45 text-cyan-950 dark:text-cyan-100 ring-1 ring-inset ring-cyan-300 dark:ring-cyan-800";
    case "bonus_notice": return "bg-cyan-100/90 dark:bg-cyan-950/45 text-cyan-950 dark:text-cyan-100 ring-2 ring-inset ring-sky-500 dark:ring-sky-500";
    case "exemption": return "bg-amber-100/80 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200";
    case "notice": return "bg-sky-100/90 dark:bg-sky-950/40 text-sky-900 dark:text-sky-200";
    case "observation": return "bg-slate-100 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200";
    case "churn": return "bg-rose-100/90 dark:bg-rose-950/45 text-rose-900 dark:text-rose-200";
    case "residual": return "bg-orange-100 dark:bg-orange-950/45 text-orange-950 dark:text-orange-100 ring-1 ring-inset ring-orange-300 dark:ring-orange-800";
    case "reactivated": return "bg-violet-100/80 dark:bg-violet-950/40 text-violet-900 dark:text-violet-200";
    default: return "bg-muted/20 text-muted-foreground";
  }
}

function CellMarker({ kind }: { kind: string }) {
  if (kind === "residual") return <AlertTriangle className="h-3.5 w-3.5 shrink-0" />;
  if (kind === "before") return <CircleOff className="h-3.5 w-3.5 shrink-0" />;
  if (kind === "contracted_no_billing") return <FileWarning className="h-3.5 w-3.5 shrink-0" />;
  if (kind === "churn") return <Ban className="h-3.5 w-3.5 shrink-0" />;
  if (kind === "notice") return <Clock3 className="h-3.5 w-3.5 shrink-0" />;
  if (kind === "bonus") return <Gift className="h-3.5 w-3.5 shrink-0" />;
  if (kind === "bonus_notice") return <Gift className="h-3.5 w-3.5 shrink-0" />;
  if (kind === "reactivated") return <RotateCcw className="h-3.5 w-3.5 shrink-0" />;
  return null;
}

function MatrixCell({ cell }: { cell: any }) {
  const hasBilling = Number(cell.faturamento || 0) !== 0;
  const revenueOnly = !hasBilling && Number(cell.receita || 0) > 0;
  const compactLabel = cell.kind === "exemption"
    ? "Isenção"
    : cell.kind === "before"
      ? cell.label
    : cell.kind === "contracted_no_billing"
      ? "Faturamento não iniciado"
    : cell.kind === "bonus"
      ? "Bonificação"
    : cell.kind === "bonus_notice"
      ? "Bonificação + aviso"
    : cell.kind === "observation"
      ? "Observação"
      : cell.kind === "churn"
        ? "Churn"
        : cell.kind === "notice"
          ? "Aviso prévio"
          : cell.kind === "residual"
            ? "Residual"
            : cell.kind === "reactivated"
              ? "Reativado"
              : revenueOnly
                ? "Ativo via receita"
                : "—";

  return (
    <TableCell
      className={cn(
        "min-w-[148px] border-l px-2.5 py-2 align-top",
        cellStyle(cell.kind),
        cell.billingStarted && "bg-teal-100/90 text-teal-950 ring-2 ring-inset ring-teal-500 dark:bg-teal-950/45 dark:text-teal-100 dark:ring-teal-400",
        cell.futureBillingMonth && "ring-2 ring-inset ring-emerald-500 dark:ring-emerald-400",
      )}
      title={`${cell.label}. ${cell.reason}${cell.billingStarted ? " Primeiro mês com faturamento identificado no histórico exibido." : ""}${cell.futureBillingReason ? ` ${cell.futureBillingReason} Valor mensal previsto dos contratos: ${formatCurrency(Number(cell.futureBillingAmount || 0))}.` : ""}${cell.receita > 0 ? ` Receita contábil: ${formatCurrency(Number(cell.receita))}` : ""}`}
    >
      {hasBilling ? (
        <div className="space-y-1">
          <div className="text-right font-semibold tabular-nums text-[12px]">{formatCurrency(Number(cell.faturamento))}</div>
          {cell.billingStarted && (
            <div className="flex items-center justify-end gap-1 text-[10px] font-semibold text-teal-900 dark:text-teal-100">
              <PlayCircle className="h-3.5 w-3.5 shrink-0" />
              <span>Início faturamento</span>
            </div>
          )}
          {cell.kind !== "active" && (
            <div className="flex items-center justify-end gap-1 text-[10px] font-medium">
              <CellMarker kind={cell.kind} />
              <span>{compactLabel}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="flex min-h-9 flex-col items-center justify-center gap-1 text-center text-[10px] font-semibold leading-tight">
          <div className="flex items-center justify-center gap-1">
            <CellMarker kind={cell.kind} />
            <span>{compactLabel}</span>
          </div>
          {cell.futureBillingMonthLabel && (
            <div className="flex items-center justify-center gap-1 text-emerald-800 dark:text-emerald-200">
              <CalendarClock className="h-3.5 w-3.5 shrink-0" />
              <span>Cobrança em {cell.futureBillingMonthLabel}</span>
            </div>
          )}
        </div>
      )}
    </TableCell>
  );
}

export function FaturamentoActivityMatrix({ segment }: { segment: Segment }) {
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get("search") || "");
  const [situationFilter, setSituationFilter] = useState<MatrixSituationFilter>("all");
  const [activeMonth, setActiveMonth] = useState("all");
  const [cancelledMonth, setCancelledMonth] = useState("all");
  const [cancellationRequestMonth, setCancellationRequestMonth] = useState("all");
  const [contractedMonth, setContractedMonth] = useState("all");
  const [billingStartedMonth, setBillingStartedMonth] = useState("all");
  const matrix = trpc.totvs.monthlyActivityMatrix.useQuery(
    { segment },
    { staleTime: 5 * 60 * 1000 },
  );

  const rows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("pt-BR");
    return (matrix.data?.rows || []).filter((row: any) => {
      const matchesSearch = !term || [
        row.name,
        row.tenantId,
        ...(row.codes || []),
        ...(row.clientNames || []),
      ].some((value) => String(value || "").toLocaleLowerCase("pt-BR").includes(term));
      return matchesSearch && matchesFaturamentoMatrixFilters(row, {
        situation: situationFilter,
        activeMonth,
        cancelledMonth,
        cancellationRequestMonth,
        contractedMonth,
        billingStartedMonth,
      });
    });
  }, [activeMonth, billingStartedMonth, cancellationRequestMonth, cancelledMonth, contractedMonth, matrix.data?.rows, search, situationFilter]);

  const totals = useMemo(() => (matrix.data?.months || []).map((_: any, index: number) => ({
    faturamento: rows.reduce((sum: number, row: any) => sum + Number(row.cells[index]?.faturamento || 0), 0),
    base: rows.filter((row: any) => ACTIVE_BASE_KINDS.has(row.cells[index]?.kind)).length,
  })), [matrix.data?.months, rows]);

  const isHub = segment === "HUB";
  const monthCount = (matrix.data as any)?.months?.length || 0;
  const hasFilters = situationFilter !== "all" || activeMonth !== "all" || cancelledMonth !== "all" || cancellationRequestMonth !== "all" || contractedMonth !== "all" || billingStartedMonth !== "all";
  const clearFilters = () => {
    setSituationFilter("all");
    setActiveMonth("all");
    setCancelledMonth("all");
    setCancellationRequestMonth("all");
    setContractedMonth("all");
    setBillingStartedMonth("all");
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 lg:grid-cols-[minmax(280px,520px)_1fr] lg:items-end">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={isHub ? "Buscar organização, cliente, Código T ou tenant" : "Buscar cliente ou Código T"}
            className="pl-9"
          />
        </div>
        <p className="text-xs text-muted-foreground lg:text-right">
          {rows.length.toLocaleString("pt-BR")} {isHub ? "organizações" : "clientes"} · passe mouse sobre célula para ver critério
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        <Select value={situationFilter} onValueChange={(value) => setSituationFilter(value as MatrixSituationFilter)}>
          <SelectTrigger><SelectValue placeholder="Situação" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os clientes</SelectItem>
            <SelectItem value="residual">Clientes com cobrança residual</SelectItem>
            <SelectItem value="notice">Clientes em aviso prévio</SelectItem>
            <SelectItem value="active">Clientes ativos</SelectItem>
          </SelectContent>
        </Select>
        <Select value={activeMonth} onValueChange={setActiveMonth}>
          <SelectTrigger title={isHub ? "Mesma população do gráfico Analytics, incluindo GMV" : "Mesma população do gráfico Analytics"}><SelectValue placeholder="Ativo em" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Ativo em: todos</SelectItem>
            {(matrix.data?.months || []).map((month: any) => <SelectItem key={`active-${month.key}`} value={month.key}>Ativo em: {month.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={cancelledMonth} onValueChange={setCancelledMonth}>
          <SelectTrigger><SelectValue placeholder="Cancelados em" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Cancelados em: todos</SelectItem>
            {(matrix.data?.months || []).map((month: any) => <SelectItem key={`cancel-${month.key}`} value={month.key}>Cancelados em: {month.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={cancellationRequestMonth} onValueChange={setCancellationRequestMonth}>
          <SelectTrigger><SelectValue placeholder="Solicitação Cancelamento em" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Solicitação cancelamento: todas</SelectItem>
            {(matrix.data?.months || []).map((month: any) => <SelectItem key={`request-cancel-${month.key}`} value={month.key}>Solicitação cancelamento: {month.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={contractedMonth} onValueChange={setContractedMonth}>
          <SelectTrigger><SelectValue placeholder="Contratados em" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Contratados em: todos</SelectItem>
            {(matrix.data?.months || []).map((month: any) => <SelectItem key={`contract-${month.key}`} value={month.key}>Contratados em: {month.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={billingStartedMonth} onValueChange={setBillingStartedMonth}>
          <SelectTrigger><SelectValue placeholder="Início faturamento em" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Início faturamento em: todos</SelectItem>
            {(matrix.data?.months || []).map((month: any) => <SelectItem key={`billing-${month.key}`} value={month.key}>Início faturamento em: {month.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button type="button" variant="outline" onClick={clearFilters} disabled={!hasFilters} className="gap-2 justify-self-start">
          <X className="h-4 w-4" /> Limpar
        </Button>
      </div>

      <Card className="overflow-hidden border shadow-sm">
        <div className="max-h-[68vh] overflow-auto [scrollbar-gutter:stable] [&::-webkit-scrollbar]:h-3 [&::-webkit-scrollbar]:w-3 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-400 [&::-webkit-scrollbar-track]:bg-slate-100">
          <table className="w-max min-w-full caption-bottom border-separate border-spacing-0 text-sm">
            <TableHeader className="bg-background shadow-sm">
              <TableRow>
                {isHub ? (
                  <>
                    <TableHead className="sticky left-0 top-0 z-50 min-w-[280px] max-w-[280px] bg-background">Organização</TableHead>
                    <TableHead className="sticky left-[280px] top-0 z-50 min-w-[180px] max-w-[180px] border-r bg-background">Códigos T</TableHead>
                  </>
                ) : (
                  <>
                    <TableHead className="sticky left-0 top-0 z-50 min-w-[130px] max-w-[130px] bg-background">Código T</TableHead>
                    <TableHead className="sticky left-[130px] top-0 z-50 min-w-[280px] max-w-[280px] border-r bg-background">Cliente</TableHead>
                  </>
                )}
                {(matrix.data?.months || []).map((month: any) => (
                  <TableHead key={month.key} className="sticky top-0 z-40 min-w-[148px] border-l bg-background text-center">{month.label}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {matrix.isLoading && (
                <TableRow>
                  <TableCell colSpan={monthCount + 2} className="h-48 text-center">
                    <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" />
                    <p className="mt-2 text-sm text-muted-foreground">Calculando histórico mensal...</p>
                  </TableCell>
                </TableRow>
              )}
              {matrix.isError && (
                <TableRow>
                  <TableCell colSpan={monthCount + 2} className="h-32 text-center text-sm text-destructive">
                    Não foi possível carregar matriz mensal.
                  </TableCell>
                </TableRow>
              )}
              {!matrix.isLoading && !matrix.isError && rows.map((row: any) => (
                <TableRow key={row.id} className="group">
                  {isHub ? (
                    <>
                      <TableCell className="sticky left-0 z-10 max-w-[280px] bg-background font-medium group-hover:bg-muted/40">
                        <div className="truncate" title={row.name}>{row.name}</div>
                        <div className="mt-0.5 text-[10px] font-normal text-muted-foreground">Tenant {row.tenantId || "—"}</div>
                        {activeMonth !== "all" && row.gmvActiveMonths?.includes(activeMonth) && !row.analyticsActiveMonthsWithoutGmv?.includes(activeMonth) && (
                          <Badge variant="outline" className="mt-1 border-violet-300 bg-violet-50 px-1.5 py-0 text-[9px] text-violet-800">Ativo via GMV</Badge>
                        )}
                      </TableCell>
                      <TableCell className="sticky left-[280px] z-10 max-w-[180px] border-r bg-background font-mono text-[10px] group-hover:bg-muted/40">
                        <div className="line-clamp-2" title={row.codes.join("; ")}>{row.codes.join("; ")}</div>
                      </TableCell>
                    </>
                  ) : (
                    <>
                      <TableCell className="sticky left-0 z-10 max-w-[130px] bg-background font-mono text-xs group-hover:bg-muted/40">{row.codes[0]}</TableCell>
                      <TableCell className="sticky left-[130px] z-10 max-w-[280px] border-r bg-background font-medium group-hover:bg-muted/40">
                        <div className="truncate" title={row.name}>{row.name}</div>
                      </TableCell>
                    </>
                  )}
                  {row.cells.map((cell: any, index: number) => <MatrixCell key={`${row.id}-${index}`} cell={cell} />)}
                </TableRow>
              ))}
              {!matrix.isLoading && !matrix.isError && rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={monthCount + 2} className="h-32 text-center text-muted-foreground">
                    Nenhum registro encontrado.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
            {!matrix.isLoading && rows.length > 0 && (
              <TableFooter className="sticky bottom-0 z-30 bg-slate-950 text-white">
                <TableRow className="hover:bg-slate-950">
                  <TableCell className="sticky left-0 z-40 bg-slate-950 font-semibold" colSpan={2}>Totais filtrados</TableCell>
                  {totals.map((total, index) => (
                    <TableCell key={matrix.data?.months[index]?.key} className="border-l bg-slate-950 px-2 text-right text-white">
                      <div className="font-semibold tabular-nums text-[12px]">{formatCurrency(total.faturamento)}</div>
                      <div className="mt-0.5 text-[10px] text-slate-300">
                        {total.base.toLocaleString("pt-BR")} {isHub ? "orgs na base" : "clientes na base"}
                      </div>
                    </TableCell>
                  ))}
                </TableRow>
              </TableFooter>
            )}
          </table>
        </div>
      </Card>

      <div className="flex flex-wrap gap-2 text-[11px]">
        <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-emerald-800">Ativo</Badge>
        <Badge variant="outline" className="border-zinc-300 bg-zinc-50 text-zinc-700"><CircleOff className="mr-1 h-3 w-3" />Ainda não contratado</Badge>
        <Badge variant="outline" className="border-indigo-300 bg-indigo-50 text-indigo-900"><FileWarning className="mr-1 h-3 w-3" />Faturamento não iniciado</Badge>
        <Badge variant="outline" className="border-teal-400 bg-teal-100 text-teal-900"><PlayCircle className="mr-1 h-3 w-3" />Início do faturamento</Badge>
        <Badge variant="outline" className="border-emerald-400 bg-emerald-50 text-emerald-900"><CalendarClock className="mr-1 h-3 w-3" />Cobrança futura no último mês</Badge>
        <Badge variant="outline" className="border-cyan-300 bg-cyan-100 text-cyan-900"><Gift className="mr-1 h-3 w-3" />Bonificação programada</Badge>
        <Badge variant="outline" className="border-sky-500 bg-cyan-100 text-cyan-950"><Gift className="mr-1 h-3 w-3" />Bonificação + aviso prévio</Badge>
        <Badge variant="outline" className="border-amber-300 bg-amber-100 text-amber-900">Isenção ≤ 3 meses</Badge>
        <Badge variant="outline" className="border-sky-300 bg-sky-100 text-sky-900"><Clock3 className="mr-1 h-3 w-3" />Aviso prévio</Badge>
        <Badge variant="outline" className="border-slate-300 bg-slate-100 text-slate-800">Em observação</Badge>
        <Badge variant="outline" className="border-rose-300 bg-rose-100 text-rose-900"><Ban className="mr-1 h-3 w-3" />Churn</Badge>
        <Badge variant="outline" className="border-orange-300 bg-orange-100 text-orange-900"><AlertTriangle className="mr-1 h-3 w-3" />Faturamento residual pós-churn</Badge>
        <Badge variant="outline" className="border-violet-300 bg-violet-100 text-violet-900"><RotateCcw className="mr-1 h-3 w-3" />Reativado</Badge>
      </div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Atividade = faturamento ou receita contábil. “Ativo em” usa exatamente a população dos gráficos Analytics; no HUB, inclui organizações com GMV no mês. Célula exibe somente faturamento. "Ainda não contratado" indica mês anterior à assinatura do contrato-pai; "Faturamento não iniciado" indica contrato vigente antes da primeira cobrança. Bonificação só é destacada quando não existe faturamento no mês. Primeiro faturamento do histórico exibido recebe marcação própria. No último mês, a matriz destaca cobranças futuras identificadas por primeiro vencimento, fim de bonificação ou contratação recente. Contrato-pai antecipa churn após cancelamento + fim do aviso.
      </p>
    </div>
  );
}
