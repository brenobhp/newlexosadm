export type MrrMatrixFilters = {
  activeMonth: string;
  nmrrMonth: string;
  churnMonth: string;
  mrrWithoutBillingMonth: string;
};

type FilterableMrrRow = {
  analyticsActiveMonthsWithoutGmv?: string[];
  mrrActiveMonths?: string[];
  nmrrMonths?: string[];
  churnMonths?: string[];
  mrrWithoutBillingMonths?: string[];
};

export function matchesMrrMatrixFilters(row: FilterableMrrRow, filters: MrrMatrixFilters) {
  if (filters.activeMonth !== "all" && !row.analyticsActiveMonthsWithoutGmv?.includes(filters.activeMonth)) return false;
  if (filters.nmrrMonth !== "all" && !row.nmrrMonths?.includes(filters.nmrrMonth)) return false;
  if (filters.churnMonth !== "all" && !row.churnMonths?.includes(filters.churnMonth)) return false;
  if (filters.mrrWithoutBillingMonth !== "all" && !row.mrrWithoutBillingMonths?.includes(filters.mrrWithoutBillingMonth)) return false;
  return true;
}
