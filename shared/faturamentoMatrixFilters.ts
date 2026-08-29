export type MatrixSituationFilter = "all" | "residual" | "notice" | "active";

export type MatrixFilterValues = {
  situation: MatrixSituationFilter;
  activeMonth: string;
  cancelledMonth: string;
  cancellationRequestMonth: string;
  contractedMonth: string;
  billingStartedMonth: string;
};

export type MatrixFilterRow = {
  cells: Array<{ kind?: string }>;
  contractedMonths?: string[];
  cancelledMonths?: string[];
  cancellationRequestMonths?: string[];
  billingStartedMonth?: string | null;
  analyticsActiveMonths?: string[];
};

export const MATRIX_ACTIVE_KINDS = new Set([
  "active",
  "contracted_no_billing",
  "bonus",
  "bonus_notice",
  "exemption",
  "notice",
  "observation",
  "reactivated",
]);

export function matchesFaturamentoMatrixFilters(row: MatrixFilterRow, filters: MatrixFilterValues) {
  const latestKind = row.cells.at(-1)?.kind || "";
  if (filters.situation === "residual" && !row.cells.some((cell) => cell.kind === "residual")) return false;
  if (filters.situation === "notice" && latestKind !== "notice" && latestKind !== "bonus_notice") return false;
  if (filters.situation === "active" && !MATRIX_ACTIVE_KINDS.has(latestKind)) return false;
  if (filters.activeMonth !== "all" && !(row.analyticsActiveMonths || []).includes(filters.activeMonth)) return false;
  if (filters.cancelledMonth !== "all" && !(row.cancelledMonths || []).includes(filters.cancelledMonth)) return false;
  if (filters.cancellationRequestMonth !== "all" && !(row.cancellationRequestMonths || []).includes(filters.cancellationRequestMonth)) return false;
  if (filters.contractedMonth !== "all" && !(row.contractedMonths || []).includes(filters.contractedMonth)) return false;
  if (filters.billingStartedMonth !== "all" && row.billingStartedMonth !== filters.billingStartedMonth) return false;
  return true;
}
