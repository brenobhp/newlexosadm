import { trpc } from "@/lib/trpc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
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

function formatMonthLabel(mes: string) {
  // "2026-01" -> "Jan/26"
  const [y, m] = mes.split('-');
  const months = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  return `${months[parseInt(m) - 1]}/${y.slice(2)}`;
}

export default function Analytics() {
  const { data: mrrByProduto, isLoading: loadingProduto, error: errorProduto, refetch: refetchProduto } =
    trpc.analytics.mrrByProduto.useQuery();
  const { data: mrrByAgrupador, isLoading: loadingAgrupador, error: errorAgrupador, refetch: refetchAgrupador } =
    trpc.analytics.mrrByAgrupador.useQuery();
  const { data: receitaMensal, isLoading: loadingReceita, error: errorReceita, refetch: refetchReceita } =
    trpc.analytics.receitaMensal.useQuery();
  const { data: mrrMensal, isLoading: loadingMrrMensal, error: errorMrrMensal, refetch: refetchMrrMensal } =
    trpc.analytics.mrrMensal.useQuery();
  const { data: mrrMovements, isLoading: loadingMovements, error: errorMovements, refetch: refetchMovements } =
    trpc.analytics.mrrMovements.useQuery();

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
    'New MRR': item.newMRR,
    'Churn': item.churn,
    'Expansion': item.expansion,
  })) || [];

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
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={movementsData} margin={{ top: 10, right: 30, left: 10, bottom: 10 }}>
                <CartesianGrid strokeDasharray="3 3" className="opacity-30" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tickFormatter={(v) => formatCurrency(v)} tick={{ fontSize: 11 }} width={90} />
                <Tooltip content={<MultiLineTooltip />} />
                <Legend />
                <Bar dataKey="New MRR" fill="#00994D" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Churn" fill="#CC3333" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Expansion" fill="#0066CC" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[300px] flex items-center justify-center text-muted-foreground">
              Nenhum dado disponível
            </div>
          )}
        </CardContent>
      </Card>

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
    </div>
  );
}
