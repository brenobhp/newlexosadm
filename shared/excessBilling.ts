export type BillingOrderType = "COLETA" | "FULL";
export const BILLING_ORDER_TYPES: BillingOrderType[] = ["COLETA", "FULL"];

/** Always shown in the summary, even when there is nothing to bill. */
export const BILLING_PLANS = [
  "Business",
  "Business Plus",
  "Advanced Plus",
  "Corporate Plus",
  "Hub Enterprise Plus",
  "ERP _ HUB",
];

export type BillingLine = {
  organizationId: string;
  organizationName: string;
  code: string;
  clientName: string;
  periodStart: string;
  periodEnd: string;
  quantity: number;
  /** Full excess billed inside this Coleta line: the contract has no Full item. */
  fullIncluded: number;
  /** No excess item of this order type in the active contracts. */
  missingContractItem: boolean;
};
export type BillingFile = {
  plan: string;
  type: BillingOrderType;
  fileName: string;
  total: number;
  lines: BillingLine[];
};
export type BillingPending = {
  organizationName: string;
  codes: string[];
  type: BillingOrderType;
  quantity: number;
  reason: string;
};
export type BillingConflict = {
  organizationName: string;
  codes: string[];
  reason: string;
};
export type BillingNotCalculated = {
  organizationName: string;
  codes: string[];
  collectionOrders: number | null;
  fullOrders: number | null;
  reason: string;
};
export type ExcessBilling = {
  month: string;
  /** One entry per plan and type. Entries without lines produce no file. */
  files: BillingFile[];
  pending: BillingPending[];
  conflicts: BillingConflict[];
  notCalculated: BillingNotCalculated[];
};

/**
 * ADM groups "Business" and "Business Plus" under the same plan. Billing needs
 * them apart, and only the contracted product description tells which is which.
 */
export function billingPlanName(
  description: string | null | undefined
): string | null {
  const text = String(description || "").toUpperCase();
  if (/\bERP\s*[/_+]\s*HUB\b/.test(text)) return "ERP _ HUB";
  if (/\bNOVO\b.*\bDIGITAL\b/.test(text)) return "Novo no Digital";
  const plus = /\bPLUS\b|\+/.test(text) ? " Plus" : "";
  if (/\bADVANCED\b|\/ADV/.test(text)) return `Advanced${plus}`;
  if (/\bBUSINESS\b|\/BUS/.test(text)) return `Business${plus}`;
  if (/\bCORPORATE\b|\/COR/.test(text)) return `Corporate${plus}`;
  if (/\bENTERP|\/ENT/.test(text)) return `Hub Enterprise${plus}`;
  return null;
}

export function billingFileName(plan: string, type: BillingOrderType) {
  return `${plan.replace(/[\\/:*?"<>|]/g, "_")} - ${type} - EXCEDENTE.xlsx`;
}

export function billingZipName(month: string) {
  return `Excedentes_${month}.zip`;
}
