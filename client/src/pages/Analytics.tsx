import { useMemo, useState, type ReactNode } from "react";
import { trpc } from "@/lib/trpc";
import { useCanExport } from "@/hooks/useCanExport";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { MultiSelect } from "@/components/MultiSelect";
import HubCancellationRequestsChart from "@/components/HubCancellationRequestsChart";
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
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
  PieChart,
  Pie,
  Legend,
  Area,
  AreaChart,
  LineChart,
  Line,
  ReferenceLine,
  ComposedChart,
  LabelList,
} from "recharts";
import { toast } from "sonner";
import { ClipboardCopy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import GmvOrganizacoes from "@/pages/GmvOrganizacoes";
import { summarizeHubPlanChurnAverages } from "../../../shared/hubPlanChurn";

const COLORS = [
  "#0066CC", "#00994D", "#CC6600", "#9933CC", "#CC3333",
  "#336699", "#669933", "#996633", "#663399", "#993366",
  "#0099CC", "#33CC33", "#FF9933", "#6633CC", "#CC3366",
];

function formatCurrency(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
}

function CustomTooltip({ active, payload, label }: any) {
  if (active && payload && payload.length) {
    return (
      <div className="bg-background border border-border rounded-lg p-3 shadow-lg">
        <p className="font-medium text-sm">{label || payload[0]?.name}</p>
        <p className="text-primary text-sm font-semibold">
          {formatCurrency(payload[0]?.value || 0)}
        </p>
      </div>
    );
  }
  return null;
}

function MultiLineTooltip({ active, payload, label }: any) {
  if (active && payload && payload.length) {
    return (
      <div className="bg-background border border-border rounded-lg p-3 shadow-lg">
        <p className="font-medium text-sm mb-1">{label}</p>
        {payload.map((entry: any, idx: number) => (
          <p key={idx} className="text-sm" style={{ color: entry.color }}>
            {entry.name}: {formatCurrency(entry.value || 0)}
          </p>
        ))}
      </div>
    );
  }
  return null;
}

type MonthlyMrrChurnPoint = {
  key: string;
  label: string;
  mrr: number;
  openingMrr: number;
  churnValue: number;
  churnPercent: number;
  churnCount: number;
};

type HubPlanChurnPoint = {
  key: string;
  label: string;
  plan: string;
  openingRevenue: number;
  churnRevenue: number;
  revenuePercent: number;
  openingLogos: number;
  churnLogos: number;
  logoPercent: number;
};

function HubPlanChurnChart({ data, loading, mode, onModeChange, hiddenPlans, onTogglePlan }: {
  data?: { plans: string[]; months: Array<{ key: string; label: string }>; points: HubPlanChurnPoint[] };
  loading: boolean;
  mode: "revenue" | "logo";
  onModeChange: (mode: "revenue" | "logo") => void;
  hiddenPlans: Set<string>;
  onTogglePlan: (plan: string) => void;
}) {
  const visiblePlans = (data?.plans || []).filter((plan) => !hiddenPlans.has(plan));
  const chartData = (data?.months || []).filter((month) => data?.points.some((point) => point.key === month.key)).map((month) => {
    const values: Record<string, { value: number; percent: number; opening: number }> = {};
    for (const point of data?.points.filter((item) => item.key === month.key) || []) {
      values[point.plan] = mode === "revenue"
        ? { value: point.churnRevenue, percent: point.revenuePercent, opening: point.openingRevenue }
        : { value: point.churnLogos, percent: point.logoPercent, opening: point.openingLogos };
    }
    const flattened: Record<string, unknown> = { label: month.label, values };
    for (const plan of data?.plans || []) {
      flattened[`${plan}__value`] = values[plan]?.value || 0;
      flattened[`${plan}__percent`] = values[plan]?.percent || 0;
    }
    return flattened;
  });

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <CardTitle className="text-base">Churn HUB por Plano</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Mesma classificação da matriz Organizações HUB; percentual sobre {mode === "revenue" ? "faturamento/MRR" : "organizações"} da base de abertura de cada plano.
            </p>
          </div>
          <Select value={mode} onValueChange={(value: "revenue" | "logo") => onModeChange(value)}>
            <SelectTrigger className="w-[210px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="revenue">Churn de receita</SelectItem>
              <SelectItem value="logo">Logo churn</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? <Skeleton className="h-[380px] w-full" /> : data?.plans.length ? (
          <>
            <div className="mb-4 flex flex-wrap gap-2">
              {data.plans.map((plan, index) => {
                const hidden = hiddenPlans.has(plan);
                return (
                  <button
                    key={plan}
                    type="button"
                    onClick={() => onTogglePlan(plan)}
                    className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs transition-colors ${hidden ? "border-border bg-muted/40 text-muted-foreground line-through" : "border-border bg-background text-foreground"}`}
                  >
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: hidden ? "#94a3b8" : COLORS[index % COLORS.length] }} />
                    {plan}
                  </button>
                );
              })}
            </div>
            {visiblePlans.length ? (
              <ResponsiveContainer width="100%" height={380}>
                <LineChart data={chartData} margin={{ top: 16, right: 20, left: 12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis yAxisId="value" tick={{ fontSize: 10 }} tickFormatter={(value) => mode === "revenue" ? formatCurrency(value) : Number(value).toLocaleString("pt-BR")} width={88} />
                  <YAxis yAxisId="percent" orientation="right" tick={{ fontSize: 10 }} tickFormatter={(value) => `${Number(value).toFixed(1)}%`} width={54} />
                  <Tooltip content={({ active, payload, label }: any) => {
                    if (!active || !payload?.length) return null;
                    const point = payload[0]?.payload as { values: Record<string, { value: number; percent: number; opening: number }> };
                    return (
                      <div className="max-w-[340px] rounded-lg border border-border bg-background p-3 shadow-lg">
                        <p className="mb-2 text-sm font-semibold">{label}</p>
                        {visiblePlans.map((plan) => {
                          const item = point.values[plan];
                          if (!item) return null;
                          const index = data.plans.indexOf(plan);
                          return (
                            <div key={plan} className="mb-1.5 text-xs last:mb-0">
                              <p className="font-medium" style={{ color: COLORS[index % COLORS.length] }}>{plan}</p>
                              <p>{mode === "revenue" ? formatCurrency(item.value) : `${item.value} organizações`} · {item.percent.toFixed(2)}%</p>
                              <p className="text-muted-foreground">Base: {mode === "revenue" ? formatCurrency(item.opening) : `${item.opening} organizações`}</p>
                            </div>
                          );
                        })}
                      </div>
                    );
                  }} />
                  {visiblePlans.flatMap((plan) => {
                    const index = data.plans.indexOf(plan);
                    const color = COLORS[index % COLORS.length];
                    return [
                      <Line key={`${plan}-percent`} yAxisId="percent" type="monotone" dataKey={`${plan}__percent`} name={`${plan} (%)`} stroke={color} strokeWidth={2.5} dot={{ r: 3 }} connectNulls />,
                      <Line key={`${plan}-value`} yAxisId="value" type="monotone" dataKey={`${plan}__value`} name={`${plan} (${mode === "revenue" ? "R$" : "orgs"})`} stroke={color} strokeWidth={1.5} strokeDasharray="5 4" dot={false} opacity={0.65} connectNulls />,
                    ];
                  })}
                </LineChart>
              </ResponsiveContainer>
            ) : <p className="py-16 text-center text-muted-foreground">Selecione ao menos um plano para visualizar.</p>}
          </>
        ) : <p className="py-8 text-center text-muted-foreground">Nenhum dado disponível</p>}
      </CardContent>
    </Card>
  );
}

function HubPlanChurnAverageChart({ data, loading, startKey, endKey, onStartChange, onEndChange }: {
  data?: { plans: string[]; months: Array<{ key: string; label: string }>; points: HubPlanChurnPoint[] };
  loading: boolean;
  startKey: string;
  endKey: string;
  onStartChange: (value: string) => void;
  onEndChange: (value: string) => void;
}) {
  const averages = useMemo(
    () => data && startKey && endKey ? summarizeHubPlanChurnAverages(data.points, startKey, endKey) : [],
    [data, startKey, endKey],
  );
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <CardTitle className="text-base">Churn Médio por Plano no Período</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">Média mensal de churn de receita e logo churn para o canal selecionado.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">De</span>
            <Select value={startKey} onValueChange={onStartChange}>
              <SelectTrigger className="w-[130px]"><SelectValue /></SelectTrigger>
              <SelectContent>{data?.months.map((month) => <SelectItem key={month.key} value={month.key}>{month.label}</SelectItem>)}</SelectContent>
            </Select>
            <span className="text-xs text-muted-foreground">até</span>
            <Select value={endKey} onValueChange={onEndChange}>
              <SelectTrigger className="w-[130px]"><SelectValue /></SelectTrigger>
              <SelectContent>{data?.months.map((month) => <SelectItem key={month.key} value={month.key}>{month.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? <Skeleton className="h-[360px] w-full" /> : averages.length ? (
          <>
            <ResponsiveContainer width="100%" height={360}>
              <BarChart data={averages} margin={{ top: 18, right: 18, left: 4, bottom: 58 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="plan" tick={{ fontSize: 10 }} angle={-28} textAnchor="end" interval={0} height={76} />
                <YAxis tick={{ fontSize: 10 }} tickFormatter={(value) => `${Number(value).toFixed(1)}%`} width={54} />
                <Tooltip content={({ active, payload, label }: any) => {
                  if (!active || !payload?.length) return null;
                  const item = payload[0]?.payload;
                  return (
                    <div className="rounded-lg border border-border bg-background p-3 text-xs shadow-lg">
                      <p className="mb-1 font-semibold">{label}</p>
                      <p>Churn receita médio: {item.averageRevenuePercent.toFixed(2)}%</p>
                      <p>Logo churn médio: {item.averageLogoPercent.toFixed(2)}%</p>
                      <p className="mt-1 text-muted-foreground">Média mensal: {formatCurrency(item.averageRevenue)} · {item.averageLogos.toFixed(1)} logos</p>
                      <p className="text-muted-foreground">{item.months} competências com base</p>
                    </div>
                  );
                }} />
                <Legend verticalAlign="top" height={30} />
                <Bar dataKey="averageRevenuePercent" name="Churn de receita (%)" fill="#e11d48" radius={[4, 4, 0, 0]} />
                <Bar dataKey="averageLogoPercent" name="Logo churn (%)" fill="#f59e0b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
            <p className="mt-2 text-center text-xs text-muted-foreground">Período: {startKey} a {endKey}.</p>
          </>
        ) : <p className="py-16 text-center text-muted-foreground">Nenhum dado disponível no período.</p>}
      </CardContent>
    </Card>
  );
}

function MonthlyMrrChurnCharts({ data, loading, segmentLabel, controls }: {
  data?: MonthlyMrrChurnPoint[];
  loading: boolean;
  segmentLabel: string;
  controls?: ReactNode;
}) {
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="text-base">MRR {segmentLabel}</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">Faturamento prioritário; isenção usa último faturamento anterior; contrato é fallback sem histórico.</p>
            </div>
            {controls}
          </div>
        </CardHeader>
        <CardContent>
          {loading ? <Skeleton className="h-[300px] w-full" /> : data?.length ? (
            <ResponsiveContainer width="100%" height={300}>
              <AreaChart data={data} margin={{ top: 18, right: 18, left: 18, bottom: 0 }}>
                <defs>
                  <linearGradient id={`mrr-gradient-${segmentLabel}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0066CC" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#0066CC" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 10 }} tickFormatter={(value) => formatCurrency(value)} width={88} />
                <Tooltip content={<CustomTooltip />} />
                <Area type="monotone" dataKey="mrr" name="MRR" stroke="#0066CC" strokeWidth={2.5} fill={`url(#mrr-gradient-${segmentLabel})`} />
              </AreaChart>
            </ResponsiveContainer>
          ) : <p className="py-8 text-center text-muted-foreground">Nenhum dado disponível</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Churn {segmentLabel}</CardTitle>
          <p className="text-xs text-muted-foreground">Valor de MRR perdido e percentual sobre MRR de abertura do mês.</p>
        </CardHeader>
        <CardContent>
          {loading ? <Skeleton className="h-[300px] w-full" /> : data?.length ? (
            <ResponsiveContainer width="100%" height={300}>
              <ComposedChart data={data} margin={{ top: 18, right: 18, left: 18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="value" tick={{ fontSize: 10 }} tickFormatter={(value) => formatCurrency(value)} width={88} />
                <YAxis yAxisId="percent" orientation="right" tick={{ fontSize: 10 }} tickFormatter={(value) => `${Number(value).toFixed(1)}%`} width={52} />
                <Tooltip content={({ active, payload, label }: any) => {
                  if (!active || !payload?.length) return null;
                  const point = payload[0]?.payload as MonthlyMrrChurnPoint;
                  return (
                    <div className="rounded-lg border border-border bg-background p-3 shadow-lg">
                      <p className="text-sm font-medium">{label}</p>
                      <p className="mt-1 text-sm text-red-600">Churn: <span className="font-semibold">{formatCurrency(point.churnValue)}</span></p>
                      <p className="text-sm text-amber-700">Percentual: <span className="font-semibold">{point.churnPercent.toFixed(2)}%</span></p>
                      <p className="text-xs text-muted-foreground">{point.churnCount} {point.churnCount === 1 ? "cliente" : "clientes"}</p>
                    </div>
                  );
                }} />
                <Legend />
                <Bar yAxisId="value" dataKey="churnValue" name="Churn (R$)" fill="#CC3333" radius={[4, 4, 0, 0]} />
                <Line yAxisId="percent" type="monotone" dataKey="churnPercent" name="Churn (%)" stroke="#CC6600" strokeWidth={2.5} dot={{ r: 3 }} />
              </ComposedChart>
            </ResponsiveContainer>
          ) : <p className="py-8 text-center text-muted-foreground">Nenhum dado disponível</p>}
        </CardContent>
      </Card>
    </div>
  );
}

function formatMonthLabel(mes: string) {
  const [y, m] = mes.split('-');
  const months = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  return `${months[parseInt(m) - 1]}/${y.slice(2)}`;
}

const TIPO_LABELS: Record<string, string> = {
  newMRR: 'Novos Contratos',
  churn: 'Churn',
  expansion: 'Expansion',
};

const TIPO_COLORS: Record<string, string> = {
  newMRR: '#00994D',
  churn: '#CC3333',
  expansion: '#0066CC',
};

const WATERFALL_COLORS: Record<string, string> = {
  'MRR Inicial': '#0066CC',
  'Churn': '#CC3333',
  'Novas Vendas': '#00994D',
  'Retração': '#E67E22',
  'Expansão': '#3498DB',
  'MRR Final': '#0066CC',
};

const WATERFALL_COMPONENTE_MAP: Record<string, string> = {
  'MRR Inicial': 'mrrInicial',
  'Churn': 'churn',
  'Novas Vendas': 'novasVendas',
  'Retração': 'retracao',
  'Expansão': 'expansao',
  'MRR Final': 'mrrFinal',
};

function WaterfallTooltip({ active, payload }: any) {
  if (active && payload && payload.length) {
    const data = payload[0]?.payload;
    if (!data) return null;
    const isNeg = data.value < 0;
    return (
      <div className="bg-background border border-border rounded-lg p-3 shadow-lg min-w-[220px]">
        <p className="font-medium text-sm mb-1">{data.name}</p>
        <p className={`text-sm font-semibold ${isNeg ? 'text-red-600' : 'text-green-700'}`}>
          {isNeg ? '- ' : ''}{formatCurrency(Math.abs(data.value))}
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          {data.clientCount} {data.clientCount === 1 ? 'cliente' : 'clientes'}
        </p>
        {data.breakdown && data.breakdown.length > 0 && (
          <div className="mt-2 pt-2 border-t border-border">
            <p className="text-xs font-medium mb-1">Por produto:</p>
            {data.breakdown.map((b: any, i: number) => (
              <div key={i} className="flex justify-between text-xs gap-4">
                <span className="text-muted-foreground truncate">{b.tipoContrato}</span>
                <span className={`font-mono whitespace-nowrap ${b.valor < 0 ? 'text-red-600' : ''}`}>
                  {b.valor < 0 ? '- ' : ''}{formatCurrency(Math.abs(b.valor))}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }
  return null;
}

// Helper: format number with comma as decimal separator for export
function formatNumberForExport(value: number | string): string {
  const num = typeof value === 'string' ? parseFloat(value) : value;
  if (isNaN(num)) return String(value);
  return num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Helper: copy table data to clipboard as tab-separated values (Google Sheets compatible)
function copyTableToClipboard(headers: string[], rows: string[][]) {
  const tsv = [headers.join('\t'), ...rows.map(r => r.join('\t'))].join('\n');
  navigator.clipboard.writeText(tsv).then(() => {
    toast.success('Dados copiados para a área de transferência');
  }).catch(() => {
    toast.error('Erro ao copiar dados');
  });
}

export default function Analytics() {
  const canExport = useCanExport();
  const [drillDown, setDrillDown] = useState<{ tipo: 'newMRR' | 'churn' | 'expansion'; mes: string } | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const [selectedErps, setSelectedErps] = useState<string[]>([]);
  const [fatTipo, setFatTipo] = useState<'total' | 'liquido'>('total');
  const [wfMesInicial, setWfMesInicial] = useState<string>('');
  const [wfMesFinal, setWfMesFinal] = useState<string>('');
  const [wfDrillDown, setWfDrillDown] = useState<{ componente: string; mesInicial: string; mesFinal: string } | null>(null);

  // HUB tab state
  const [hubDataInicio, setHubDataInicio] = useState<string>('');
  const [hubDataFim, setHubDataFim] = useState<string>('');
  const [selectedCanais, setSelectedCanais] = useState<string[]>([]);
  const [hubVariacaoMes, setHubVariacaoMes] = useState<{ mes: string; ano: number } | null>(null);
  const [includeGmvOrgsAtivas, setIncludeGmvOrgsAtivas] = useState(false);
  const [hubMrrChannel, setHubMrrChannel] = useState<"ALL" | "INBOUND" | "AR">("ALL");
  const [hubPlanChurnMode, setHubPlanChurnMode] = useState<"revenue" | "logo">("revenue");
  const [hiddenHubPlans, setHiddenHubPlans] = useState<Set<string>>(() => new Set());
  const [hubPlanChurnStart, setHubPlanChurnStart] = useState("");
  const [hubPlanChurnEnd, setHubPlanChurnEnd] = useState("");
  const [gmvRangeStart, setGmvRangeStart] = useState("");
  const [gmvRangeEnd, setGmvRangeEnd] = useState("");
  const [gmvRangePlans, setGmvRangePlans] = useState<string[]>([]);
  const [gmvRangeChannel, setGmvRangeChannel] = useState<"ALL" | "INBOUND" | "AR">("ALL");

  // HUB Canal queries
  const { data: gmvByCanal, isLoading: loadingGmvCanal } = trpc.analytics.hubGmvByCanal.useQuery();
  const { data: gmvByCanalTimeline, isLoading: loadingGmvTimeline } = trpc.analytics.hubGmvByCanalTimeline.useQuery();
  const { data: clientesByCanal, isLoading: loadingClientesCanal } = trpc.analytics.hubClientesByCanal.useQuery();
  const { data: hubVariacaoData, isLoading: loadingHubVariacao } = trpc.analytics.hubVariacaoAtivosMensal.useQuery(
    { mes: hubVariacaoMes?.mes || '', ano: hubVariacaoMes?.ano || 2026 },
    { enabled: !!hubVariacaoMes }
  );

  const { data: distribuicaoCategorias, isLoading: loadingDistCategorias } = trpc.analytics.hubDistribuicaoCategorias.useQuery();
  const { data: gmvSegmentado, isLoading: loadingGmvSegmentado } = trpc.analytics.hubGmvMensalSegmentado.useQuery();
  const { data: orgsAtivasReceitaFat, isLoading: loadingOrgsAtivasRF } = trpc.analytics.hubOrgsAtivasPorMesReceitaFat.useQuery({
    includeGmv: includeGmvOrgsAtivas,
  });
  const { data: erpsAtivosPorMes, isLoading: loadingErpsAtivos } = trpc.analytics.erpsAtivosPorMes.useQuery();
  const { data: pedidosPorMes, isLoading: loadingPedidosMes } = trpc.analytics.hubPedidosPorMes.useQuery();
  const { data: hubMrrChurn, isLoading: loadingHubMrrChurn } = trpc.analytics.monthlyMrrChurn.useQuery({
    segment: "HUB",
    channel: hubMrrChannel,
    tipoFaturamento: fatTipo === "liquido" ? "liquido" : "bruto",
  });
  const {
    data: hubCancellationRequests,
    isLoading: loadingHubCancellationRequests,
    isError: errorHubCancellationRequests,
    refetch: refetchHubCancellationRequests,
  } = trpc.analytics.hubCancellationRequests.useQuery({
    channel: hubMrrChannel,
    tipoFaturamento: fatTipo === "liquido" ? "liquido" : "bruto",
  });
  const { data: hubPlanChurn, isLoading: loadingHubPlanChurn } = trpc.analytics.hubPlanChurn.useQuery({
    tipoFaturamento: fatTipo === "liquido" ? "liquido" : "bruto",
    channel: hubMrrChannel,
  });
  const { data: erpMrrChurn, isLoading: loadingErpMrrChurn } = trpc.analytics.monthlyMrrChurn.useQuery({
    segment: "ERP",
    channel: "INBOUND",
    tipoFaturamento: fatTipo === "liquido" ? "liquido" : "bruto",
  });
  const hubPlanChurnStartKey = hubPlanChurnStart || hubPlanChurn?.months[0]?.key || "";
  const hubPlanChurnEndKey = hubPlanChurnEnd || hubPlanChurn?.months.at(-1)?.key || "";

  const { data: mrrByProduto, isLoading: loadingProduto, error: errorProduto, refetch: refetchProduto } =
    trpc.analytics.mrrByProduto.useQuery();
  const { data: mrrByAgrupador, isLoading: loadingAgrupador, error: errorAgrupador, refetch: refetchAgrupador } =
    trpc.analytics.mrrByAgrupador.useQuery();
  const { data: mrrByPlano, isLoading: loadingPlano } =
    trpc.analytics.mrrByPlano.useQuery();
  const { data: receitaMensal, isLoading: loadingReceita, error: errorReceita, refetch: refetchReceita } =
    trpc.analytics.receitaMensal.useQuery({ tipo: fatTipo });
  const { data: fatPorProduto, isLoading: loadingFatProduto } =
    trpc.analytics.faturamentoPorProdutoMensal.useQuery({ tipo: fatTipo });

  const { data: mrrMovements, isLoading: loadingMovements, error: errorMovements, refetch: refetchMovements } =
    trpc.analytics.mrrMovements.useQuery();
  const { data: detailData, isLoading: loadingDetail } =
    trpc.analytics.mrrMovementDetail.useQuery(
      { tipo: drillDown?.tipo || 'newMRR', mes: drillDown?.mes || '2026-01' },
      { enabled: !!drillDown }
    );
  const { data: distinctErps } = trpc.analytics.distinctErps.useQuery();
  const { data: gmvRangeRevenueChurn, isLoading: loadingGmvRangeRevenueChurn } =
    trpc.analytics.hubGmvRangeRevenueChurn.useQuery(
      {
        erps: selectedErps.length > 0 ? selectedErps : undefined,
        plans: gmvRangePlans.length > 0 ? gmvRangePlans : undefined,
        channel: gmvRangeChannel,
        startMonth: gmvRangeStart || undefined,
        endMonth: gmvRangeEnd || undefined,
        tipoFaturamento: fatTipo === "liquido" ? "liquido" : "bruto",
      }
    );
  const gmvRangeStartKey = gmvRangeStart || gmvRangeRevenueChurn?.startMonth || "";
  const gmvRangeEndKey = gmvRangeEnd || gmvRangeRevenueChurn?.endMonth || "";

  // Waterfall MRR
  const { data: fatMonths } = trpc.analytics.fatMonths.useQuery();

  // Auto-select last two months when fatMonths loads
  const wfMonthsReady = fatMonths && fatMonths.length >= 2;
  const effectiveMesInicial = wfMesInicial || (wfMonthsReady ? fatMonths![1] : '');
  const effectiveMesFinal = wfMesFinal || (wfMonthsReady ? fatMonths![0] : '');

  const wfTipoFat = fatTipo === 'liquido' ? 'liquido' : 'bruto';
  const wfEnabled = !!effectiveMesInicial && !!effectiveMesFinal && effectiveMesInicial !== effectiveMesFinal;
  const { data: waterfallData, isLoading: loadingWaterfall } =
    trpc.analytics.mrrWaterfall.useQuery(
      { mesInicial: effectiveMesInicial, mesFinal: effectiveMesFinal, tipoFaturamento: wfTipoFat },
      { enabled: wfEnabled }
    );

  const { data: wfDrillDownData, isLoading: loadingWfDrillDown } =
    trpc.analytics.mrrWaterfallDrillDown.useQuery(
      {
        mesInicial: wfDrillDown?.mesInicial || '2026-01',
        mesFinal: wfDrillDown?.mesFinal || '2026-02',
        componente: (wfDrillDown?.componente || 'churn') as any,
        tipoFaturamento: wfTipoFat,
      },
      { enabled: !!wfDrillDown }
    );

  // HUB Decil query
  const hubDecilInput = useMemo(() => ({
    dataContratoInicio: hubDataInicio || undefined,
    dataContratoFim: hubDataFim || undefined,
  }), [hubDataInicio, hubDataFim]);
  const { data: hubDecilData, isLoading: loadingHubDecil } =
    trpc.analytics.hubDecil.useQuery(hubDecilInput);

  const totalMRR = mrrByProduto?.reduce((sum, item) => sum + item.mrr, 0) || 0;
  const receitaChartData = receitaMensal?.map((item) => ({
    label: `${item.mes}/${item.ano}`,
    valor: item.valor,
  })) || [];

  const movementsData = mrrMovements?.map((item) => ({
    label: formatMonthLabel(item.mes),
    mes: item.mes,
    'Novos Contratos': item.newMRR,
    'Churn': item.churn,
    'Expansion': item.expansion,
  })) || [];

  // Waterfall chart data
  const waterfallChartData = useMemo(() => {
    if (!waterfallData?.components) return [];
    let runningTotal = 0;
    return waterfallData.components.map((comp) => {
      const isTotal = comp.name === 'MRR Inicial' || comp.name === 'MRR Final';
      if (isTotal) {
        const result = {
          name: comp.name,
          value: comp.value,
          offset: 0,
          barValue: comp.value,
          clientCount: comp.clientCount,
          breakdown: comp.breakdown,
          isTotal: true,
          isNegative: false,
        };
        runningTotal = comp.value;
        return result;
      }
      const isNeg = comp.value < 0;
      const absVal = Math.abs(comp.value);
      let offset: number;
      if (isNeg) {
        offset = runningTotal - absVal;
      } else {
        offset = runningTotal;
      }
      runningTotal += comp.value;
      return {
        name: comp.name,
        value: comp.value,
        offset: Math.max(0, offset),
        barValue: absVal,
        clientCount: comp.clientCount,
        breakdown: comp.breakdown,
        isTotal: false,
        isNegative: isNeg,
      };
    });
  }, [waterfallData]);

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Analytics</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Visão analítica dos contratos Lexos e faturamento
          </p>
        </div>
        {totalMRR > 0 && (
          <div className="text-right">
            <p className="text-sm text-muted-foreground">Contrato Lexos Total</p>
            <p className="text-2xl font-bold text-primary">
              {formatCurrency(totalMRR)}
            </p>
          </div>
        )}
      </div>

      <Tabs defaultValue={new URLSearchParams(window.location.search).get("tab") || "faturamento"} className="w-full">
        <TabsList>
          <TabsTrigger value="faturamento">Faturamento</TabsTrigger>
          <TabsTrigger value="contratos">Contratos</TabsTrigger>
          <TabsTrigger value="hub">HUB</TabsTrigger>
          <TabsTrigger value="erp">ERP</TabsTrigger>
          <TabsTrigger value="gmv-orgs">GMV Organizações</TabsTrigger>
        </TabsList>

        {/* ==================== ABA FATURAMENTO ==================== */}
        <TabsContent value="faturamento" className="space-y-6 mt-4">
          {/* Seletor unificado Total/Líquido no topo */}
          <div className="flex items-center justify-end">
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">Exibição:</span>
              <div className="flex items-center gap-1 bg-muted rounded-lg p-0.5">
                <button
                  onClick={() => setFatTipo('total')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all ${
                    fatTipo === 'total'
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Total
                </button>
                <button
                  onClick={() => setFatTipo('liquido')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all ${
                    fatTipo === 'liquido'
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Líquido
                </button>
              </div>
            </div>
          </div>

          {/* Faturamento ao Longo dos Meses */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Faturamento ao Longo dos Meses</CardTitle>
            </CardHeader>
            <CardContent>
              {loadingReceita ? (
                <Skeleton className="h-[300px] w-full" />
              ) : errorReceita ? (
                <div className="h-[300px] flex flex-col items-center justify-center text-destructive gap-2">
                  <p className="text-sm">Erro ao carregar dados</p>
                  <button onClick={() => refetchReceita()} className="text-xs underline hover:no-underline">Tentar novamente</button>
                </div>
              ) : receitaChartData.length > 0 ? (
                <ResponsiveContainer width="100%" height={300}>
                  <AreaChart data={receitaChartData} margin={{ top: 10, right: 30, left: 10, bottom: 10 }}>
                    <defs>
                      <linearGradient id="colorReceita" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0066CC" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#0066CC" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" className="opacity-30" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tickFormatter={(v) => formatCurrency(v)} tick={{ fontSize: 11 }} width={90} />
                    <Tooltip content={<CustomTooltip />} />
                    <Area type="monotone" dataKey="valor" stroke="#0066CC" strokeWidth={2} fill="url(#colorReceita)" />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-[300px] flex items-center justify-center text-muted-foreground">
                  Nenhum dado disponível
                </div>
              )}
            </CardContent>
          </Card>

          {/* Faturamento por Produto */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Faturamento por Produto</CardTitle>
              <p className="text-sm text-muted-foreground">Evolução mensal por produto (HUB dividido em Transacional e Recorrente)</p>
            </CardHeader>
            <CardContent>
              {loadingFatProduto ? (
                <Skeleton className="h-[350px] w-full" />
              ) : fatPorProduto && fatPorProduto.length > 0 ? (
                (() => {
                  // Pivot data: group by compet, each serie becomes a column
                  const seriesSet = new Set<string>();
                  const byCompet: Record<string, Record<string, number>> = {};
                  fatPorProduto.forEach((item) => {
                    seriesSet.add(item.serie);
                    if (!byCompet[item.compet]) byCompet[item.compet] = {};
                    byCompet[item.compet][item.serie] = (byCompet[item.compet][item.serie] || 0) + item.valor;
                  });
                  const series = Array.from(seriesSet).sort();
                  const MONTHS_MAP: Record<string, number> = {'01':1,'02':2,'03':3,'04':4,'05':5,'06':6,'07':7,'08':8,'09':9,'10':10,'11':11,'12':12};
                  const chartData = Object.entries(byCompet)
                    .sort(([a], [b]) => {
                      const [am, ay] = a.split('/');
                      const [bm, by] = b.split('/');
                      return (parseInt(ay) * 100 + (MONTHS_MAP[am] || 0)) - (parseInt(by) * 100 + (MONTHS_MAP[bm] || 0));
                    })
                    .map(([compet, vals]) => {
                      const [m, y] = compet.split('/');
                      const MONTHS_ABBR = ['','Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
                      return { label: `${MONTHS_ABBR[parseInt(m)]}/${(y || '').slice(2)}`, ...vals };
                    });
                  const PRODUCT_COLORS: Record<string, string> = {
                    'ERP': '#0066CC',
                    'HUB Recorrente': '#00994D',
                    'HUB Transacional': '#FF9933',
                    'Não identificado': '#999999',
                  };
                  return (
                    <ResponsiveContainer width="100%" height={350}>
                      <AreaChart data={chartData} margin={{ top: 10, right: 30, left: 10, bottom: 10 }}>
                        <CartesianGrid strokeDasharray="3 3" className="opacity-30" />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis tickFormatter={(v) => formatCurrency(v)} tick={{ fontSize: 11 }} width={90} />
                        <Tooltip content={<MultiLineTooltip />} />
                        <Legend />
                        {series.map((s, idx) => (
                          <Area
                            key={s}
                            type="monotone"
                            dataKey={s}
                            stackId="1"
                            stroke={PRODUCT_COLORS[s] || COLORS[idx % COLORS.length]}
                            fill={PRODUCT_COLORS[s] || COLORS[idx % COLORS.length]}
                            fillOpacity={0.6}
                          />
                        ))}
                      </AreaChart>
                    </ResponsiveContainer>
                  );
                })()
              ) : (
                <div className="h-[350px] flex items-center justify-center text-muted-foreground">
                  Nenhum dado disponível
                </div>
              )}
            </CardContent>
          </Card>

          {/* Waterfall MRR Decomposition */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between flex-wrap gap-3">
              <div>
                <CardTitle className="text-lg">Decomposição MRR (Waterfall)</CardTitle>
                <p className="mt-1 text-xs text-muted-foreground">Isenção, bonificação e aviso preservam MRR; faturamento residual pós-churn é excluído.</p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground whitespace-nowrap">De:</span>
                  <Select
                    value={effectiveMesInicial}
                    onValueChange={(v) => setWfMesInicial(v)}
                  >
                    <SelectTrigger className="h-8 w-[140px] text-xs">
                      <SelectValue placeholder="Mês inicial" />
                    </SelectTrigger>
                    <SelectContent>
                      {(fatMonths || []).map((m) => (
                        <SelectItem key={m} value={m} className="text-xs">
                          {formatMonthLabel(m)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground whitespace-nowrap">Até:</span>
                  <Select
                    value={effectiveMesFinal}
                    onValueChange={(v) => setWfMesFinal(v)}
                  >
                    <SelectTrigger className="h-8 w-[140px] text-xs">
                      <SelectValue placeholder="Mês final" />
                    </SelectTrigger>
                    <SelectContent>
                      {(fatMonths || []).map((m) => (
                        <SelectItem key={m} value={m} className="text-xs">
                          {formatMonthLabel(m)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {!wfEnabled ? (
                <div className="h-[350px] flex items-center justify-center text-muted-foreground text-sm">
                  Selecione dois meses diferentes para visualizar a decomposição
                </div>
              ) : loadingWaterfall ? (
                <Skeleton className="h-[350px] w-full" />
              ) : waterfallChartData.length > 0 ? (
                <>
                  <ResponsiveContainer width="100%" height={350}>
                    <BarChart
                      data={waterfallChartData}
                      margin={{ top: 20, right: 20, left: 10, bottom: 10 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" className="opacity-30" vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                      <YAxis tickFormatter={(v) => formatCurrency(v)} tick={{ fontSize: 11 }} width={90} />
                      <Tooltip content={<WaterfallTooltip />} cursor={false} />
                      <Bar dataKey="offset" stackId="waterfall" fill="transparent" isAnimationActive={false} />
                      <Bar
                        dataKey="barValue"
                        stackId="waterfall"
                        radius={[4, 4, 0, 0]}
                        cursor="pointer"
                        onClick={(data: any) => {
                          if (data && data.name) {
                            const comp = WATERFALL_COMPONENTE_MAP[data.name];
                            if (comp) {
                              setWfDrillDown({
                                componente: comp,
                                mesInicial: effectiveMesInicial,
                                mesFinal: effectiveMesFinal,
                              });
                            }
                          }
                        }}
                      >
                        {waterfallChartData.map((entry, index) => (
                          <Cell
                            key={`wf-cell-${index}`}
                            fill={WATERFALL_COLORS[entry.name] || '#888'}
                            opacity={entry.isTotal ? 1 : 0.85}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                  <p className="text-xs text-muted-foreground mt-2 text-center">Clique em uma barra para ver os clientes detalhados</p>
                  {waterfallData && waterfallData.components.length > 0 && (
                    <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                      {waterfallData.components.map((comp, idx) => {
                        const isNeg = comp.value < 0;
                        return (
                          <button
                            key={idx}
                            onClick={() => {
                              const c = WATERFALL_COMPONENTE_MAP[comp.name];
                              if (c) setWfDrillDown({ componente: c, mesInicial: effectiveMesInicial, mesFinal: effectiveMesFinal });
                            }}
                            className="text-left p-2.5 rounded-lg border border-border hover:bg-muted/50 transition-colors"
                          >
                            <div className="flex items-center gap-1.5 mb-1">
                              <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: WATERFALL_COLORS[comp.name] }} />
                              <span className="text-xs font-medium truncate">{comp.name}</span>
                            </div>
                            <p className={`text-sm font-semibold font-mono ${isNeg ? 'text-red-600' : 'text-foreground'}`}>
                              {isNeg ? '- ' : ''}{formatCurrency(Math.abs(comp.value))}
                            </p>
                            <p className="text-xs text-muted-foreground">{comp.clientCount} clientes</p>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : (
                <div className="h-[350px] flex items-center justify-center text-muted-foreground">
                  Nenhum dado disponível para o período selecionado
                </div>
              )}
            </CardContent>
          </Card>

          {/* Distribuição de Organizações Hub por Faixa de GMV */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <CardTitle className="text-lg">Distribuição de Organizações Hub por Faixa de GMV</CardTitle>
                  {gmvRangeRevenueChurn?.startMonth && gmvRangeRevenueChurn?.endMonth && (
                    <p className="text-sm text-muted-foreground mt-1">
                      GMV e churn: {gmvRangeRevenueChurn.startMonth} → {gmvRangeRevenueChurn.endMonth}
                      {"baseStartMonth" in gmvRangeRevenueChurn && <> · Base do churn: {gmvRangeRevenueChurn.baseStartMonth} → {gmvRangeRevenueChurn.baseMonth}</>}
                      {" · "}Base/churn {gmvRangeRevenueChurn.tipoFaturamento === "liquido" ? "líquidos" : "brutos"}
                    </p>
                  )}
                  {gmvRangeRevenueChurn?.totals && (
                    <p className="text-xs text-muted-foreground mt-1">
                      GMV e organizações usam os meses selecionados, sem exigir MRR. Base e churn permanecem nas faixas do mês anterior, portanto a mesma linha pode representar populações diferentes. Sem filtros, o GMV inclui toda a base do gráfico HUB; testes e vínculos pendentes aparecem separados, sem duplicar tenants. Organizações são únicas por faixa e deduplicadas no Total.
                      {" "}“Em projeto” mantém o critério de GMV abaixo de R$ 1 mil nos 3 primeiros meses de contrato; do 4º ao 6º, exige zero pedidos ou até 10 sem estabilidade. O critério é aplicado na competência de cada coluna.
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-end justify-end gap-2">
                  <div className="space-y-1">
                    <span className="block text-xs text-muted-foreground">De</span>
                    <Select value={gmvRangeStartKey} onValueChange={setGmvRangeStart}>
                      <SelectTrigger className="w-[135px]"><SelectValue placeholder="Mês inicial" /></SelectTrigger>
                      <SelectContent>
                        {gmvRangeRevenueChurn?.months.map((month) => <SelectItem key={month.key} value={month.key}>{month.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <span className="block text-xs text-muted-foreground">Até</span>
                    <Select value={gmvRangeEndKey} onValueChange={setGmvRangeEnd}>
                      <SelectTrigger className="w-[135px]"><SelectValue placeholder="Mês final" /></SelectTrigger>
                      <SelectContent>
                        {gmvRangeRevenueChurn?.months.map((month) => <SelectItem key={month.key} value={month.key}>{month.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <Button
                    variant="outline"
                    onClick={() => {
                      const months = gmvRangeRevenueChurn?.months || [];
                      setGmvRangeStart(months[0]?.key || "");
                      setGmvRangeEnd(months.at(-1)?.key || "");
                    }}
                    disabled={!gmvRangeRevenueChurn?.months.length}
                  >
                    Todos os meses
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      const latest = gmvRangeRevenueChurn?.months.at(-1)?.key || "";
                      setGmvRangeStart(latest);
                      setGmvRangeEnd(latest);
                    }}
                    disabled={!gmvRangeRevenueChurn?.months.length}
                  >
                    Último mês
                  </Button>
                  <Select value={gmvRangeChannel} onValueChange={(value: "ALL" | "INBOUND" | "AR") => setGmvRangeChannel(value)}>
                    <SelectTrigger className="w-[145px]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">Todos os canais</SelectItem>
                      <SelectItem value="INBOUND">Inbound</SelectItem>
                      <SelectItem value="AR">TOTVS (AR)</SelectItem>
                    </SelectContent>
                  </Select>
                  {gmvRangeRevenueChurn?.plans && gmvRangeRevenueChurn.plans.length > 0 && (
                    <MultiSelect
                      options={gmvRangeRevenueChurn.plans}
                      selected={gmvRangePlans}
                      onChange={setGmvRangePlans}
                      placeholder="Filtrar por plano"
                      searchPlaceholder="Buscar plano..."
                    />
                  )}
                  {distinctErps && distinctErps.length > 0 && (
                    <MultiSelect
                      options={distinctErps}
                      selected={selectedErps}
                      onChange={setSelectedErps}
                      placeholder="Filtrar por ERP"
                      searchPlaceholder="Buscar ERP..."
                    />
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {loadingGmvRangeRevenueChurn ? (
                <Skeleton className="h-[300px] w-full" />
              ) : gmvRangeRevenueChurn && gmvRangeRevenueChurn.ranges.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b">
                        <th className="text-left py-2 font-medium">Faixa de GMV</th>
                        <th className="text-right py-2 font-medium" title="Organizações da competência selecionada; testes e vínculos pendentes são contados como tenants, não como organizações.">Organizações únicas (GMV)</th>
                        <th className="text-right py-2 font-medium" title="GMV dos próprios meses selecionados, sem deslocamento para o mês anterior e sem ajuste bruto/líquido.">GMV{gmvRangeRevenueChurn.monthly.length > 1 ? " acumulado" : " do mês"}</th>
                        <th className="text-right py-2 font-medium">% GMV</th>
                        <th className="text-right py-2 font-medium" title="MRR de abertura do mês anterior, classificado na faixa de GMV daquele mês; base preservada do cálculo de churn.">Base anterior{gmvRangeRevenueChurn.monthly.length > 1 ? " acumulada" : ""}</th>
                        <th className="text-right py-2 font-medium">% Faturamento</th>
                        <th className="text-right py-2 font-medium">Churn fat.{gmvRangeRevenueChurn.monthly.length > 1 ? " acumulado" : ""} (R$)</th>
                        <th className="text-right py-2 font-medium">Churn fat. (%)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        return gmvRangeRevenueChurn.ranges.filter(item =>
                          !["Sem vínculo com organização", "Vínculo ambíguo", "Tenants de teste"].includes(item.range) || item.gmvTenants > 0
                        ).map((item, idx) => {
                          return (
                            <tr key={idx} className="border-b last:border-0">
                              <td className="py-2 flex items-center gap-2">
                                <span className="w-3 h-3 rounded-sm inline-block" style={{ backgroundColor: COLORS[idx % COLORS.length] }} />
                                {item.range}
                              </td>
                              <td className="text-right py-2 font-medium" title={`${item.gmvTenants} tenants únicos no GMV · ${item.openingOrganizations} organizações na base anterior do churn`}>
                                {item.gmvOrganizations > 0 || item.gmvTenants === 0
                                  ? item.gmvOrganizations.toLocaleString("pt-BR", { maximumFractionDigits: 0 })
                                  : <span className="text-muted-foreground">— ({item.gmvTenants} tenants)</span>}
                              </td>
                              <td className="text-right py-2">{formatCurrency(item.gmvTotal)}</td>
                              <td className="text-right py-2 text-muted-foreground">{item.gmvSharePercent.toFixed(1)}%</td>
                              <td className="text-right py-2">{formatCurrency(item.openingRevenue)}</td>
                              <td className="text-right py-2 text-muted-foreground">{item.revenueSharePercent.toFixed(1)}%</td>
                              <td className="text-right py-2 font-medium text-red-600">{formatCurrency(item.churnRevenue)}</td>
                              <td
                                className="text-right py-2 font-medium text-red-600"
                                title={`Churn ${formatCurrency(item.churnRevenue)} sobre base ${formatCurrency(item.openingRevenue)} · ${item.churnOrganizations} organizações`}
                              >
                                {item.openingRevenue > 0 ? `${Number(item.churnRevenuePercent || 0).toFixed(2)}%` : "—"}
                              </td>
                            </tr>
                          );
                        });
                      })()}
                    </tbody>
                    <tfoot>
                      <tr className="border-t font-medium">
                        <td className="py-2">Total</td>
                        <td className="text-right py-2" title={`${gmvRangeRevenueChurn.totals?.gmvTenants || 0} tenants únicos no GMV · ${gmvRangeRevenueChurn.totals?.openingOrganizations || 0} organizações na base anterior do churn`}>{gmvRangeRevenueChurn.totals?.gmvOrganizations.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}</td>
                        <td className="text-right py-2">{formatCurrency(gmvRangeRevenueChurn.totals?.gmvTotal || 0)}</td>
                        <td className="text-right py-2">100%</td>
                        <td className="text-right py-2">{formatCurrency(gmvRangeRevenueChurn.totals?.openingRevenue || 0)}</td>
                        <td className="text-right py-2">100%</td>
                        <td className="text-right py-2 text-red-600">{formatCurrency(gmvRangeRevenueChurn.totals?.churnRevenue || 0)}</td>
                        <td className="text-right py-2 text-red-600">
                          {`${Number(gmvRangeRevenueChurn.totals?.churnRevenuePercent || 0).toFixed(2)}%`}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              ) : (
                <p className="text-muted-foreground text-center py-8">
                  Nenhum dado de GMV disponível
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ==================== ABA CONTRATOS ==================== */}
        <TabsContent value="contratos" className="space-y-6 mt-4">
          {/* NMRR, Churn e Expansion */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Novos Contratos, Churn e Expansion (a partir de Jan/2026)</CardTitle>
            </CardHeader>
            <CardContent>
              {loadingMovements ? (
                <Skeleton className="h-[300px] w-full" />
              ) : errorMovements ? (
                <div className="h-[300px] flex flex-col items-center justify-center text-destructive gap-2">
                  <p className="text-sm">Erro ao carregar dados</p>
                  <button onClick={() => refetchMovements()} className="text-xs underline hover:no-underline">Tentar novamente</button>
                </div>
              ) : movementsData.length > 0 ? (
                <>
                  <ResponsiveContainer width="100%" height={300}>
                    <BarChart
                      data={movementsData}
                      margin={{ top: 10, right: 30, left: 10, bottom: 10 }}
                      onClick={(state) => {
                        if (state?.activePayload?.[0]?.payload?.mes) {
                          setSelectedMonth(state.activePayload[0].payload.mes);
                        }
                      }}
                    >
                      <CartesianGrid strokeDasharray="3 3" className="opacity-30" />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis tickFormatter={(v) => formatCurrency(v)} tick={{ fontSize: 11 }} width={90} />
                      <Tooltip content={<MultiLineTooltip />} />
                      <Legend />
                      <Bar dataKey="Novos Contratos" fill="#00994D" radius={[4, 4, 0, 0]} cursor="pointer" />
                      <Bar dataKey="Churn" fill="#CC3333" radius={[4, 4, 0, 0]} cursor="pointer" />
                      <Bar dataKey="Expansion" fill="#0066CC" radius={[4, 4, 0, 0]} cursor="pointer" />
                    </BarChart>
                  </ResponsiveContainer>
                  {selectedMonth && (
                    <div className="mt-3 p-3 border border-border rounded-lg bg-muted/30">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-medium">Mês selecionado: <span className="font-semibold">{formatMonthLabel(selectedMonth)}</span></p>
                        <button onClick={() => setSelectedMonth(null)} className="text-xs text-muted-foreground hover:text-foreground">✕</button>
                      </div>
                      <div className="flex gap-2 mt-2">
                        <button
                          onClick={() => setDrillDown({ tipo: 'newMRR', mes: selectedMonth })}
                          className="text-xs px-3 py-1.5 rounded-md bg-green-100 text-green-800 hover:bg-green-200 transition-colors font-medium"
                        >
                          Ver Novos Contratos
                        </button>
                        <button
                          onClick={() => setDrillDown({ tipo: 'churn', mes: selectedMonth })}
                          className="text-xs px-3 py-1.5 rounded-md bg-red-100 text-red-800 hover:bg-red-200 transition-colors font-medium"
                        >
                          Ver Churn
                        </button>
                        <button
                          onClick={() => setDrillDown({ tipo: 'expansion', mes: selectedMonth })}
                          className="text-xs px-3 py-1.5 rounded-md bg-blue-100 text-blue-800 hover:bg-blue-200 transition-colors font-medium"
                        >
                          Ver Expansion
                        </button>
                      </div>
                    </div>
                  )}
                  {!selectedMonth && (
                    <p className="text-xs text-muted-foreground mt-2 text-center">Clique em uma barra para ver os detalhes por categoria</p>
                  )}
                </>
              ) : (
                <div className="h-[300px] flex items-center justify-center text-muted-foreground">
                  Nenhum dado disponível
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Contrato Lexos por Produto - Bar Chart */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Contrato Lexos por Produto</CardTitle>
              </CardHeader>
              <CardContent>
                {loadingProduto ? (
                  <Skeleton className="h-[350px] w-full" />
                ) : errorProduto ? (
                  <div className="h-[350px] flex flex-col items-center justify-center text-destructive gap-2">
                    <p className="text-sm">Erro ao carregar dados</p>
                    <button onClick={() => refetchProduto()} className="text-xs underline hover:no-underline">Tentar novamente</button>
                  </div>
                ) : mrrByProduto && mrrByProduto.length > 0 ? (
                  <ResponsiveContainer width="100%" height={350}>
                    <BarChart
                      data={mrrByProduto}
                      margin={{ top: 10, right: 10, left: 10, bottom: 60 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" className="opacity-30" />
                      <XAxis
                        dataKey="produto"
                        angle={-35}
                        textAnchor="end"
                        height={80}
                        tick={{ fontSize: 11 }}
                      />
                      <YAxis
                        tickFormatter={(v) => formatCurrency(v)}
                        tick={{ fontSize: 11 }}
                        width={90}
                      />
                      <Tooltip content={<CustomTooltip />} />
                      <Bar dataKey="mrr" radius={[4, 4, 0, 0]}>
                        {mrrByProduto.map((_, index) => (
                          <Cell
                            key={`cell-produto-${index}`}
                            fill={COLORS[index % COLORS.length]}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-[350px] flex items-center justify-center text-muted-foreground">
                    Nenhum dado disponível
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Contrato Lexos por Agrupador - Pie Chart */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Contrato Lexos por Agrupador</CardTitle>
              </CardHeader>
              <CardContent>
                {loadingAgrupador ? (
                  <Skeleton className="h-[350px] w-full" />
                ) : errorAgrupador ? (
                  <div className="h-[350px] flex flex-col items-center justify-center text-destructive gap-2">
                    <p className="text-sm">Erro ao carregar dados</p>
                    <button onClick={() => refetchAgrupador()} className="text-xs underline hover:no-underline">Tentar novamente</button>
                  </div>
                ) : mrrByAgrupador && mrrByAgrupador.length > 0 ? (
                  <ResponsiveContainer width="100%" height={350}>
                    <PieChart>
                      <Pie
                        data={mrrByAgrupador}
                        cx="50%"
                        cy="45%"
                        outerRadius={120}
                        dataKey="mrr"
                        nameKey="agrupador"
                        label={({ agrupador, percent }) =>
                          `${agrupador} (${(percent * 100).toFixed(1)}%)`
                        }
                        labelLine={{ strokeWidth: 1 }}
                      >
                        {mrrByAgrupador.map((_, index) => (
                          <Cell
                            key={`cell-agrupador-${index}`}
                            fill={COLORS[index % COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip content={<CustomTooltip />} />
                      <Legend
                        verticalAlign="bottom"
                        height={36}
                        formatter={(value) => (
                          <span className="text-xs">{value}</span>
                        )}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-[350px] flex items-center justify-center text-muted-foreground">
                    Nenhum dado disponível
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Table summary */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Detalhamento por Produto</CardTitle>
              </CardHeader>
              <CardContent>
                {loadingProduto ? (
                  <Skeleton className="h-[200px] w-full" />
                ) : mrrByProduto && mrrByProduto.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b">
                          <th className="text-left py-2 font-medium">Produto</th>
                          <th className="text-right py-2 font-medium">Contrato Lexos</th>
                          <th className="text-right py-2 font-medium">%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {mrrByProduto.map((item, idx) => (
                          <tr key={idx} className="border-b last:border-0">
                            <td className="py-2 flex items-center gap-2">
                              <span
                                className="w-3 h-3 rounded-sm inline-block"
                                style={{ backgroundColor: COLORS[idx % COLORS.length] }}
                              />
                              {item.produto}
                            </td>
                            <td className="text-right py-2 font-mono">
                              {formatCurrency(item.mrr)}
                            </td>
                            <td className="text-right py-2 text-muted-foreground">
                              {totalMRR > 0
                                ? ((item.mrr / totalMRR) * 100).toFixed(1)
                                : "0"}
                              %
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t font-semibold">
                          <td className="py-2">Total</td>
                          <td className="text-right py-2 font-mono">
                            {formatCurrency(totalMRR)}
                          </td>
                          <td className="text-right py-2">100%</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ) : (
                  <p className="text-muted-foreground text-center py-8">
                    Nenhum dado disponível
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Detalhamento por Agrupador</CardTitle>
              </CardHeader>
              <CardContent>
                {loadingAgrupador ? (
                  <Skeleton className="h-[200px] w-full" />
                ) : mrrByAgrupador && mrrByAgrupador.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b">
                          <th className="text-left py-2 font-medium">Agrupador</th>
                          <th className="text-right py-2 font-medium">Contrato Lexos</th>
                          <th className="text-right py-2 font-medium">%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {mrrByAgrupador.map((item, idx) => {
                          const totalAgrupador =
                            mrrByAgrupador.reduce((s, i) => s + i.mrr, 0) || 1;
                          return (
                            <tr key={idx} className="border-b last:border-0">
                              <td className="py-2 flex items-center gap-2">
                                <span
                                  className="w-3 h-3 rounded-sm inline-block"
                                  style={{
                                    backgroundColor: COLORS[idx % COLORS.length],
                                  }}
                                />
                                {item.agrupador}
                              </td>
                              <td className="text-right py-2 font-mono">
                                {formatCurrency(item.mrr)}
                              </td>
                              <td className="text-right py-2 text-muted-foreground">
                                {((item.mrr / totalAgrupador) * 100).toFixed(1)}%
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="border-t font-semibold">
                          <td className="py-2">Total</td>
                          <td className="text-right py-2 font-mono">
                            {formatCurrency(
                              mrrByAgrupador.reduce((s, i) => s + i.mrr, 0)
                            )}
                          </td>
                          <td className="text-right py-2">100%</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ) : (
                  <p className="text-muted-foreground text-center py-8">
                    Nenhum dado disponível
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Contrato Lexos por Plano */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Contrato Lexos por Plano</CardTitle>
              </CardHeader>
              <CardContent>
                {loadingPlano ? (
                  <Skeleton className="h-[300px] w-full" />
                ) : mrrByPlano && mrrByPlano.length > 0 ? (
                  <ResponsiveContainer width="100%" height={300}>
                    <BarChart data={mrrByPlano} layout="vertical" margin={{ left: 80 }}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis type="number" tickFormatter={(v: number) => `R$ ${(v / 1000).toFixed(0)}k`} />
                      <YAxis type="category" dataKey="plano" width={80} tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: number) => [`R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`, "Contrato Lexos"]} />
                      <Bar dataKey="mrr" radius={[0, 4, 4, 0]}>
                        {mrrByPlano.map((_: any, index: number) => (
                          <Cell key={index} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="text-muted-foreground text-center py-8">
                    Nenhum dado disponível. Preencha a coluna &quot;Plano&quot; no cadastro de Tipo Contrato.
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Detalhamento Contrato Lexos por Plano</CardTitle>
              </CardHeader>
              <CardContent>
                {loadingPlano ? (
                  <Skeleton className="h-[300px] w-full" />
                ) : mrrByPlano && mrrByPlano.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b">
                          <th className="text-left py-2 font-medium">Plano</th>
                          <th className="text-right py-2 font-medium">Clientes</th>
                          <th className="text-right py-2 font-medium">Contrato Lexos</th>
                          <th className="text-right py-2 font-medium">%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {mrrByPlano.map((item: any, idx: number) => {
                          const totalPlanoMRR = mrrByPlano.reduce((s: number, i: any) => s + i.mrr, 0) || 1;
                          return (
                            <tr key={idx} className="border-b last:border-0">
                              <td className="py-2 flex items-center gap-2">
                                <span className="w-3 h-3 rounded-sm inline-block" style={{ backgroundColor: COLORS[idx % COLORS.length] }} />
                                {item.plano}
                              </td>
                              <td className="text-right py-2">{item.clientes}</td>
                              <td className="text-right py-2">R$ {item.mrr.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</td>
                              <td className="text-right py-2">{((item.mrr / totalPlanoMRR) * 100).toFixed(1)}%</td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="border-t font-medium">
                          <td className="py-2">Total</td>
                          <td className="text-right py-2">{mrrByPlano.reduce((s: number, i: any) => s + i.clientes, 0)}</td>
                          <td className="text-right py-2">R$ {mrrByPlano.reduce((s: number, i: any) => s + i.mrr, 0).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</td>
                          <td className="text-right py-2">100%</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ) : (
                  <p className="text-muted-foreground text-center py-8">
                    Nenhum dado disponível
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* ==================== ABA HUB ==================== */}
        <TabsContent value="hub" className="space-y-6 mt-4">
          <Card className="border-primary/25 bg-primary/[0.025]">
            <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold">Escopo dos gráficos de MRR, churn e solicitações HUB</p>
                <p className="text-xs text-muted-foreground">Seleção aplicada ao MRR, churn total, solicitações de cancelamento por mês, churn mensal por plano e média acumulada.</p>
              </div>
              <Select value={hubMrrChannel} onValueChange={(value: "ALL" | "INBOUND" | "AR") => setHubMrrChannel(value)}>
                <SelectTrigger className="w-full sm:w-[210px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">AR + Inbound</SelectItem>
                  <SelectItem value="AR">Canal AR</SelectItem>
                  <SelectItem value="INBOUND">Canal Inbound</SelectItem>
                </SelectContent>
              </Select>
            </CardContent>
          </Card>
          <MonthlyMrrChurnCharts
            data={hubMrrChurn}
            loading={loadingHubMrrChurn}
            segmentLabel="HUB"
          />
          <HubCancellationRequestsChart
            data={hubCancellationRequests}
            loading={loadingHubCancellationRequests}
            error={errorHubCancellationRequests}
            onRetry={() => { void refetchHubCancellationRequests(); }}
          />
          <HubPlanChurnChart
            data={hubPlanChurn}
            loading={loadingHubPlanChurn}
            mode={hubPlanChurnMode}
            onModeChange={setHubPlanChurnMode}
            hiddenPlans={hiddenHubPlans}
            onTogglePlan={(plan) => setHiddenHubPlans((current) => {
              const next = new Set(current);
              if (next.has(plan)) next.delete(plan);
              else next.add(plan);
              return next;
            })}
          />
          <HubPlanChurnAverageChart
            data={hubPlanChurn}
            loading={loadingHubPlanChurn}
            startKey={hubPlanChurnStartKey}
            endKey={hubPlanChurnEndKey}
            onStartChange={setHubPlanChurnStart}
            onEndChange={setHubPlanChurnEnd}
          />
          {/* ===== ORGANIZAÇÕES ATIVAS POR MÊS (RECEITA OU FATURAMENTO) ===== */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <CardTitle className="text-base">
                    Organizações Ativas por Mês (Receita/Faturamento{includeGmvOrgsAtivas ? '/GMV' : ''})
                  </CardTitle>
                  <p className="text-xs text-muted-foreground">
                    Atividade HUB conforme contratos-pai: receita/faturamento, isenção, bonificação e aviso; residual pós-churn é excluído
                    {includeGmvOrgsAtivas ? ' e GMV também conta como atividade' : ''} (a partir de Jan/2026)
                  </p>
                </div>
                <label htmlFor="considerar-gmv-orgs-ativas" className="flex shrink-0 cursor-pointer items-center gap-2 text-sm font-medium">
                  <Checkbox
                    id="considerar-gmv-orgs-ativas"
                    checked={includeGmvOrgsAtivas}
                    onCheckedChange={(checked) => setIncludeGmvOrgsAtivas(checked === true)}
                  />
                  Considerar GMV
                </label>
              </div>
            </CardHeader>
            <CardContent>
              {loadingOrgsAtivasRF ? (
                <Skeleton className="h-[300px] w-full" />
              ) : (() => {
                const rawData = (orgsAtivasReceitaFat || []) as { mes: string; ano: number; ativos: number }[];
                const data = rawData.filter(d => d.ativos > 0);
                if (data.length === 0) return <p className="text-muted-foreground text-center py-8">Nenhum dado disponível</p>;
                const chartData = data.map((d, idx) => {
                  const prev = idx > 0 ? data[idx - 1].ativos : null;
                  const variacao = prev !== null ? d.ativos - prev : null;
                  return {
                    label: `${d.mes}/${String(d.ano).slice(2)}`,
                    ativos: d.ativos,
                    mes: d.mes,
                    ano: d.ano,
                    variacao,
                  };
                });
                return (
                  <div>
                    <p className="text-xs text-muted-foreground mb-2 text-center">Clique em uma barra para ver quem entrou e saiu</p>
                    <ResponsiveContainer width="100%" height={300}>
                      <BarChart data={chartData} margin={{ top: 20, right: 10, left: 10, bottom: 0 }} onClick={(e: any) => {
                        if (e && e.activePayload && e.activePayload[0]) {
                          const d = e.activePayload[0].payload;
                          setHubVariacaoMes({ mes: d.mes, ano: d.ano });
                        }
                      }}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip
                          content={({ active, payload, label }: any) => {
                            if (!active || !payload || !payload.length) return null;
                            const d = payload[0].payload;
                            return (
                              <div className="bg-background border border-border rounded-lg p-3 shadow-lg">
                                <p className="font-medium text-sm">{label}</p>
                                <p className="text-sm mt-1">Organizações Ativas: <span className="font-mono font-semibold">{d.ativos}</span></p>
                                {d.variacao !== null && (
                                  <p className={`text-sm mt-1 font-medium ${d.variacao >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                    Variação: {d.variacao >= 0 ? '+' : ''}{d.variacao}
                                  </p>
                                )}
                              </div>
                            );
                          }}
                        />
                        <Bar dataKey="ativos" fill="#0099CC" radius={[4, 4, 0, 0]} className="cursor-pointer">
                          <LabelList dataKey="ativos" position="top" style={{ fontSize: 11, fontWeight: 600, fill: '#333' }} />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                );
              })()}
            </CardContent>
          </Card>

          {/* ===== GMV POR MÊS - BARRAS EMPILHADAS + YoY SSS ===== */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">GMV por Mês (Maturidade de Contrato)</CardTitle>
              <p className="text-xs text-muted-foreground">Barras empilhadas por faixa de maturidade + linha de crescimento YoY Same Store Sales</p>
            </CardHeader>
            <CardContent>
              {loadingGmvSegmentado ? (
                <Skeleton className="h-[400px] w-full" />
              ) : (() => {
                if (!gmvSegmentado || gmvSegmentado.barras.length === 0) {
                  return <p className="text-muted-foreground text-center py-8">Nenhum dado disponível</p>;
                }
                // Pivot barras data into chart format
                const mesesSet = new Set<string>();
                gmvSegmentado.barras.forEach((b: any) => mesesSet.add(b.mes));
                const meses = Array.from(mesesSet).sort();
                const chartData = meses.map(mes => {
                  const maduro = gmvSegmentado.barras.find((b: any) => b.mes === mes && b.faixa === 'maduro');
                  const medio = gmvSegmentado.barras.find((b: any) => b.mes === mes && b.faixa === 'medio');
                  const novo = gmvSegmentado.barras.find((b: any) => b.mes === mes && b.faixa === 'novo');
                  const yoyItem = gmvSegmentado.yoy.find((y: any) => y.mes === mes);
                  const gmvMaduro = maduro?.gmv || 0;
                  const gmvMedio = medio?.gmv || 0;
                  const gmvNovo = novo?.gmv || 0;
                  const total = gmvMaduro + gmvMedio + gmvNovo;
                  return {
                    label: formatMonthLabel(mes),
                    mes,
                    'SSS (12+ meses)': gmvMaduro / 1000000,
                    '3 a 11 meses': gmvMedio / 1000000,
                    'Novos (< 3 meses)': gmvNovo / 1000000,
                    total: total / 1000000,
                    yoyPct: yoyItem?.yoyPct || null,
                  };
                });
                const hasYoy = chartData.some(d => d.yoyPct !== null);
                return (
                  <div>
                    <ResponsiveContainer width="100%" height={400}>
                      <ComposedChart data={chartData} margin={{ top: 20, right: 60, left: 10, bottom: 10 }}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis
                          yAxisId="left"
                          tickFormatter={(v) => `R$ ${v.toFixed(0)}M`}
                          tick={{ fontSize: 11 }}
                          width={80}
                        />
                        {hasYoy && (
                          <YAxis
                            yAxisId="right"
                            orientation="right"
                            tickFormatter={(v) => `${v}%`}
                            tick={{ fontSize: 11 }}
                            width={50}
                          />
                        )}
                        <Tooltip
                          content={({ active, payload, label }: any) => {
                            if (!active || !payload || !payload.length) return null;
                            const d = payload[0]?.payload;
                            return (
                              <div className="bg-background border border-border rounded-lg p-3 shadow-lg min-w-[200px]">
                                <p className="font-medium text-sm mb-2">{label}</p>
                                <p className="text-sm" style={{ color: '#00994D' }}>
                                  SSS (12+ meses): R$ {((d?.['SSS (12+ meses)'] || 0)).toFixed(1)}M
                                </p>
                                <p className="text-sm" style={{ color: '#0066CC' }}>
                                  3 a 11 meses: R$ {((d?.['3 a 11 meses'] || 0)).toFixed(1)}M
                                </p>
                                <p className="text-sm" style={{ color: '#FF9933' }}>
                                  Novos ({'<'} 3 meses): R$ {((d?.['Novos (< 3 meses)'] || 0)).toFixed(1)}M
                                </p>
                                <p className="text-sm font-semibold mt-1 border-t pt-1">
                                  Total: R$ {(d?.total || 0).toFixed(1)}M
                                </p>
                                {d?.yoyPct !== null && d?.yoyPct !== undefined && (
                                  <p className={`text-sm font-semibold mt-1 ${d.yoyPct >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                    YoY SSS: {d.yoyPct >= 0 ? '+' : ''}{d.yoyPct}%
                                  </p>
                                )}
                              </div>
                            );
                          }}
                        />
                        <Legend />
                        <Bar yAxisId="left" dataKey="SSS (12+ meses)" stackId="gmv" fill="#00994D" radius={[0, 0, 0, 0]} />
                        <Bar yAxisId="left" dataKey="3 a 11 meses" stackId="gmv" fill="#0066CC" radius={[0, 0, 0, 0]} />
                        <Bar yAxisId="left" dataKey="Novos (< 3 meses)" stackId="gmv" fill="#FF9933" radius={[4, 4, 0, 0]}>
                          <LabelList
                            dataKey="total"
                            position="top"
                            formatter={(v: number) => `R$ ${v.toFixed(1)}M`}
                            style={{ fontSize: 11, fontWeight: 600, fill: '#333' }}
                          />
                        </Bar>
                        {hasYoy && (
                          <Line
                            yAxisId="right"
                            type="monotone"
                            dataKey="yoyPct"
                            stroke="#111"
                            strokeWidth={2}
                            dot={{ r: 4, fill: '#111' }}
                            name="YoY Growth SSS"
                            connectNulls={false}
                          />
                        )}
                      </ComposedChart>
                    </ResponsiveContainer>
                    {!hasYoy && (
                      <p className="text-xs text-muted-foreground text-center mt-2">
                        A linha YoY Same Store Sales aparecerá quando houver dados do mesmo mês no ano anterior para comparação.
                      </p>
                    )}
                  </div>
                );
              })()}
            </CardContent>
          </Card>

          {/* Pedidos por Mês */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Pedidos por Mês</CardTitle>
              <p className="text-xs text-muted-foreground">Total de pedidos processados por mês com indicadores MoM e YoY</p>
            </CardHeader>
            <CardContent>
              {loadingPedidosMes ? (
                <Skeleton className="h-[350px] w-full" />
              ) : (() => {
                if (!pedidosPorMes || pedidosPorMes.length === 0) {
                  return <p className="text-muted-foreground text-center py-8">Nenhum dado disponível</p>;
                }
                const chartData = pedidosPorMes.map((item: any, idx: number) => {
                  const prev = idx > 0 ? pedidosPorMes[idx - 1] : null;
                  const mom = prev ? ((item.pedidos - prev.pedidos) / prev.pedidos * 100) : null;
                  // YoY: buscar mesmo mês no ano anterior
                  const [ano, m] = item.mes.split('-');
                  const yoyMes = `${parseInt(ano) - 1}-${m}`;
                  const yoyItem = pedidosPorMes.find((p: any) => p.mes === yoyMes);
                  const yoy = yoyItem ? ((item.pedidos - yoyItem.pedidos) / yoyItem.pedidos * 100) : null;
                  return {
                    label: formatMonthLabel(item.mes),
                    mes: item.mes,
                    pedidos: item.pedidos,
                    mom,
                    yoy,
                  };
                });
                return (
                  <div>
                    <ResponsiveContainer width="100%" height={350}>
                      <ComposedChart data={chartData} margin={{ top: 20, right: 60, left: 10, bottom: 10 }}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis
                          yAxisId="left"
                          tickFormatter={(v) => v >= 1000 ? `${(v/1000).toFixed(0)}k` : v.toString()}
                          tick={{ fontSize: 11 }}
                          width={60}
                        />
                        <YAxis
                          yAxisId="right"
                          orientation="right"
                          tickFormatter={(v) => `${v}%`}
                          tick={{ fontSize: 11 }}
                          width={50}
                        />
                        <Tooltip
                          content={({ active, payload, label }: any) => {
                            if (!active || !payload || !payload.length) return null;
                            const d = payload[0]?.payload;
                            return (
                              <div className="bg-background border border-border rounded-lg p-3 shadow-lg min-w-[180px]">
                                <p className="font-medium text-sm mb-2">{label}</p>
                                <p className="text-sm">Pedidos: <span className="font-semibold">{d.pedidos?.toLocaleString('pt-BR')}</span></p>
                                {d.mom !== null && (
                                  <p className={`text-sm ${d.mom >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                    MoM: {d.mom >= 0 ? '+' : ''}{d.mom.toFixed(1)}%
                                  </p>
                                )}
                                {d.yoy !== null && (
                                  <p className={`text-sm ${d.yoy >= 0 ? 'text-blue-600' : 'text-orange-600'}`}>
                                    YoY: {d.yoy >= 0 ? '+' : ''}{d.yoy.toFixed(1)}%
                                  </p>
                                )}
                              </div>
                            );
                          }}
                        />
                        <Legend />
                        <Bar yAxisId="left" dataKey="pedidos" name="Pedidos" fill="#6366f1" radius={[4, 4, 0, 0]}>
                          <LabelList
                            dataKey="pedidos"
                            position="top"
                            formatter={(v: number) => v >= 1000 ? `${(v/1000).toFixed(1)}k` : v.toString()}
                            style={{ fontSize: 10, fontWeight: 600, fill: '#333' }}
                          />
                        </Bar>
                        <Line
                          yAxisId="right"
                          type="monotone"
                          dataKey="mom"
                          stroke="#10b981"
                          strokeWidth={2}
                          dot={{ r: 3, fill: '#10b981' }}
                          name="MoM %"
                          connectNulls={false}
                        />
                        <Line
                          yAxisId="right"
                          type="monotone"
                          dataKey="yoy"
                          stroke="#f59e0b"
                          strokeWidth={2}
                          strokeDasharray="5 5"
                          dot={{ r: 3, fill: '#f59e0b' }}
                          name="YoY %"
                          connectNulls={false}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                );
              })()}
            </CardContent>
          </Card>

          {/* Filtro por período de contratação */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Filtro por Período de Contratação (Contrato Pai)</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-4 flex-wrap">
                <div className="flex items-center gap-2">
                  <label className="text-sm text-muted-foreground">De:</label>
                  <input
                    type="date"
                    value={hubDataInicio}
                    onChange={(e) => setHubDataInicio(e.target.value)}
                    className="border rounded px-2 py-1 text-sm bg-background"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-sm text-muted-foreground">Até:</label>
                  <input
                    type="date"
                    value={hubDataFim}
                    onChange={(e) => setHubDataFim(e.target.value)}
                    className="border rounded px-2 py-1 text-sm bg-background"
                  />
                </div>
                {(hubDataInicio || hubDataFim) && (
                  <Button variant="ghost" size="sm" onClick={() => { setHubDataInicio(''); setHubDataFim(''); }}>
                    Limpar filtro
                  </Button>
                )}
                {hubDecilData && (
                  <span className="text-sm text-muted-foreground ml-auto">
                    {hubDecilData.totalClientes} organizações
                  </span>
                )}
              </div>
            </CardContent>
          </Card>

          {loadingHubDecil ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Skeleton className="h-[300px]" />
              <Skeleton className="h-[300px]" />
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Decil de Produtos */}
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Distribuição por Produtos</CardTitle>
                </CardHeader>
                <CardContent>
                  {hubDecilData?.produtos && hubDecilData.produtos.length > 0 ? (
                    <div className="overflow-auto max-h-[400px]">
                      <table className="w-full text-sm">
                        <thead className="sticky top-0 bg-background">
                          <tr className="border-b">
                            <th className="text-left py-2 px-2 font-medium">Faixa (Produtos)</th>
                            <th className="text-right py-2 px-2 font-medium">Organizações</th>
                            <th className="text-right py-2 px-2 font-medium">% do Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {hubDecilData.produtos.map((row: any, i: number) => (
                            <tr key={i} className="border-b border-border/50 hover:bg-accent/30">
                              <td className="py-2 px-2">{row.faixa}</td>
                              <td className="text-right py-2 px-2 font-mono">{row.clientes}</td>
                              <td className="text-right py-2 px-2 font-mono">{row.percentual}%</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot className="border-t-2">
                          <tr className="font-medium">
                            <td className="py-2 px-2">Total</td>
                            <td className="text-right py-2 px-2">{hubDecilData.produtos.reduce((s: number, r: any) => s + r.clientes, 0)}</td>
                            <td className="text-right py-2 px-2">100%</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  ) : (
                    <p className="text-muted-foreground text-center py-8">Nenhum dado disponível</p>
                  )}
                </CardContent>
              </Card>

              {/* Decil de Anúncios */}
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Distribuição por Anúncios</CardTitle>
                </CardHeader>
                <CardContent>
                  {hubDecilData?.anuncios && hubDecilData.anuncios.length > 0 ? (
                    <div className="overflow-auto max-h-[400px]">
                      <table className="w-full text-sm">
                        <thead className="sticky top-0 bg-background">
                          <tr className="border-b">
                            <th className="text-left py-2 px-2 font-medium">Faixa (Anúncios)</th>
                            <th className="text-right py-2 px-2 font-medium">Organizações</th>
                            <th className="text-right py-2 px-2 font-medium">% do Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {hubDecilData.anuncios.map((row: any, i: number) => (
                            <tr key={i} className="border-b border-border/50 hover:bg-accent/30">
                              <td className="py-2 px-2">{row.faixa}</td>
                              <td className="text-right py-2 px-2 font-mono">{row.clientes}</td>
                              <td className="text-right py-2 px-2 font-mono">{row.percentual}%</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot className="border-t-2">
                          <tr className="font-medium">
                            <td className="py-2 px-2">Total</td>
                            <td className="text-right py-2 px-2">{hubDecilData.anuncios.reduce((s: number, r: any) => s + r.clientes, 0)}</td>
                            <td className="text-right py-2 px-2">100%</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  ) : (
                    <p className="text-muted-foreground text-center py-8">Nenhum dado disponível</p>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {/* ===== DISTRIBUIÇÃO DE CATEGORIAS PRINCIPAIS ===== */}
          <Card className="mt-8">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base">Distribuição por Categoria Principal</CardTitle>
                  <p className="text-xs text-muted-foreground">Quantidade e % de organizações por categoria principal de produtos vendidos</p>
                </div>
                {canExport && distribuicaoCategorias && distribuicaoCategorias.categorias.length > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const headers = ['Categoria', 'Organizações', '% do Total'];
                      const rows = distribuicaoCategorias.categorias.map((c: any) => [c.categoriaRaiz, c.clientes, c.percentual + '%']);
                      const tsv = [headers.join('\t'), ...rows.map((r: any) => r.join('\t'))].join('\n');
                      navigator.clipboard.writeText(tsv);
                      toast.success('Tabela copiada!');
                    }}
                  >
                    <ClipboardCopy className="w-3 h-3 mr-1" /> Copiar
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {loadingDistCategorias ? (
                <Skeleton className="h-[200px] w-full" />
              ) : distribuicaoCategorias && distribuicaoCategorias.categorias.length > 0 ? (
                <div className="overflow-auto max-h-[400px]">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-background">
                      <tr className="border-b">
                        <th className="text-left py-2 px-2">#</th>
                        <th className="text-left py-2 px-2">Categoria</th>
                        <th className="text-right py-2 px-2">Organizações</th>
                        <th className="text-right py-2 px-2">% do Total</th>
                        <th className="text-left py-2 px-2 w-[200px]">Distribuição</th>
                      </tr>
                    </thead>
                    <tbody>
                      {distribuicaoCategorias.categorias.map((cat: any, i: number) => (
                        <tr key={i} className="border-b border-border/50 hover:bg-accent/30">
                          <td className="py-2 px-2 text-muted-foreground">{i + 1}</td>
                          <td className="py-2 px-2 font-medium">{cat.categoriaRaiz}</td>
                          <td className="text-right py-2 px-2 tabular-nums">{cat.clientes}</td>
                          <td className="text-right py-2 px-2 tabular-nums">{cat.percentual}%</td>
                          <td className="py-2 px-2">
                            <div className="h-2 bg-muted rounded-full overflow-hidden">
                              <div
                                className="h-full bg-primary rounded-full"
                                style={{ width: `${Math.min(100, cat.percentual)}%` }}
                              />
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="font-medium">
                        <td className="py-2 px-2"></td>
                        <td className="py-2 px-2">Total</td>
                        <td className="text-right py-2 px-2 tabular-nums">{distribuicaoCategorias.total}</td>
                        <td className="text-right py-2 px-2">100%</td>
                        <td></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              ) : (
                <p className="text-muted-foreground text-center py-8">Nenhum dado de categoria importado. Importe via Contratos &gt; Importação Categorias.</p>
              )}
            </CardContent>
          </Card>



          {/* ===== GRÁFICOS POR CANAL ===== */}
          <div className="mt-8">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold">Análise por Canal</h3>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* GMV por Canal - Barras Horizontais */}
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">GMV por Canal {gmvByCanal && 'periodo' in gmvByCanal ? <span className="text-muted-foreground text-sm font-normal">({(gmvByCanal as any).periodo})</span> : ''}</CardTitle>
                </CardHeader>
                <CardContent>
                  {loadingGmvCanal ? (
                    <Skeleton className="h-[350px] w-full" />
                  ) : (() => {
                    const gmvData = gmvByCanal && 'data' in gmvByCanal ? (gmvByCanal as any).data : (gmvByCanal || []);
                    const gmvPeriodo = gmvByCanal && 'periodo' in gmvByCanal ? (gmvByCanal as any).periodo : '';
                    const filtered = gmvData;
                    const total = filtered.reduce((s: number, c: any) => s + c.gmvTotal, 0);
                    if (filtered.length === 0) return <p className="text-muted-foreground text-center py-8">Nenhum dado disponível</p>;
                    return (
                      <div className="overflow-auto max-h-[400px]">
                        <table className="w-full text-sm">
                          <thead className="sticky top-0 bg-background">
                            <tr className="border-b">
                              <th className="text-left py-2 px-2 font-medium">Canal</th>
                              <th className="text-right py-2 px-2 font-medium">GMV</th>
                              <th className="text-right py-2 px-2 font-medium">%</th>
                              <th className="text-left py-2 px-2 font-medium w-[140px]"></th>
                            </tr>
                          </thead>
                          <tbody>
                            {filtered.map((row: any, i: number) => {
                              const pct = total > 0 ? ((row.gmvTotal / total) * 100).toFixed(1) : '0.0';
                              return (
                                <tr key={i} className="border-b border-border/50 hover:bg-accent/30">
                                  <td className="py-2 px-2 font-medium">{row.canal}</td>
                                  <td className="text-right py-2 px-2 font-mono text-xs">{formatCurrency(row.gmvTotal)}</td>
                                  <td className="text-right py-2 px-2 font-mono">{pct}%</td>
                                  <td className="py-2 px-2">
                                    <div className="w-full bg-muted rounded-full h-2.5">
                                      <div
                                        className="h-2.5 rounded-full transition-all"
                                        style={{ width: `${Math.min(Number(pct), 100)}%`, backgroundColor: COLORS[i % COLORS.length] }}
                                      />
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          <tfoot className="border-t-2">
                            <tr className="font-medium">
                              <td className="py-2 px-2">Total</td>
                              <td className="text-right py-2 px-2 font-mono text-xs">{formatCurrency(total)}</td>
                              <td className="text-right py-2 px-2">100%</td>
                              <td></td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    );
                  })()}
                </CardContent>
              </Card>

              {/* % Clientes Ativos por Canal */}
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Organizações Ativas por Canal {clientesByCanal && 'periodo' in clientesByCanal ? <span className="text-muted-foreground text-sm font-normal">({(clientesByCanal as any).periodo})</span> : ''}</CardTitle>
                </CardHeader>
                <CardContent>
                  {loadingClientesCanal ? (
                    <Skeleton className="h-[350px] w-full" />
                  ) : (() => {
                    const cliData = clientesByCanal && 'data' in clientesByCanal ? (clientesByCanal as any).data : (clientesByCanal || []);
                    const cliPeriodo = clientesByCanal && 'periodo' in clientesByCanal ? (clientesByCanal as any).periodo : '';
                    const cliTotalAtivos = clientesByCanal && 'totalAtivos' in clientesByCanal ? (clientesByCanal as any).totalAtivos : 0;
                    const filtered = cliData;
                    if (filtered.length === 0) return <p className="text-muted-foreground text-center py-8">Nenhum dado disponível</p>;
                    return (
                      <div className="overflow-auto max-h-[400px]">
                        <table className="w-full text-sm">
                          <thead className="sticky top-0 bg-background">
                            <tr className="border-b">
                              <th className="text-left py-2 px-2 font-medium">Canal</th>
                              <th className="text-right py-2 px-2 font-medium">Organizações</th>
                              <th className="text-right py-2 px-2 font-medium">%</th>
                              <th className="text-left py-2 px-2 font-medium w-[140px]"></th>
                            </tr>
                          </thead>
                          <tbody>
                            {filtered.map((row: any, i: number) => (
                              <tr key={i} className="border-b border-border/50 hover:bg-accent/30">
                                <td className="py-2 px-2 font-medium">{row.canal}</td>
                                <td className="text-right py-2 px-2 font-mono">{row.clientes}</td>
                                <td className="text-right py-2 px-2 font-mono">{row.percentual}%</td>
                                <td className="py-2 px-2">
                                  <div className="w-full bg-muted rounded-full h-2.5">
                                    <div
                                      className="h-2.5 rounded-full transition-all"
                                      style={{ width: `${Math.min(row.percentual, 100)}%`, backgroundColor: COLORS[i % COLORS.length] }}
                                    />
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>

                        </table>
                      </div>
                    );
                  })()}
                </CardContent>
              </Card>
            </div>

            {/* Evolução GMV por Canal - Stacked Area Chart */}
            <Card className="mt-6">
              <CardHeader className="pb-3 flex flex-row items-center justify-between">
                <CardTitle className="text-base">Evolução do GMV por Canal (Empilhado)</CardTitle>
                {gmvByCanalTimeline && (gmvByCanalTimeline as any[]).length > 0 && (
                  <MultiSelect
                    options={[...new Set((gmvByCanalTimeline as any[]).map((r: any) => r.canal))]}
                    selected={selectedCanais}
                    onChange={setSelectedCanais}
                    placeholder="Filtrar canais"
                    searchPlaceholder="Buscar canal..."
                  />
                )}
              </CardHeader>
              <CardContent>
                {loadingGmvTimeline ? (
                  <Skeleton className="h-[400px] w-full" />
                ) : (() => {
                  const raw = gmvByCanalTimeline || [];
                  const canais = [...new Set(raw.map((r: any) => r.canal))] as string[];
                  const filteredCanais = canais.filter((c: string) =>
                    selectedCanais.length === 0 || selectedCanais.includes(c)
                  );
                  if (filteredCanais.length === 0) return <p className="text-muted-foreground text-center py-8">Nenhum dado disponível</p>;

                  const MES_ORDER = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
                  const timeKeys = [...new Set(raw.map((r: any) => `${r.mes}/${r.ano}`))] as string[];
                  timeKeys.sort((a: string, b: string) => {
                    const [mA, yA] = a.split('/');
                    const [mB, yB] = b.split('/');
                    if (Number(yA) !== Number(yB)) return Number(yA) - Number(yB);
                    return MES_ORDER.indexOf(mA) - MES_ORDER.indexOf(mB);
                  });

                  const chartData = timeKeys.map((key: string) => {
                    const [mes, ano] = key.split('/');
                    const point: any = { label: `${mes}/${String(ano).slice(2)}` };
                    let total = 0;
                    filteredCanais.forEach((canal: string) => {
                      const match = raw.find((r: any) => r.canal === canal && r.mes === mes && r.ano === Number(ano));
                      const val = match ? match.gmv : 0;
                      point[canal] = val;
                      total += val;
                    });
                    point._total = total;
                    return point;
                  });

                  return (
                    <ResponsiveContainer width="100%" height={400}>
                      <AreaChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis tickFormatter={(v) => `R$ ${(v / 1000000).toFixed(1)}M`} tick={{ fontSize: 11 }} />
                        <Tooltip
                          content={({ active, payload, label }: any) => {
                            if (!active || !payload || !payload.length) return null;
                            const total = payload.reduce((s: number, p: any) => s + (p.value || 0), 0);
                            // Sort by value descending
                            const sorted = [...payload].sort((a: any, b: any) => (b.value || 0) - (a.value || 0));
                            return (
                              <div className="bg-background border border-border rounded-lg p-3 shadow-lg max-h-[300px] overflow-auto">
                                <p className="font-medium text-sm mb-1">{label}</p>
                                <p className="text-xs text-muted-foreground mb-2">Total: {formatCurrency(total)}</p>
                                {sorted.map((entry: any, idx: number) => {
                                  const pct = total > 0 ? ((entry.value / total) * 100).toFixed(1) : '0.0';
                                  return (
                                    <div key={idx} className="flex items-center justify-between gap-4 text-xs py-0.5">
                                      <span className="flex items-center gap-1.5">
                                        <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: entry.color }} />
                                        {entry.name}
                                      </span>
                                      <span className="font-mono whitespace-nowrap">
                                        {formatCurrency(entry.value)} ({pct}%)
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          }}
                        />
                        <Legend />
                        {filteredCanais.map((canal: string, idx: number) => (
                          <Area
                            key={canal}
                            type="monotone"
                            dataKey={canal}
                            stackId="1"
                            stroke={COLORS[idx % COLORS.length]}
                            fill={COLORS[idx % COLORS.length]}
                            fillOpacity={0.7}
                          />
                        ))}
                      </AreaChart>
                    </ResponsiveContainer>
                  );
                })()}
              </CardContent>
            </Card>
          </div>

        </TabsContent>

        {/* ==================== ABA ERP ==================== */}
        <TabsContent value="erp" className="space-y-6 mt-4">
          <MonthlyMrrChurnCharts data={erpMrrChurn} loading={loadingErpMrrChurn} segmentLabel="ERP" />
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">ERPs Ativos por Mês</CardTitle>
              <p className="text-xs text-muted-foreground">Clientes ERP ativos conforme contratos-pai, incluindo isenção, bonificação e aviso; residual pós-churn é excluído</p>
            </CardHeader>
            <CardContent>
              {loadingErpsAtivos ? (
                <Skeleton className="h-[300px] w-full" />
              ) : (() => {
                const data = (erpsAtivosPorMes || []) as { mes: string; ano: number; ativos: number }[];
                if (data.length === 0) return <p className="text-muted-foreground text-center py-8">Nenhum dado disponível</p>;
                const chartData = data.map((d, idx) => {
                  const prev = idx > 0 ? data[idx - 1].ativos : null;
                  const variacao = prev !== null ? d.ativos - prev : null;
                  return {
                    label: `${d.mes}/${String(d.ano).slice(2)}`,
                    ativos: d.ativos,
                    variacao,
                  };
                });
                return (
                  <ResponsiveContainer width="100%" height={300}>
                    <BarChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip
                        content={({ active, payload, label }: any) => {
                          if (!active || !payload || !payload.length) return null;
                          const d = payload[0].payload;
                          return (
                            <div className="bg-background border border-border rounded-lg p-3 shadow-lg">
                              <p className="font-medium text-sm">{label}</p>
                              <p className="text-sm mt-1">Clientes Ativos: <span className="font-mono font-semibold">{d.ativos}</span></p>
                              {d.variacao !== null && (
                                <p className={`text-sm mt-1 font-medium ${d.variacao >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                  Variação: {d.variacao >= 0 ? '+' : ''}{d.variacao}
                                </p>
                              )}
                            </div>
                          );
                        }}
                      />
                      <Bar dataKey="ativos" fill="#00994D" radius={[4, 4, 0, 0]}>
                        <LabelList dataKey="ativos" position="top" style={{ fontSize: 11, fontWeight: 600, fill: '#333' }} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                );
              })()}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ==================== ABA GMV ORGANIZAÇÕES ==================== */}
        <TabsContent value="gmv-orgs" className="space-y-6 mt-4">
          <GmvOrganizacoes />
        </TabsContent>
      </Tabs>

      {/* Waterfall Drill-Down Modal */}
      <Dialog open={!!wfDrillDown} onOpenChange={(open) => !open && setWfDrillDown(null)}>
        <DialogContent className="max-w-6xl sm:max-w-none w-[95vw]" style={{ maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {wfDrillDown && (
                <>
                  <span
                    className="w-3 h-3 rounded-sm inline-block"
                    style={{ backgroundColor: WATERFALL_COLORS[
                      Object.entries(WATERFALL_COMPONENTE_MAP).find(([, v]) => v === wfDrillDown.componente)?.[0] || ''
                    ] || '#888' }}
                  />
                  {Object.entries(WATERFALL_COMPONENTE_MAP).find(([, v]) => v === wfDrillDown.componente)?.[0] || ''}
                  {' — '}
                  {formatMonthLabel(wfDrillDown.mesInicial)} → {formatMonthLabel(wfDrillDown.mesFinal)}
                </>
              )}
            </DialogTitle>
          </DialogHeader>
          {canExport && wfDrillDownData && wfDrillDownData.length > 0 && (
            <div className="flex justify-end px-4 pb-2">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs"
                onClick={() => {
                  const isOrgView = wfDrillDown?.componente === 'churn' || wfDrillDown?.componente === 'novasVendas';
                  if (isOrgView) {
                    const headers = ['Organização / Cliente', 'Tipos de Contrato', 'Clientes', 'Valor Inicial', 'Valor Final', 'Diferença'];
                    const rows = wfDrillDownData.map(item => [
                      item.organizacaoNome || item.nome || item.codigoT,
                      (item.tiposContrato || []).join(', ') || item.tipoContrato || '',
                      String(item.clientesCount ?? 1),
                      formatNumberForExport(item.valorInicial),
                      formatNumberForExport(item.valorFinal),
                      formatNumberForExport(item.diferenca),
                    ]);
                    copyTableToClipboard(headers, rows);
                  } else {
                    const headers = ['Cliente', 'Tipo Contrato', 'Valor Inicial', 'Valor Final', 'Diferença', 'Componente'];
                    const rows = wfDrillDownData.map(item => [
                      item.nome || item.codigoT,
                      item.tipoContrato || '',
                      formatNumberForExport(item.valorInicial),
                      formatNumberForExport(item.valorFinal),
                      formatNumberForExport(item.diferenca),
                      item.componente || '',
                    ]);
                    copyTableToClipboard(headers, rows);
                  }
                }}
              >
                <ClipboardCopy className="w-3.5 h-3.5" />
                Copiar para área de transferência
              </Button>
            </div>
          )}
          <div className="flex-1 min-h-0 overflow-y-auto drill-down-scroll">
            {loadingWfDrillDown ? (
              <div className="space-y-2 p-4">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
              </div>
            ) : wfDrillDownData && wfDrillDownData.length > 0 ? (
              <div className="h-full drill-down-scroll">
                <div className="min-w-[900px]">
                  {(wfDrillDown?.componente === 'churn' || wfDrillDown?.componente === 'novasVendas') ? (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="min-w-[250px]">Organização / Cliente</TableHead>
                          <TableHead className="min-w-[180px]">Tipos de Contrato</TableHead>
                          <TableHead className="text-right min-w-[80px]">Clientes</TableHead>
                          <TableHead className="text-right min-w-[120px]">Valor Inicial</TableHead>
                          <TableHead className="text-right min-w-[120px]">Valor Final</TableHead>
                          <TableHead className="text-right min-w-[120px]">Diferença</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {wfDrillDownData.map((item, idx) => (
                          <TableRow key={idx}>
                            <TableCell>
                              {item.organizacaoNome ? (
                                <div>
                                  <div className="font-medium text-foreground flex items-center gap-1.5">
                                    <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-primary/10 text-primary text-[10px] font-bold">O</span>
                                    {item.organizacaoNome}
                                  </div>
                                  <div className="text-xs text-muted-foreground mt-0.5">
                                    {item.clientesCount} {(item.clientesCount || 0) === 1 ? 'cliente' : 'clientes'} vinculados
                                  </div>
                                </div>
                              ) : (
                                <a
                                  href={`/?search=${encodeURIComponent(item.codigoT)}&expand=${encodeURIComponent(item.codigoT)}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="font-medium text-primary hover:underline cursor-pointer"
                                >
                                  {item.nome || item.codigoT}
                                </a>
                              )}
                              {!item.organizacaoNome && item.nomeFantasia && (
                                <div className="text-xs text-muted-foreground">{item.nomeFantasia}</div>
                              )}
                              {!item.organizacaoNome && (
                                <div className="text-xs text-muted-foreground/60 italic">Sem organização</div>
                              )}
                            </TableCell>
                            <TableCell className="text-sm">
                              {item.tiposContrato && item.tiposContrato.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {item.tiposContrato.map((tipo, i) => (
                                    <span key={i} className="text-xs px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                                      {tipo}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-xs text-muted-foreground">{item.tipoContrato}</span>
                              )}
                            </TableCell>
                            <TableCell className="text-right font-mono text-sm">
                              {item.clientesCount ?? 1}
                            </TableCell>
                            <TableCell className="text-right font-mono text-sm">
                              {formatCurrency(item.valorInicial)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-sm">
                              {formatCurrency(item.valorFinal)}
                            </TableCell>
                            <TableCell className={`text-right font-mono text-sm font-semibold ${
                              item.diferenca < 0 ? 'text-red-600' : item.diferenca > 0 ? 'text-green-700' : ''
                            }`}>
                              {item.diferenca > 0 ? '+' : ''}{formatCurrency(item.diferenca)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="min-w-[200px]">Cliente</TableHead>
                          <TableHead className="min-w-[140px]">Tipo Contrato</TableHead>
                          <TableHead className="text-right min-w-[120px]">Valor Inicial</TableHead>
                          <TableHead className="text-right min-w-[120px]">Valor Final</TableHead>
                          <TableHead className="text-right min-w-[120px]">Diferença</TableHead>
                          <TableHead className="min-w-[100px]">Componente</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {wfDrillDownData.map((item, idx) => (
                          <TableRow key={idx}>
                            <TableCell>
                              <a
                                href={`/?search=${encodeURIComponent(item.codigoT)}&expand=${encodeURIComponent(item.codigoT)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-medium text-primary hover:underline cursor-pointer"
                              >
                                {item.nome || item.codigoT}
                              </a>
                              {item.nomeFantasia && (
                                <div className="text-xs text-muted-foreground">{item.nomeFantasia}</div>
                              )}
                            </TableCell>
                            <TableCell className="text-sm">{item.tipoContrato}</TableCell>
                            <TableCell className="text-right font-mono text-sm">
                              {formatCurrency(item.valorInicial)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-sm">
                              {formatCurrency(item.valorFinal)}
                            </TableCell>
                            <TableCell className={`text-right font-mono text-sm font-semibold ${
                              item.diferenca < 0 ? 'text-red-600' : item.diferenca > 0 ? 'text-green-700' : ''
                            }`}>
                              {item.diferenca > 0 ? '+' : ''}{formatCurrency(item.diferenca)}
                            </TableCell>
                            <TableCell>
                              <span className={`text-xs px-2 py-0.5 rounded-full ${
                                item.componente === 'Churn' ? 'bg-red-100 text-red-800' :
                                item.componente === 'Novas Vendas' ? 'bg-green-100 text-green-800' :
                                item.componente === 'Retração' ? 'bg-orange-100 text-orange-800' :
                                item.componente === 'Expansão' ? 'bg-blue-100 text-blue-800' :
                                'bg-gray-100 text-gray-800'
                              }`}>
                                {item.componente}
                              </span>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </div>
              </div>
            ) : (
              <div className="text-center text-muted-foreground py-8">
                Nenhum registro encontrado para este componente
              </div>
            )}
            {wfDrillDownData && wfDrillDownData.length > 0 && (
              <div className="border-t p-3 text-sm font-medium text-right">
                Total diferença: <span className={`font-mono ${
                  wfDrillDownData.reduce((s, i) => s + i.diferenca, 0) < 0 ? 'text-red-600' : 'text-green-700'
                }`}>
                  {formatCurrency(wfDrillDownData.reduce((s, i) => s + i.diferenca, 0))}
                </span>
                {(wfDrillDown?.componente === 'churn' || wfDrillDown?.componente === 'novasVendas')
                  ? ` (${wfDrillDownData.length} ${wfDrillDownData.length === 1 ? 'organização' : 'organizações'}, ${wfDrillDownData.reduce((s, i) => s + (i.clientesCount ?? 1), 0)} clientes)`
                  : ` (${wfDrillDownData.length} ${wfDrillDownData.length === 1 ? 'cliente' : 'clientes'})`
                }
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Drill-down Modal for Movements */}
      <Dialog open={!!drillDown} onOpenChange={(open) => !open && setDrillDown(null)}>
        <DialogContent className="max-w-6xl sm:max-w-none w-[95vw]" style={{ maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span
                className="w-3 h-3 rounded-sm inline-block"
                style={{ backgroundColor: drillDown ? TIPO_COLORS[drillDown.tipo] : undefined }}
              />
              {drillDown ? `${TIPO_LABELS[drillDown.tipo]} — ${formatMonthLabel(drillDown.mes)}` : ''}
            </DialogTitle>
          </DialogHeader>
          {canExport && detailData && detailData.length > 0 && (
            <div className="flex justify-end px-4 pb-2">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs"
                onClick={() => {
                  const headers = ['Cliente', 'Plano', 'Contrato Lexos', 'Data Assinatura', 'Data Situação', 'Status'];
                  const rows = detailData.map(item => [
                    item.nome || item.codigoT,
                    item.plano || '',
                    formatNumberForExport(item.mrrTotal),
                    item.dataAssinatura ? new Date(item.dataAssinatura + 'T00:00:00').toLocaleDateString('pt-BR') : '',
                    item.dataSituacao ? new Date(item.dataSituacao + 'T00:00:00').toLocaleDateString('pt-BR') : '',
                    item.statusContrato || '',
                  ]);
                  copyTableToClipboard(headers, rows);
                }}
              >
                <ClipboardCopy className="w-3.5 h-3.5" />
                Copiar para área de transferência
              </Button>
            </div>
          )}
          <div className="flex-1 min-h-0 overflow-y-auto drill-down-scroll">
            {loadingDetail ? (
              <div className="space-y-2 p-4">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
              </div>
            ) : detailData && detailData.length > 0 ? (
              <div className="h-full drill-down-scroll">
                <div className="min-w-[900px]">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="min-w-[200px]">Cliente</TableHead>
                        <TableHead className="min-w-[140px]">Plano</TableHead>
                        <TableHead className="text-right min-w-[120px]">Contrato Lexos</TableHead>
                        <TableHead className="min-w-[120px]">Data Assinatura</TableHead>
                        <TableHead className="min-w-[120px]">Data Situação</TableHead>
                        <TableHead className="min-w-[100px]">Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {detailData.map((item, idx) => (
                        <TableRow key={idx}>
                          <TableCell>
                            <a
                              href={`/?search=${encodeURIComponent(item.codigoT)}&expand=${encodeURIComponent(item.codigoT)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-medium text-primary hover:underline cursor-pointer"
                            >
                              {item.nome || item.codigoT}
                            </a>
                            {item.nomeFantasia && (
                              <div className="text-xs text-muted-foreground">{item.nomeFantasia}</div>
                            )}
                          </TableCell>
                          <TableCell>
                            <span className={`text-sm ${item.plano === 'Plano não Identificado' ? 'text-muted-foreground italic' : 'font-medium'}`}>
                              {item.plano}
                            </span>
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {formatCurrency(item.mrrTotal)}
                          </TableCell>
                          <TableCell className="text-sm">
                            {item.plano !== 'Plano não Identificado' && item.dataAssinatura ? new Date(item.dataAssinatura + 'T00:00:00').toLocaleDateString('pt-BR') : <span className="text-muted-foreground italic">{item.plano === 'Plano não Identificado' ? 'N/A' : '-'}</span>}
                          </TableCell>
                          <TableCell className="text-sm">
                            {item.plano !== 'Plano não Identificado' && item.dataSituacao ? new Date(item.dataSituacao + 'T00:00:00').toLocaleDateString('pt-BR') : <span className="text-muted-foreground italic">{item.plano === 'Plano não Identificado' ? 'N/A' : '-'}</span>}
                          </TableCell>
                          <TableCell>
                            {item.plano !== 'Plano não Identificado' && item.statusContrato ? (
                              <span className={`text-xs px-2 py-0.5 rounded-full ${
                                item.statusContrato === 'ATIVO' ? 'bg-green-100 text-green-800' :
                                item.statusContrato === 'CANCELADO' ? 'bg-red-100 text-red-800' :
                                item.statusContrato === 'SUSPENSO' ? 'bg-yellow-100 text-yellow-800' :
                                'bg-blue-100 text-blue-800'
                              }`}>
                                {item.statusContrato}
                              </span>
                            ) : (
                              <span className="text-xs text-muted-foreground italic">{item.plano === 'Plano não Identificado' ? 'N/A' : '-'}</span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            ) : (
              <div className="text-center text-muted-foreground py-8">
                Nenhum cliente encontrado para este período
              </div>
            )}
            {detailData && detailData.length > 0 && (
              <div className="border-t p-3 text-sm font-medium text-right">
                Total: {formatCurrency(detailData.reduce((s, i) => s + i.mrrTotal, 0))} ({detailData.length} {detailData.length === 1 ? 'cliente' : 'clientes'})
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog de Variação de Ativos Hub por Mês */}
      <Dialog open={!!hubVariacaoMes} onOpenChange={(open) => { if (!open) setHubVariacaoMes(null); }}>
        <DialogContent className="max-w-5xl sm:max-w-none w-[90vw]" style={{ maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              Variação de Organizações Ativas
              {hubVariacaoData && (
                <span className="text-muted-foreground font-normal text-sm">
                  {hubVariacaoData.mesAnterior} → {hubVariacaoData.mesAtual}
                </span>
              )}
            </DialogTitle>
          </DialogHeader>
          {canExport && hubVariacaoData && (hubVariacaoData.entraram.length > 0 || hubVariacaoData.sairam.length > 0) && (
            <div className="flex justify-end px-4 pb-2">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs"
                onClick={() => {
                  const headers = ['Tipo', 'Tenant ID', 'Organização', 'Clientes'];
                  const rows = [
                    ...hubVariacaoData.entraram.map(item => ['Entrou', item.tenant_id, item.nome_organizacao, item.nomes_clientes]),
                    ...hubVariacaoData.sairam.map(item => ['Saiu', item.tenant_id, item.nome_organizacao, item.nomes_clientes]),
                  ];
                  copyTableToClipboard(headers, rows);
                }}
              >
                <ClipboardCopy className="w-3.5 h-3.5" />
                Copiar para área de transferência
              </Button>
            </div>
          )}
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
            {loadingHubVariacao ? (
              <div className="space-y-2 p-4">
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
              </div>
            ) : hubVariacaoData ? (
              <div className="space-y-6 p-4">
                {/* Resumo */}
                <div className="flex gap-4">
                  <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-green-50 border border-green-200">
                    <span className="text-green-700 font-semibold text-lg">+{hubVariacaoData.entraram.length}</span>
                    <span className="text-green-700 text-sm">entraram</span>
                  </div>
                  <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-red-50 border border-red-200">
                    <span className="text-red-700 font-semibold text-lg">-{hubVariacaoData.sairam.length}</span>
                    <span className="text-red-700 text-sm">saíram</span>
                  </div>
                  <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-muted border">
                    <span className="font-semibold text-lg">{hubVariacaoData.entraram.length - hubVariacaoData.sairam.length >= 0 ? '+' : ''}{hubVariacaoData.entraram.length - hubVariacaoData.sairam.length}</span>
                    <span className="text-sm text-muted-foreground">líquido</span>
                  </div>
                </div>

                {/* Tabela Saíram */}
                {hubVariacaoData.sairam.length > 0 && (
                  <div>
                    <h4 className="font-semibold text-red-700 mb-2 flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-red-500"></span>
                      Saíram ({hubVariacaoData.sairam.length})
                    </h4>
                    <div className="border rounded-lg overflow-hidden">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-[100px]">Tenant ID</TableHead>
                            <TableHead>Organização</TableHead>
                            <TableHead>Clientes</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {hubVariacaoData.sairam.map((item) => (
                            <TableRow
                              key={item.tenant_id}
                              className="cursor-pointer hover:bg-muted/50 transition-colors"
                              onClick={() => window.open(`/organizacoes-hub?expand=${item.tenant_id}`, '_blank')}
                            >
                              <TableCell className="font-mono text-xs">{item.tenant_id}</TableCell>
                              <TableCell className="font-medium text-primary hover:underline">{item.nome_organizacao}</TableCell>
                              <TableCell className="text-sm text-muted-foreground">{item.nomes_clientes || '-'}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                )}

                {/* Tabela Entraram */}
                {hubVariacaoData.entraram.length > 0 && (
                  <div>
                    <h4 className="font-semibold text-green-700 mb-2 flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-green-500"></span>
                      Entraram ({hubVariacaoData.entraram.length})
                    </h4>
                    <div className="border rounded-lg overflow-hidden">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-[100px]">Tenant ID</TableHead>
                            <TableHead>Organização</TableHead>
                            <TableHead>Clientes</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {hubVariacaoData.entraram.map((item) => (
                            <TableRow
                              key={item.tenant_id}
                              className="cursor-pointer hover:bg-muted/50 transition-colors"
                              onClick={() => window.open(`/organizacoes-hub?expand=${item.tenant_id}`, '_blank')}
                            >
                              <TableCell className="font-mono text-xs">{item.tenant_id}</TableCell>
                              <TableCell className="font-medium text-primary hover:underline">{item.nome_organizacao}</TableCell>
                              <TableCell className="text-sm text-muted-foreground">{item.nomes_clientes || '-'}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                )}

                {hubVariacaoData.entraram.length === 0 && hubVariacaoData.sairam.length === 0 && (
                  <p className="text-muted-foreground text-center py-8">Nenhuma variação entre os meses (ou este é o primeiro mês disponível)</p>
                )}
              </div>
            ) : (
              <p className="text-muted-foreground text-center py-8">Selecione um mês no gráfico para ver a variação</p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
