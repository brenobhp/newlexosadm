import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipProps,
} from "recharts";
import type { MonthlyHubCancellationRequestPoint } from "../../../server/hubCancellationRequests";

type HubCancellationRequestsChartProps = {
  data?: MonthlyHubCancellationRequestPoint[];
  loading: boolean;
  error?: boolean;
  onRetry: () => void;
};

function formatCurrency(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
}

function RequestsTooltip({ active, payload, label }: TooltipProps<number, string>) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload as MonthlyHubCancellationRequestPoint | undefined;
  if (!point) return null;
  const percentAvailable = point.openingMrr !== null && point.openingMrr > 0 && point.requestPercent !== null;

  return (
    <div className="max-w-[340px] rounded-lg border border-border bg-background p-3 shadow-lg">
      <p className="text-sm font-medium">{label}</p>
      <p className="mt-1 text-sm text-sky-700 dark:text-sky-400">
        MRR associado: <span className="font-semibold">{formatCurrency(point.requestValue)}</span>
      </p>
      <p className="text-sm text-amber-700 dark:text-amber-400">
        Percentual: <span className="font-semibold">{percentAvailable ? `${point.requestPercent!.toFixed(2)}%` : "indisponível"}</span>
      </p>
      <p className="text-xs text-muted-foreground">
        {point.requestCount} {point.requestCount === 1 ? "organização" : "organizações"}
      </p>
      {point.openingMrr !== null && (
        <p className="text-xs text-muted-foreground">MRR de abertura: {formatCurrency(point.openingMrr)}</p>
      )}
      {point.unvaluedCount > 0 && (
        <p className="mt-1 text-xs text-muted-foreground">
          {point.unvaluedCount} {point.unvaluedCount === 1 ? "organização sem MRR identificado" : "organizações sem MRR identificado"}
        </p>
      )}
    </div>
  );
}

export default function HubCancellationRequestsChart({ data, loading, error, onRetry }: HubCancellationRequestsChartProps) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Solicitações de Cancelamento HUB por Mês</CardTitle>
        <p className="text-xs text-muted-foreground">Entrada em aviso prévio · mesmo critério do filtro MRR</p>
        <p className="text-xs text-muted-foreground">MRR associado às solicitações; não representa churn já efetivado</p>
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="h-[300px] w-full" />
        ) : error ? (
          <div role="alert" className="flex h-[300px] flex-col items-center justify-center gap-3 text-center">
            <p className="text-sm text-destructive">Não foi possível carregar as solicitações de cancelamento HUB.</p>
            <p className="text-xs text-muted-foreground">Tente novamente para consultar os dados do canal selecionado.</p>
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>Tentar novamente</Button>
          </div>
        ) : data?.length ? (
          <ResponsiveContainer width="100%" height={300}>
            <ComposedChart data={data} margin={{ top: 18, right: 18, left: 18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={0} />
              <YAxis yAxisId="value" tick={{ fontSize: 10 }} tickFormatter={formatCurrency} width={88} />
              <YAxis yAxisId="percent" orientation="right" tick={{ fontSize: 10 }} tickFormatter={(value) => `${Number(value).toFixed(1)}%`} width={52} />
              <Tooltip content={<RequestsTooltip />} />
              <Legend />
              <Bar yAxisId="value" dataKey="requestValue" name="Solicitações (R$)" fill="#0284c7" radius={[4, 4, 0, 0]} />
              <Line
                yAxisId="percent"
                type="monotone"
                dataKey={(point: MonthlyHubCancellationRequestPoint) => point.openingMrr !== null && point.openingMrr > 0 ? point.requestPercent : null}
                name="Solicitações (%)"
                stroke="#CC6600"
                strokeWidth={2.5}
                dot={{ r: 3 }}
                connectNulls={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        ) : (
          <p className="flex h-[300px] items-center justify-center text-center text-muted-foreground">Nenhum dado de solicitações disponível para o canal selecionado.</p>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Critério de valor: MRR da competência; se a competência já estiver em churn ou tiver apenas residual, utiliza-se o mês anterior. Percentual sobre o MRR de abertura do mês, no mesmo canal. Bonificação incluída; troca contínua excluída.
        </p>
      </CardContent>
    </Card>
  );
}
