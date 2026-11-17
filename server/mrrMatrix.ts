import { effectiveMrrAtMonth } from "../shared/analyticsActivity";
import { getHubChannelRowFilter } from "./analyticsActivity";
import {
  getFaturamentoActivityMatrix,
  type BillingMatrixCell,
  type BillingMatrixRow,
  type BillingSegment,
} from "./faturamentoMatrix";

export type MrrSource = "billing" | "prior_billing" | "contract" | "none";

export type MrrMatrixCell = BillingMatrixCell & {
  mrr: number;
  mrrSource: MrrSource;
  nmrr: boolean;
  churnStarted: boolean;
  mrrWithoutBilling: boolean;
};

export type MrrMatrixRow = Omit<BillingMatrixRow, "cells"> & {
  channel?: "AR" | "INBOUND";
  nmrrMonths: string[];
  churnMonths: string[];
  mrrWithoutBillingMonths: string[];
  mrrActiveMonths: string[];
  cells: MrrMatrixCell[];
};

function mrrSourceAtMonth(cells: BillingMatrixCell[], contractValues: number[], position: number): MrrSource {
  const current = cells[position];
  if (Number(current?.faturamento || 0) > 0) return "billing";
  for (let index = position - 1; index >= 0; index -= 1) {
    const prior = cells[index];
    if (prior?.kind === "residual" || prior?.kind === "churn") break;
    if (Number(prior?.faturamento || 0) > 0) return "prior_billing";
  }
  return Number(contractValues[position] || 0) > 0 ? "contract" : "none";
}

export function buildMrrMatrixFromBilling<T extends { segment: BillingSegment; months: Array<{ key: string; label: string }>; rows: BillingMatrixRow[] }>(matrix: T) {
  const rows: MrrMatrixRow[] = matrix.rows.map((row) => {
    const nmrrMonth = row.contractedMonths[0] || null;
    const cells = row.cells.map((cell, position): MrrMatrixCell => {
      const monthKey = matrix.months[position]?.key || "";
      const mrr = effectiveMrrAtMonth(row.cells, row.contractValues, position);
      return {
        ...cell,
        mrr,
        mrrSource: mrr > 0 ? mrrSourceAtMonth(row.cells, row.contractValues, position) : "none",
        nmrr: mrr > 0 && monthKey === nmrrMonth && cell.kind !== "reactivated",
        churnStarted: row.cancelledMonths.includes(monthKey),
        mrrWithoutBilling: mrr > 0 && Number(cell.faturamento || 0) <= 0,
      };
    });
    return {
      ...row,
      cells,
      nmrrMonths: cells.flatMap((cell, index) => cell.nmrr && matrix.months[index]?.key ? [matrix.months[index].key] : []),
      churnMonths: cells.flatMap((cell, index) => cell.churnStarted && matrix.months[index]?.key ? [matrix.months[index].key] : []),
      mrrWithoutBillingMonths: cells.flatMap((cell, index) => cell.mrrWithoutBilling && matrix.months[index]?.key ? [matrix.months[index].key] : []),
      mrrActiveMonths: cells.flatMap((cell, index) => cell.mrr > 0 && matrix.months[index]?.key ? [matrix.months[index].key] : []),
    };
  });
  return { ...matrix, rows };
}

export function annotateMrrMatrixChannels<T extends { segment: BillingSegment; rows: MrrMatrixRow[] }>(
  matrix: T,
  isArRow: (row: MrrMatrixRow) => boolean = () => false,
) {
  return {
    ...matrix,
    rows: matrix.rows.map(row => ({
      ...row,
      channel: matrix.segment === "HUB" && isArRow(row) ? "AR" as const : "INBOUND" as const,
    })),
  };
}

export async function getMrrActivityMatrix(segment: BillingSegment) {
  const [matrix, isArRow] = await Promise.all([
    getFaturamentoActivityMatrix(segment),
    segment === "HUB" ? getHubChannelRowFilter("AR") : Promise.resolve(() => false),
  ]);
  return annotateMrrMatrixChannels(buildMrrMatrixFromBilling(matrix), isArRow);
}
