export type ExcessAllocation = "coleta-first";

export type ExcessOrdersInput = {
  collectionPackage: number | null;
  fullPackage: number | null;
  collectionOrders: number | null;
  fullOrders: number | null;
  collectionPriceCents: number | null;
  fullPriceCents: number | null;
  /** Inconsistent links, unavailable daily data or conflicting contract prices. */
  blockingIssues?: string[];
  pricingIssues?: string[];
  fullPriceConflict?: boolean;
};

export type ExcessOrdersCalculation = {
  sharedPackage: boolean;
  collectionExcess: number | null;
  fullExcess: number | null;
  totalExcess: number | null;
  /** Full orders absorbed by the unused Coleta package (separate packages only). */
  fullCoveredByCollection: number;
  collectionAmountCents: number | null;
  fullAmountCents: number | null;
  totalAmountCents: number | null;
  usesCollectionPriceForFull: boolean;
  issues: string[];
  hasExcess: boolean;
};

function validNonNegativeInteger(value: number | null) {
  return value === null || (Number.isSafeInteger(value) && value >= 0);
}

function amount(excess: number | null, price: number | null): number | null {
  if (excess === null) return null;
  if (excess === 0) return 0;
  if (price === null) return null;
  const result = excess * price;
  if (!Number.isSafeInteger(result))
    throw new Error("Valor excede a precisão monetária permitida.");
  return result;
}

/** Allocation must be passed explicitly: no implicit billing policy. */
export function calculateOrderExcess(
  input: ExcessOrdersInput,
  allocation: ExcessAllocation
): ExcessOrdersCalculation {
  if (allocation !== "coleta-first")
    throw new Error("Regra de distribuição não configurada.");
  for (const value of [
    input.collectionPackage,
    input.fullPackage,
    input.collectionOrders,
    input.fullOrders,
    input.collectionPriceCents,
    input.fullPriceCents,
  ]) {
    if (!validNonNegativeInteger(value))
      throw new Error(
        "Quantidades e preços devem ser inteiros não negativos ou ausentes."
      );
  }
  const issues = [
    ...(input.blockingIssues || []),
    ...(input.pricingIssues || []),
  ];
  const sharedPackage =
    input.fullPackage === null && input.collectionPackage !== null;
  const usesCollectionPriceForFull =
    !input.fullPriceConflict &&
    input.fullPriceCents === null &&
    input.collectionPriceCents !== null;
  if (input.collectionPackage === null && input.fullPackage === null)
    issues.push("Pacote de pedidos não cadastrado");
  const fullOnlyWithoutCollection =
    input.collectionPackage === null &&
    input.fullPackage !== null &&
    input.collectionOrders === 0 &&
    input.fullPriceCents !== null;
  if (input.collectionPriceCents === null && !fullOnlyWithoutCollection)
    issues.push("Preço unitário Coleta não informado");
  if (input.fullPriceCents === null && input.collectionPriceCents === null)
    issues.push(
      "Sem tarifa para pedidos Full (nem tarifa Coleta para substituição)"
    );
  if (input.collectionOrders === null || input.fullOrders === null)
    issues.push("Consumo diário indisponível para o ciclo completo");

  let collectionExcess: number | null = null;
  let fullExcess: number | null = null;
  let fullCoveredByCollection = 0;
  // A blocked tenant/period must not produce a plausible but incomplete charge.
  if (
    !input.blockingIssues?.length &&
    input.collectionOrders !== null &&
    input.fullOrders !== null
  ) {
    if (sharedPackage) {
      const included = input.collectionPackage!;
      collectionExcess = Math.max(0, input.collectionOrders - included);
      const remainingForFull = Math.max(0, included - input.collectionOrders);
      fullExcess = Math.max(0, input.fullOrders - remainingForFull);
    } else {
      collectionExcess =
        input.collectionPackage === null
          ? input.collectionOrders === 0 && input.fullPackage !== null
            ? 0
            : null
          : Math.max(0, input.collectionOrders - input.collectionPackage);
      fullExcess =
        input.fullPackage === null
          ? null
          : Math.max(0, input.fullOrders - input.fullPackage);
      // User-approved overflow, one way only: spare Coleta absorbs Full excess,
      // spare Full never absorbs Coleta excess.
      if (fullExcess !== null && input.collectionPackage !== null) {
        fullCoveredByCollection = Math.min(
          fullExcess,
          Math.max(0, input.collectionPackage - input.collectionOrders)
        );
        fullExcess -= fullCoveredByCollection;
      }
      if (
        input.collectionPackage === null &&
        input.fullPackage !== null &&
        input.collectionOrders > 0
      ) {
        issues.push("Coleta consumida sem pacote Coleta cadastrado");
      }
    }
  }
  const totalExcess =
    collectionExcess === null || fullExcess === null
      ? null
      : collectionExcess + fullExcess;
  const collectionAmountCents = amount(
    collectionExcess,
    input.collectionPriceCents
  );
  const fullAmountCents = amount(
    fullExcess,
    input.fullPriceConflict
      ? null
      : (input.fullPriceCents ?? input.collectionPriceCents)
  );
  const totalAmountCents =
    collectionAmountCents === null || fullAmountCents === null
      ? null
      : collectionAmountCents + fullAmountCents;
  if (totalAmountCents !== null && !Number.isSafeInteger(totalAmountCents))
    throw new Error("Total excede a precisão monetária permitida.");
  return {
    sharedPackage,
    collectionExcess,
    fullExcess,
    totalExcess,
    fullCoveredByCollection,
    collectionAmountCents,
    fullAmountCents,
    totalAmountCents,
    usesCollectionPriceForFull,
    issues: [...new Set(issues)],
    hasExcess: (collectionExcess ?? 0) > 0 || (fullExcess ?? 0) > 0,
  };
}

