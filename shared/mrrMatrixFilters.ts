export type MrrMatrixChannel = "ALL" | "AR" | "INBOUND";

export type MrrMatrixFilters = {
  activeMonth: string;
  nmrrMonth: string;
  churnMonth: string;
  mrrWithoutBillingMonth: string;
  noticeStartMonth?: string;
  channel?: MrrMatrixChannel;
};

type FilterableMrrRow = {
  channel?: Exclude<MrrMatrixChannel, "ALL">;
  analyticsActiveMonthsWithoutGmv?: string[];
  mrrActiveMonths?: string[];
  nmrrMonths?: string[];
  churnMonths?: string[];
  mrrWithoutBillingMonths?: string[];
  noticeStartedMonths?: string[];
};

export function matchesMrrMatrixFilters(row: FilterableMrrRow, filters: MrrMatrixFilters) {
  if (filters.channel && filters.channel !== "ALL" && (row.channel || "INBOUND") !== filters.channel) return false;
  if (filters.activeMonth !== "all" && !row.analyticsActiveMonthsWithoutGmv?.includes(filters.activeMonth)) return false;
  if (filters.nmrrMonth !== "all" && !row.nmrrMonths?.includes(filters.nmrrMonth)) return false;
  if (filters.churnMonth !== "all" && !row.churnMonths?.includes(filters.churnMonth)) return false;
  if (filters.mrrWithoutBillingMonth !== "all" && !row.mrrWithoutBillingMonths?.includes(filters.mrrWithoutBillingMonth)) return false;
  if (filters.noticeStartMonth && filters.noticeStartMonth !== "all" && !row.noticeStartedMonths?.includes(filters.noticeStartMonth)) return false;
  return true;
}
