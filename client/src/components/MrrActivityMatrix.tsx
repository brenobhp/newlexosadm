import { useMemo, useState } from "react";
import { trpc } from "@/lib/trpc";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AlertTriangle, Ban, CircleOff, Clock3, Copy, FileWarning, Gift, Loader2, PlayCircle, RotateCcw, Search, TrendingUp, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { matchesMrrMatrixFilters, type MrrMatrixChannel } from "@shared/mrrMatrixFilters";
import { buildMrrMatrixClipboardText } from "@shared/mrrMatrixClipboard";
import { useCanExport } from "@/hooks/useCanExport";
import { toast } from "sonner";

type Segment = "HUB" | "ERP";

function formatCurrency(value: number) {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2 });
}

function cellStyle(kind: string) {
  switch (kind) {
    case "active": return "bg-emerald-50/70 dark:bg-emerald-950/25";
    case "before": return "bg-zinc-50 text-zinc-500 dark:bg-zinc-900/35 dark:text-zinc-400";
    case "contracted_no_billing": return "bg-indigo-50/90 text-indigo-900 dark:bg-indigo-950/35 dark:text-indigo-200";
    case "bonus": return "bg-cyan-100/90 text-cyan-950 dark:bg-cyan-950/45 dark:text-cyan-100";
    case "bonus_notice": return "bg-cyan-100/90 text-cyan-950 ring-2 ring-inset ring-sky-500 dark:bg-cyan-950/45 dark:text-cyan-100";
    case "exemption": return "bg-amber-100/80 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200";
    case "notice": return "bg-sky-100/90 text-sky-900 dark:bg-sky-950/40 dark:text-sky-200";
    case "churn": return "bg-rose-100/90 text-rose-900 dark:bg-rose-950/45 dark:text-rose-200";
    case "residual": return "bg-orange-100 text-orange-950 dark:bg-orange-950/45 dark:text-orange-100";
    case "reactivated": return "bg-violet-100/80 text-violet-900 dark:bg-violet-950/40 dark:text-violet-200";
    case "observation": return "bg-slate-100 text-slate-700 dark:bg-slate-800/70 dark:text-slate-200";
    default: return "bg-muted/20 text-muted-foreground";
  }
}

function Marker({ kind }: { kind: string }) {
  if (kind === "residual") return <AlertTriangle className="h-3.5 w-3.5" />;
  if (kind === "before") return <CircleOff className="h-3.5 w-3.5" />;
  if (kind === "contracted_no_billing") return <FileWarning className="h-3.5 w-3.5" />;
  if (kind === "churn") return <Ban className="h-3.5 w-3.5" />;
  if (kind === "notice") return <Clock3 className="h-3.5 w-3.5" />;
  if (kind === "bonus" || kind === "bonus_notice") return <Gift className="h-3.5 w-3.5" />;
  if (kind === "reactivated") return <RotateCcw className="h-3.5 w-3.5" />;
  return null;
}

function sourceLabel(source: string) {
  if (source === "billing") return "Faturamento do mês";
  if (source === "prior_billing") return "Último faturamento anterior";
  if (source === "contract") return "Valor contratual";
  return "Sem MRR";
}

