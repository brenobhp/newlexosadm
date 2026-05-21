import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { MultiSelect } from "@/components/MultiSelect";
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
  LineChart,
  Line,
  Area,
  AreaChart,
} from "recharts";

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

function MovementsTooltip({ active, payload, label, onDrillDown }: any) {
  if (active && payload && payload.length) {
    const dataPoint = payload[0]?.payload;
    const mes = dataPoint?.mes;
    return (
      <div className="bg-background border border-border rounded-lg p-3 shadow-lg min-w-[200px]">
        <p className="font-medium text-sm mb-2">{label}</p>
        {payload.map((entry: any, idx: number) => (
          <p key={idx} className="text-sm" style={{ color: entry.color }}>
            {entry.name}: {formatCurrency(Math.abs(entry.value) || 0)}
          </p>
        ))}
        {mes && (
          <div className="flex gap-1 mt-3 pt-2 border-t border-border">
            <button
              onClick={(e) => { e.stopPropagation(); onDrillDown('newMRR', mes); }}
              className="text-xs px-2 py-1 rounded bg-green-100 text-green-800 hover:bg-green-200 transition-colors font-medium"
            >
              New MRR
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); onDrillDown('churn', mes); }}
              className="text-xs px-2 py-1 rounded bg-red-100 text-red-800 hover:bg-red-200 transition-colors font-medium"
            >
              Churn
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); onDrillDown('expansion', mes); }}
              className="text-xs px-2 py-1 rounded bg-blue-100 text-blue-800 hover:bg-blue-200 transition-colors font-medium"
            >
              Expansion
            </button>
          </div>
        )}
      </div>
    );
  }
  return null;
}

function formatMonthLabel(mes: string) {
  // "2026-01" -> "Jan/26"
  const [y, m] = mes.split('-');
  const months = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  return `${months[parseInt(m) - 1]}/${y.slice(2)}`;
}

const TIPO_LABELS: Record<string, string> = {
  newMRR: 'New MRR',
  churn: 'Churn',
  expansion: 'Expansion',
};

const TIPO_COLORS: Record<string, string> = {
  newMRR: '#00994D',
  churn: '#CC3333',
  expansion: '#0066CC',
};

