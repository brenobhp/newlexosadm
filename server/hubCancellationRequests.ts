import { effectiveMrrAtMonth } from "../shared/analyticsActivity";
import { matchesMrrMatrixFilters } from "../shared/mrrMatrixFilters";
import { getAnalyticsMatrices, getHubChannelRowFilter, type AnalyticsChannel } from "./analyticsActivity";
import { getFatorLiquido } from "./db";
import { type BillingMatrixRow } from "./faturamentoMatrix";

export type MonthlyHubCancellationRequestPoint = {
  key: string;
  mes: string;
  ano: number;
  label: string;
  openingMrr: number | null;
  requestValue: number;
  requestPercent: number | null;
  requestCount: number;
  unvaluedCount: number;
};

type NoticeMatrix = {
  months: Array<{ key: string }>;
  rows: BillingMatrixRow[];
};

/** Requests measure entry into notice, not actual lost MRR or months spent in notice. */
export function buildMonthlyHubCancellationRequestSeries(
  matrix: NoticeMatrix,
  factor = 1,
  includeRow: (row: BillingMatrixRow) => boolean = () => true,
): MonthlyHubCancellationRequestPoint[] {
  const rows = matrix.rows.filter(includeRow);
  const monthNames = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  return matrix.months.map((month, position) => {
    const [monthNumber, year] = month.key.split("/").map(Number);
    const mes = monthNames[monthNumber - 1] || month.key;
    let openingMrr: number | null = position > 0 ? 0 : null;
    let requestValue = 0;
    let requestCount = 0;
    let unvaluedCount = 0;

    for (const row of rows) {
      const previous = position > 0
        ? effectiveMrrAtMonth(row.cells, row.contractValues, position - 1, factor)
        : 0;
      if (openingMrr !== null) openingMrr += previous;
      // The same predicate as MRR guarantees one organization per month,
      // regardless of how many related codes/parent contracts entered notice.
      if (!matchesMrrMatrixFilters(row, {
        activeMonth: "all",
        nmrrMonth: "all",
        churnMonth: "all",
        mrrWithoutBillingMonth: "all",
        noticeStartMonth: month.key,
      })) continue;

      requestCount += 1;
      const current = effectiveMrrAtMonth(row.cells, row.contractValues, position, factor);
      // A notice can start in a cell already classified as churn/residual.
      // Never use residual billing as recurring value; use prior eligible MRR.
      const value = current > 0 ? current : previous;
      requestValue += value;
      if (value <= 0) unvaluedCount += 1;
    }

    return {
      key: month.key,
      mes,
      ano: year,
      label: `${mes}/${year}`,
      openingMrr,
      requestValue,
      requestPercent: openingMrr !== null && openingMrr > 0 ? (requestValue / openingMrr) * 100 : null,
      requestCount,
      unvaluedCount,
    };
  });
}

export async function getMonthlyHubCancellationRequests(
  channel: AnalyticsChannel = "ALL",
  tipoFaturamento: "liquido" | "bruto" = "bruto",
) {
  const { hub } = await getAnalyticsMatrices();
  const factor = tipoFaturamento === "liquido" ? await getFatorLiquido() : 1;
  const includeRow = await getHubChannelRowFilter(channel);
  return buildMonthlyHubCancellationRequestSeries(hub, factor, includeRow);
}