function MrrCell({ cell }: { cell: any }) {
  const mrr = Number(cell.mrr || 0);
  const hasMrr = mrr > 0;
  const labels: string[] = [];
  if (cell.nmrr) labels.push("NMRR");
  if (cell.kind === "bonus") labels.push("Bonificação");
  if (cell.kind === "bonus_notice") labels.push("Bonificação + aviso");
  if (cell.kind === "exemption") labels.push("Isenção");
  if (cell.kind === "notice") labels.push("Aviso prévio");
  if (cell.kind === "reactivated") labels.push("Reativado");
  if (cell.kind === "contracted_no_billing") labels.push("Faturamento não iniciado");
  if (cell.mrrWithoutBilling) labels.push("MRR sem faturamento");

  return (
    <TableCell
      className={cn(
        "min-w-[150px] border-l px-2.5 py-2 align-top",
        cellStyle(cell.kind),
        cell.nmrr && "ring-2 ring-inset ring-teal-500",
        cell.mrrWithoutBilling && "outline outline-1 -outline-offset-2 outline-amber-500",
      )}
      title={`${cell.label}. ${cell.reason} MRR: ${formatCurrency(mrr)}. Base: ${sourceLabel(cell.mrrSource)}.${cell.mrrWithoutBilling ? " Não houve faturamento nesta competência." : ""}`}
    >
      {cell.kind === "residual" ? (
        <div className="flex min-h-10 items-center justify-center gap-1 text-center text-[10px] font-semibold"><Marker kind="residual" />Residual sem MRR</div>
      ) : cell.kind === "churn" ? (
        <div className="flex min-h-10 items-center justify-center gap-1 text-center text-[10px] font-semibold"><Marker kind="churn" />Churn</div>
      ) : hasMrr ? (
        <div className="space-y-1">
          <div className="text-right text-[12px] font-semibold tabular-nums">{formatCurrency(mrr)}</div>
          {labels.map((label) => (
            <div key={label} className="flex items-center justify-end gap-1 text-[10px] font-medium">
              {label === "NMRR" ? <TrendingUp className="h-3.5 w-3.5" /> : label === "MRR sem faturamento" ? <FileWarning className="h-3.5 w-3.5" /> : <Marker kind={cell.kind} />}
              <span>{label}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex min-h-10 items-center justify-center gap-1 text-center text-[10px] font-semibold">
          <Marker kind={cell.kind} />
          <span>{cell.kind === "before" ? "Ainda não contratado" : cell.kind === "observation" ? "Observação" : "—"}</span>
        </div>
      )}
    </TableCell>
  );
}

export function MrrActivityMatrix({ segment }: { segment: Segment }) {
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get("search") || "");
  const [channel, setChannel] = useState<MrrMatrixChannel>("ALL");
  const [activeMonth, setActiveMonth] = useState("all");
  const [nmrrMonth, setNmrrMonth] = useState("all");
  const [churnMonth, setChurnMonth] = useState("all");
  const [mrrWithoutBillingMonth, setMrrWithoutBillingMonth] = useState("all");
  const [noticeStartMonth, setNoticeStartMonth] = useState("all");
  const matrix = trpc.totvs.monthlyMrrMatrix.useQuery({ segment }, { staleTime: 5 * 60 * 1000 });
  const canExport = useCanExport();

  const rows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("pt-BR");
    return (matrix.data?.rows || []).filter((row: any) => {
      const matchesSearch = !term || [row.name, row.tenantId, ...(row.codes || []), ...(row.clientNames || [])]
        .some((value) => String(value || "").toLocaleLowerCase("pt-BR").includes(term));
      return matchesSearch && matchesMrrMatrixFilters(row, { channel, activeMonth, nmrrMonth, churnMonth, mrrWithoutBillingMonth, noticeStartMonth });
    });
  }, [activeMonth, channel, churnMonth, matrix.data?.rows, mrrWithoutBillingMonth, nmrrMonth, noticeStartMonth, search]);

  const totals = useMemo(() => (matrix.data?.months || []).map((_: any, index: number) => ({
    mrr: rows.reduce((sum: number, row: any) => sum + Number(row.cells[index]?.mrr || 0), 0),
    base: rows.filter((row: any) => Number(row.cells[index]?.mrr || 0) > 0).length,
  })), [matrix.data?.months, rows]);

  const isHub = segment === "HUB";
  const monthCount = matrix.data?.months.length || 0;
  const hasFilters = channel !== "ALL" || activeMonth !== "all" || nmrrMonth !== "all" || churnMonth !== "all" || mrrWithoutBillingMonth !== "all" || noticeStartMonth !== "all";
  const activeMonthLabel = matrix.data?.months.find((month: any) => month.key === activeMonth)?.label;
  const clearFilters = () => {
    setChannel("ALL");
    setActiveMonth("all"); setNmrrMonth("all"); setChurnMonth("all"); setMrrWithoutBillingMonth("all");
    setNoticeStartMonth("all");
  };

  const copyToClipboard = async () => {
    try {
      await navigator.clipboard.writeText(buildMrrMatrixClipboardText(segment, matrix.data?.months || [], rows));
      const noun = rows.length === 1 ? (isHub ? "organização copiada" : "cliente copiado") : (isHub ? "organizações copiadas" : "clientes copiados");
      toast.success(`${rows.length.toLocaleString("pt-BR")} ${noun}. Cole no Google Sheets com Ctrl+V.`);
    } catch (err) {
      toast.error("Não foi possível copiar os dados", { duration: 10000 });
      console.error(err);
    }
  };

  const monthSelect = (value: string, setValue: (value: string) => void, label: string, prefix: string) => (
    <Select value={value} onValueChange={setValue}>
      <SelectTrigger aria-label={label}><SelectValue placeholder={label} /></SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{label}: todos</SelectItem>
        {(matrix.data?.months || []).map((month: any) => <SelectItem key={`${prefix}-${month.key}`} value={month.key}>{label}: {month.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-3 lg:grid-cols-[minmax(280px,520px)_1fr] lg:items-end">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={isHub ? "Buscar organização, cliente ou Código T" : "Buscar cliente ou Código T"} className="pl-9" />
        </div>
        <p className="text-xs text-muted-foreground lg:text-right">
          {rows.length.toLocaleString("pt-BR")} {isHub ? "organizações" : "clientes"} {activeMonth !== "all" ? `ativos em ${activeMonthLabel || activeMonth}` : "na matriz"}{channel !== "ALL" ? ` · Canal: ${channel === "AR" ? "AR" : "Inbound"}` : ""} · passe mouse sobre célula para ver base do MRR
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-[repeat(6,minmax(0,1fr))_auto]">
        <Select value={channel} onValueChange={value => setChannel(value as MrrMatrixChannel)}>
          <SelectTrigger aria-label="Canal"><SelectValue placeholder="Canal" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Canal: todos</SelectItem>
            <SelectItem value="AR">Canal: AR</SelectItem>
            <SelectItem value="INBOUND">Canal: Inbound</SelectItem>
          </SelectContent>
        </Select>
        {monthSelect(activeMonth, setActiveMonth, "Ativo em", "active")}
        {monthSelect(nmrrMonth, setNmrrMonth, "NMRR em", "nmrr")}
        {monthSelect(churnMonth, setChurnMonth, "Churn em", "churn")}
        {monthSelect(noticeStartMonth, setNoticeStartMonth, "Aviso prévio em", "notice-start")}
        {monthSelect(mrrWithoutBillingMonth, setMrrWithoutBillingMonth, "MRR sem faturamento em", "no-billing")}
        <div className="flex gap-2 justify-self-start">
          <Button type="button" variant="outline" onClick={clearFilters} disabled={!hasFilters} className="gap-2"><X className="h-4 w-4" />Limpar</Button>
          {canExport && <Button type="button" variant="outline" onClick={copyToClipboard} disabled={matrix.isLoading || matrix.isError || rows.length === 0} className="gap-2" title="Copia as linhas exibidas, com busca e filtros, para colar no Google Sheets"><Copy className="h-4 w-4" />Copiar</Button>}
        </div>
      </div>

      <Card className="overflow-hidden border shadow-sm">
        <div className="max-h-[68vh] overflow-auto [scrollbar-gutter:stable] [&::-webkit-scrollbar]:h-3 [&::-webkit-scrollbar]:w-3 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-400 [&::-webkit-scrollbar-track]:bg-slate-100">
          <table className="w-max min-w-full caption-bottom border-separate border-spacing-0 text-sm">
            <TableHeader className="bg-background shadow-sm"><TableRow>
              {isHub ? <><TableHead className="sticky left-0 top-0 z-50 min-w-[280px] max-w-[280px] bg-background">Organização</TableHead><TableHead className="sticky left-[280px] top-0 z-50 min-w-[180px] max-w-[180px] border-r bg-background">Códigos T</TableHead></> : <><TableHead className="sticky left-0 top-0 z-50 min-w-[130px] max-w-[130px] bg-background">Código T</TableHead><TableHead className="sticky left-[130px] top-0 z-50 min-w-[280px] max-w-[280px] border-r bg-background">Cliente</TableHead></>}
              {(matrix.data?.months || []).map((month: any) => <TableHead key={month.key} className="sticky top-0 z-40 min-w-[150px] border-l bg-background text-center">{month.label}</TableHead>)}
            </TableRow></TableHeader>
            <TableBody>
              {matrix.isLoading && <TableRow><TableCell colSpan={monthCount + 2} className="h-48 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" /><p className="mt-2 text-sm text-muted-foreground">Calculando MRR mensal...</p></TableCell></TableRow>}
              {matrix.isError && <TableRow><TableCell colSpan={monthCount + 2} className="h-32 text-center text-sm text-destructive">Não foi possível carregar matriz MRR.</TableCell></TableRow>}
              {!matrix.isLoading && !matrix.isError && rows.map((row: any) => <TableRow key={row.id} className="group">
                {isHub ? <><TableCell className="sticky left-0 z-10 max-w-[280px] bg-background font-medium group-hover:bg-muted/40"><div className="truncate" title={row.name}>{row.name}</div><div className="mt-0.5 text-[10px] font-normal text-muted-foreground">Tenant {row.tenantId || "—"}</div></TableCell><TableCell className="sticky left-[280px] z-10 max-w-[180px] border-r bg-background font-mono text-[10px] group-hover:bg-muted/40"><div className="line-clamp-2" title={row.codes.join("; ")}>{row.codes.join("; ")}</div></TableCell></> : <><TableCell className="sticky left-0 z-10 max-w-[130px] bg-background font-mono text-xs group-hover:bg-muted/40">{row.codes[0]}</TableCell><TableCell className="sticky left-[130px] z-10 max-w-[280px] border-r bg-background font-medium group-hover:bg-muted/40"><div className="truncate" title={row.name}>{row.name}</div></TableCell></>}
                {row.cells.map((cell: any, index: number) => <MrrCell key={`${row.id}-${index}`} cell={cell} />)}
              </TableRow>)}
              {!matrix.isLoading && !matrix.isError && rows.length === 0 && <TableRow><TableCell colSpan={monthCount + 2} className="h-32 text-center text-muted-foreground">Nenhum registro encontrado.</TableCell></TableRow>}
            </TableBody>
            {!matrix.isLoading && rows.length > 0 && <TableFooter className="sticky bottom-0 z-30 bg-slate-950 text-white"><TableRow className="hover:bg-slate-950"><TableCell className="sticky left-0 z-40 bg-slate-950 font-semibold" colSpan={2}>Totais filtrados</TableCell>{totals.map((total, index) => <TableCell key={matrix.data?.months[index]?.key} className="border-l bg-slate-950 px-2 text-right text-white"><div className="text-[12px] font-semibold tabular-nums">{formatCurrency(total.mrr)}</div><div className="mt-0.5 text-[10px] text-slate-300">{total.base} {isHub ? "orgs" : "clientes"} com MRR</div></TableCell>)}</TableRow></TableFooter>}
          </table>
        </div>
      </Card>

      <div className="flex flex-wrap gap-2 text-[11px]">
        <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-emerald-800">MRR faturado</Badge>
        <Badge variant="outline" className="border-teal-400 bg-teal-100 text-teal-900"><TrendingUp className="mr-1 h-3 w-3" />NMRR</Badge>
        <Badge variant="outline" className="border-amber-400 bg-amber-50 text-amber-900"><FileWarning className="mr-1 h-3 w-3" />MRR sem faturamento</Badge>
        <Badge variant="outline" className="border-cyan-300 bg-cyan-100 text-cyan-900"><Gift className="mr-1 h-3 w-3" />Bonificação</Badge>
        <Badge variant="outline" className="border-amber-300 bg-amber-100 text-amber-900">Isenção</Badge>
        <Badge variant="outline" className="border-sky-300 bg-sky-100 text-sky-900"><Clock3 className="mr-1 h-3 w-3" />Aviso prévio</Badge>
        <Badge variant="outline" className="border-rose-300 bg-rose-100 text-rose-900"><Ban className="mr-1 h-3 w-3" />Churn</Badge>
        <Badge variant="outline" className="border-orange-300 bg-orange-100 text-orange-900"><AlertTriangle className="mr-1 h-3 w-3" />Residual sem MRR</Badge>
        <Badge variant="outline" className="border-violet-300 bg-violet-100 text-violet-900"><RotateCcw className="mr-1 h-3 w-3" />Reativado</Badge>
      </div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">MRR prioriza faturamento do mês. Isenção intermediária preserva último faturamento anterior; sem histórico, usa valor contratual. Residual pós-churn nunca compõe MRR. Contorno amarelo identifica MRR sem faturamento na competência.</p>
      <p className="text-[11px] leading-relaxed text-muted-foreground"><strong>Canal</strong> combina com busca e filtros mensais; totais e <strong>Copiar</strong> consideram somente linhas exibidas. {isHub ? "Usa canal cadastrado na organização, com a mesma classificação do Analytics HUB." : "ERP permanece classificado como Inbound, conforme critério do Analytics ERP; selecionar AR não retorna clientes."}</p>
      <p className="text-[11px] leading-relaxed text-muted-foreground"><strong>Ativo em</strong> usa exatamente população do gráfico Analytics sem GMV. Sem selecionar mês, contador mostra universo completo da matriz, incluindo organizações com MRR contratual antes da primeira cobrança.</p>
      <p className="text-[11px] leading-relaxed text-muted-foreground"><strong>Quem aparece</strong>: {isHub ? "organizações" : "clientes"} com alguma atividade nos meses exibidos, seja MRR, faturamento, receita contábil{isHub ? ", GMV" : ""}, contrato vigente, aviso prévio, pedido de cancelamento ou churn. Contrato encerrado{isHub ? " ou GMV" : ""} de anos anteriores, sozinho, não coloca na lista.</p>
      <p className="text-[11px] leading-relaxed text-muted-foreground"><strong>Aviso prévio em</strong> filtra quem entrou em aviso prévio no mês selecionado, conforme início do aviso nos contratos-pai. Não inclui quem apenas permaneceu em aviso nesse mês. Bonificação não exclui o aviso; troca contínua de plano não conta como cancelamento.</p>
    </div>
  );
}