/** MySQL contract prices are DECIMAL(14,2), not floating-point money. */
export function parsePriceCents(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const text = String(value).trim();
  const match = text.match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) return null;
  const cents =
    Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

export function resolveUnitPrice(values: unknown[]): {
  cents: number | null;
  conflict: boolean;
} {
  const parsed = values.map(parsePriceCents);
  const prices = [
    ...new Set(parsed.filter((value): value is number => value !== null)),
  ];
  // Null alongside a known tariff is still incomplete contract information.
  if (
    prices.length > 1 ||
    (prices.length > 0 && parsed.some(value => value === null))
  )
    return { cents: null, conflict: true };
  return { cents: prices[0] ?? null, conflict: false };
}

export type ExcessOrdersRow = ExcessOrdersInput &
  ExcessOrdersCalculation & {
    organizationId: string;
    organizationName: string;
    clientNames: string[];
    codes: string[];
    tenantIds: number[];
    channel: "AR" | "INBOUND";
    plan: string | null;
    periodStart: string;
    periodEnd: string;
  };

export type ExcessOrdersFilters = {
  search: string;
  plan: string;
  pendingOnly: boolean;
  excessOnly: boolean;
};
function searchText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .trim();
}
export function matchesExcessOrdersFilters(
  row: ExcessOrdersRow,
  filters: ExcessOrdersFilters
) {
  if (filters.plan !== "all" && (row.plan || "__none__") !== filters.plan)
    return false;
  if (filters.pendingOnly && row.issues.length === 0) return false;
  if (filters.excessOnly && !row.hasExcess) return false;
  const text = searchText(filters.search);
  return (
    !text ||
    searchText(
      [row.organizationName, ...row.clientNames, ...row.codes].join(" ")
    ).includes(text)
  );
}

export function sumExcessOrders(rows: ExcessOrdersRow[]) {
  return rows.reduce(
    (total, row) => ({
      organizations: total.organizations + 1,
      pending: total.pending + Number(row.issues.length > 0),
      unpriced: total.unpriced + Number(row.totalAmountCents === null),
      unknownConsumption:
        total.unknownConsumption +
        Number(row.collectionOrders === null || row.fullOrders === null),
      unknownExcess: total.unknownExcess + Number(row.totalExcess === null),
      collectionOrders: total.collectionOrders + (row.collectionOrders ?? 0),
      fullOrders: total.fullOrders + (row.fullOrders ?? 0),
      collectionExcess: total.collectionExcess + (row.collectionExcess ?? 0),
      fullExcess: total.fullExcess + (row.fullExcess ?? 0),
      amountCents: total.amountCents + (row.totalAmountCents ?? 0),
    }),
    {
      organizations: 0,
      pending: 0,
      unpriced: 0,
      unknownConsumption: 0,
      unknownExcess: 0,
      collectionOrders: 0,
      fullOrders: 0,
      collectionExcess: 0,
      fullExcess: 0,
      amountCents: 0,
    }
  );
}
