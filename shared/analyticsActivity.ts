export type AnalyticsActivityCell = {
  kind?: string;
  faturamento?: number;
};

export const ANALYTICS_ACTIVE_KINDS = new Set([
  "active",
  "bonus",
  "bonus_notice",
  "exemption",
  "notice",
  "observation",
  "reactivated",
]);

export function isAnalyticsActiveCell(cell: AnalyticsActivityCell | undefined): boolean {
  return ANALYTICS_ACTIVE_KINDS.has(cell?.kind || "");
}

export function effectiveMrrAtMonth(
  cells: AnalyticsActivityCell[],
  contractValues: number[],
  position: number,
  factor = 1,
): number {
  const current = cells[position];
  if (!isAnalyticsActiveCell(current)) return 0;
  const currentBilling = Number(current?.faturamento || 0);
  if (currentBilling > 0) return currentBilling * factor;

  for (let index = position - 1; index >= 0; index -= 1) {
    const prior = cells[index];
    const priorBilling = Number(prior?.faturamento || 0);
    if (priorBilling > 0 && prior?.kind !== "residual" && prior?.kind !== "churn") {
      return priorBilling * factor;
    }
  }

  return Math.max(0, Number(contractValues[position] || 0)) * factor;
}