export default function Analytics() {
  const [drillDown, setDrillDown] = useState<{ tipo: 'newMRR' | 'churn' | 'expansion'; mes: string } | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const [selectedErps, setSelectedErps] = useState<string[]>([]);

  const { data: mrrByProduto, isLoading: loadingProduto, error: errorProduto, refetch: refetchProduto } =
    trpc.analytics.mrrByProduto.useQuery();
  const { data: mrrByAgrupador, isLoading: loadingAgrupador, error: errorAgrupador, refetch: refetchAgrupador } =
    trpc.analytics.mrrByAgrupador.useQuery();
  const { data: mrrByPlano, isLoading: loadingPlano } =
    trpc.analytics.mrrByPlano.useQuery();
  const { data: receitaMensal, isLoading: loadingReceita, error: errorReceita, refetch: refetchReceita } =
    trpc.analytics.receitaMensal.useQuery();
  const { data: mrrMensal, isLoading: loadingMrrMensal, error: errorMrrMensal, refetch: refetchMrrMensal } =
    trpc.analytics.mrrMensal.useQuery();
  const { data: mrrMovements, isLoading: loadingMovements, error: errorMovements, refetch: refetchMovements } =
    trpc.analytics.mrrMovements.useQuery();
  const { data: detailData, isLoading: loadingDetail } =
    trpc.analytics.mrrMovementDetail.useQuery(
      { tipo: drillDown?.tipo || 'newMRR', mes: drillDown?.mes || '2026-01' },
      { enabled: !!drillDown }
    );
  const { data: distinctErps } = trpc.analytics.distinctErps.useQuery();
  const { data: gmvDistribution, isLoading: loadingGmvDist } =
    trpc.analytics.gmvDistribution.useQuery(
      { erps: selectedErps.length > 0 ? selectedErps : undefined }
    );

  const totalMRR = mrrByProduto?.reduce((sum, item) => sum + item.mrr, 0) || 0;
  const receitaChartData = receitaMensal?.map((item) => ({
    label: `${item.mes}/${item.ano}`,
    valor: item.valor,
  })) || [];
  const mrrMensalData = mrrMensal?.map((item) => ({
    label: formatMonthLabel(item.mes),
    mrr: item.mrr,
  })) || [];
  const movementsData = mrrMovements?.map((item) => ({
    label: formatMonthLabel(item.mes),
    mes: item.mes,
    'New MRR': item.newMRR,
    'Churn': item.churn,
    'Expansion': item.expansion,
  })) || [];

  // Convert label back to mes format for drill-down
  function getMesFromLabel(label: string): string {
    const months: Record<string, string> = {
      'Jan': '01', 'Fev': '02', 'Mar': '03', 'Abr': '04', 'Mai': '05', 'Jun': '06',
      'Jul': '07', 'Ago': '08', 'Set': '09', 'Out': '10', 'Nov': '11', 'Dez': '12',
    };
    const [mon, yr] = label.split('/');
    return `20${yr}-${months[mon]}`;
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Analytics</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Visão analítica da receita recorrente mensal (MRR)
          </p>
        </div>
        {totalMRR > 0 && (
          <div className="text-right">
            <p className="text-sm text-muted-foreground">MRR Total</p>
            <p className="text-2xl font-bold text-primary">
              {formatCurrency(totalMRR)}
            </p>
          </div>
        )}
      </div>

      {/* Receita Contábil ao longo dos meses */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Receita Contábil ao Longo dos Meses</CardTitle>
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

      {/* MRR Mensal (a partir de Jan/2026) */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">MRR Mensal (a partir de Jan/2026)</CardTitle>
        </CardHeader>
        <CardContent>
          {loadingMrrMensal ? (
            <Skeleton className="h-[300px] w-full" />
          ) : errorMrrMensal ? (
            <div className="h-[300px] flex flex-col items-center justify-center text-destructive gap-2">
              <p className="text-sm">Erro ao carregar dados</p>
              <button onClick={() => refetchMrrMensal()} className="text-xs underline hover:no-underline">Tentar novamente</button>
            </div>
          ) : mrrMensalData.length > 0 ? (
            <ResponsiveContainer width="100%" height={300}>
              <AreaChart data={mrrMensalData} margin={{ top: 10, right: 30, left: 10, bottom: 10 }}>
                <defs>
                  <linearGradient id="colorMrrMensal" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#00994D" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#00994D" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" className="opacity-30" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tickFormatter={(v) => formatCurrency(v)} tick={{ fontSize: 11 }} width={90} />
                <Tooltip content={<CustomTooltip />} />
                <Area type="monotone" dataKey="mrr" stroke="#00994D" strokeWidth={2} fill="url(#colorMrrMensal)" />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[300px] flex items-center justify-center text-muted-foreground">
              Nenhum dado disponível
            </div>
          )}
        </CardContent>
      </Card>

      {/* NMRR, Churn e Expansion */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">New MRR, Churn e Expansion (a partir de Jan/2026)</CardTitle>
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
                  <Bar dataKey="New MRR" fill="#00994D" radius={[4, 4, 0, 0]} cursor="pointer" />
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
                      Ver New MRR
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

      {/* Drill-down Modal */}
      <Dialog open={!!drillDown} onOpenChange={(open) => !open && setDrillDown(null)}>
        <DialogContent className="max-w-6xl sm:max-w-none w-[95vw] max-h-[85vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span
                className="w-3 h-3 rounded-sm inline-block"
                style={{ backgroundColor: drillDown ? TIPO_COLORS[drillDown.tipo] : undefined }}
              />
              {drillDown ? `${TIPO_LABELS[drillDown.tipo]} — ${formatMonthLabel(drillDown.mes)}` : ''}
            </DialogTitle>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-hidden">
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
                        <TableHead className="text-right min-w-[120px]">MRR</TableHead>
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* MRR por Produto - Bar Chart */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">MRR por Produto</CardTitle>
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

        {/* MRR por Agrupador - Pie Chart */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">MRR por Agrupador</CardTitle>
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
                      <th className="text-right py-2 font-medium">MRR</th>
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
                      <th className="text-right py-2 font-medium">MRR</th>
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
      {/* MRR por Plano */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">MRR por Plano</CardTitle>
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
                  <Tooltip formatter={(v: number) => [`R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`, "MRR"]} />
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
            <CardTitle className="text-base">Detalhamento MRR por Plano</CardTitle>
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
                      <th className="text-right py-2 font-medium">MRR</th>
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

      {/* Distribuição de Organizações Hub por Faixa de GMV */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <CardTitle className="text-lg">Distribuição de Organizações Hub por Faixa de GMV</CardTitle>
              {gmvDistribution?.meReferencia && (
                <p className="text-sm text-muted-foreground mt-1">
                  Referência: {gmvDistribution.meReferencia}
                </p>
              )}
            </div>
            {distinctErps && distinctErps.length > 0 && (
              <MultiSelect
                options={distinctErps.map((e: string) => ({ label: e, value: e }))}
                selected={selectedErps}
                onChange={setSelectedErps}
                placeholder="Filtrar por ERP"
                searchPlaceholder="Buscar ERP..."
              />
            )}
          </div>
        </CardHeader>
        <CardContent>
          {loadingGmvDist ? (
            <Skeleton className="h-[300px] w-full" />
          ) : gmvDistribution && gmvDistribution.ranges.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-left py-2 font-medium">Faixa de GMV</th>
                    <th className="text-right py-2 font-medium">Organizações</th>
                    <th className="text-right py-2 font-medium">GMV Total</th>
                    <th className="text-right py-2 font-medium">% Orgs</th>
                    <th className="text-right py-2 font-medium">% GMV</th>
                  </tr>
                </thead>
                <tbody>
                  {gmvDistribution.ranges.map((item: any, idx: number) => {
                    const totalOrgs = gmvDistribution.ranges.reduce((s: number, i: any) => s + i.quantidade, 0) || 1;
                    const totalGmv = gmvDistribution.ranges.reduce((s: number, i: any) => s + i.gmvTotal, 0) || 1;
                    return (
                      <tr key={idx} className="border-b last:border-0">
                        <td className="py-2 flex items-center gap-2">
                          <span className="w-3 h-3 rounded-sm inline-block" style={{ backgroundColor: COLORS[idx % COLORS.length] }} />
                          {item.faixa}
                        </td>
                        <td className="text-right py-2 font-medium">{item.quantidade}</td>
                        <td className="text-right py-2">{formatCurrency(item.gmvTotal)}</td>
                        <td className="text-right py-2">{((item.quantidade / totalOrgs) * 100).toFixed(1)}%</td>
                        <td className="text-right py-2">{((item.gmvTotal / totalGmv) * 100).toFixed(1)}%</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t font-medium">
                    <td className="py-2">Total</td>
                    <td className="text-right py-2">{gmvDistribution.ranges.reduce((s: number, i: any) => s + i.quantidade, 0)}</td>
                    <td className="text-right py-2">{formatCurrency(gmvDistribution.ranges.reduce((s: number, i: any) => s + i.gmvTotal, 0))}</td>
                    <td className="text-right py-2">100%</td>
                    <td className="text-right py-2">100%</td>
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
    </div>
  );
}
