import { describe, expect, it } from "vitest";
import {
  calculateOrderExcess,
  matchesExcessOrdersFilters,
  parsePriceCents,
  resolveUnitPrice,
  sumExcessOrders,
  type ExcessOrdersInput,
  type ExcessOrdersRow,
} from "../shared/excessOrders";

const base: ExcessOrdersInput = {
  collectionPackage: 1000,
  fullPackage: 100,
  collectionOrders: 1200,
  fullOrders: 140,
  collectionPriceCents: 30,
  fullPriceCents: 20,
};
const calc = (patch: Partial<ExcessOrdersInput> = {}) =>
  calculateOrderExcess({ ...base, ...patch }, "coleta-first");
const row = (patch: Partial<ExcessOrdersInput> = {}): ExcessOrdersRow => ({
  ...base,
  ...patch,
  ...calc(patch),
  organizationId: "org1",
  organizationName: "Órgão teste",
  clientNames: ["Cliente Alfa"],
  codes: ["TTESTE"],
  tenantIds: [1],
  channel: "INBOUND",
  plan: "Plano Plus",
  periodStart: "2026-10-21",
  periodEnd: "2026-11-20",
});

describe("apuração isolada de excedentes", () => {
  it("separa pacotes e calcula em centavos exatos", () => {
    expect(calc()).toMatchObject({
      collectionExcess: 200,
      fullExcess: 40,
      totalExcess: 240,
      totalAmountCents: 6800,
      sharedPackage: false,
      issues: [],
    });
  });
  it("com pacotes separados, sobra de Coleta abate excedente Full", () => {
    expect(calc({ collectionOrders: 0, fullOrders: 150 })).toMatchObject({
      collectionExcess: 0,
      fullExcess: 0,
      fullCoveredByCollection: 50,
      totalAmountCents: 0,
      hasExcess: false,
    });
    expect(calc({ collectionOrders: 970, fullOrders: 150 })).toMatchObject({
      collectionExcess: 0,
      fullExcess: 20,
      fullCoveredByCollection: 30,
      totalAmountCents: 400,
    });
  });
  it("sobra de Full nunca abate excedente Coleta", () => {
    expect(calc({ collectionOrders: 1200, fullOrders: 0 })).toMatchObject({
      collectionExcess: 200,
      fullExcess: 0,
      fullCoveredByCollection: 0,
      totalAmountCents: 6000,
    });
  });
  it("pool conjunto usa Coleta primeiro, saldo para Full e não duplica franquia", () => {
    expect(
      calc({ collectionOrders: 800, fullOrders: 400, fullPackage: null })
    ).toMatchObject({
      collectionExcess: 0,
      fullExcess: 200,
      totalExcess: 200,
      totalAmountCents: 4000,
      sharedPackage: true,
    });
  });
  it("pool sem saldo gera excedente em ambos sem somar duas franquias", () => {
    expect(calc({ fullPackage: null })).toMatchObject({
      collectionExcess: 200,
      fullExcess: 140,
      totalExcess: 340,
      totalAmountCents: 8800,
    });
  });
  it("Full sem preço usa tarifa Coleta e mantém valor Full original ausente", () => {
    const value = calc({ fullPriceCents: null });
    expect(value).toMatchObject({
      usesCollectionPriceForFull: true,
      fullAmountCents: 1200,
      totalAmountCents: 7200,
      issues: [],
    });
    expect(base.fullPriceCents).toBe(20);
  });
  it("zero no pacote e preço são valores cadastrados", () => {
    expect(
      calc({
        collectionPackage: 0,
        fullPackage: 0,
        collectionPriceCents: 0,
        fullPriceCents: 0,
      })
    ).toMatchObject({
      collectionExcess: 1200,
      fullExcess: 140,
      totalAmountCents: 0,
      issues: [],
    });
  });
  it("sem pacote não inventa franquia zero", () => {
    expect(calc({ collectionPackage: null, fullPackage: null })).toMatchObject({
      totalExcess: null,
      totalAmountCents: null,
      hasExcess: false,
    });
  });
  it("sem preços não inventa valor de cobrança zero", () => {
    expect(
      calc({ collectionPriceCents: null, fullPriceCents: null })
    ).toMatchObject({ totalExcess: 240, totalAmountCents: null });
    expect(calc({ collectionPriceCents: null }).issues).not.toHaveLength(0);
  });
  it("sem preço mas sem excedente sabe que não há valor a apurar", () => {
    expect(
      calc({
        collectionOrders: 1,
        fullOrders: 1,
        collectionPriceCents: null,
        fullPriceCents: null,
      })
    ).toMatchObject({ totalAmountCents: 0, totalExcess: 0 });
  });
  it("Full-only calcula Full sem assumir pacote para Coleta consumida", () => {
    expect(calc({ collectionPackage: null })).toMatchObject({
      collectionExcess: null,
      fullExcess: 40,
      totalExcess: null,
      totalAmountCents: null,
      hasExcess: true,
    });
    expect(
      calc({ collectionPackage: null, collectionOrders: 0 })
    ).toMatchObject({
      collectionExcess: 0,
      fullExcess: 40,
      totalAmountCents: 800,
    });
    expect(
      calc({
        collectionPackage: null,
        collectionOrders: 0,
        collectionPriceCents: null,
      })
    ).toMatchObject({ totalAmountCents: 800, issues: [] });
  });
  it("consumo ausente é diferente de consumo zero", () => {
    expect(calc({ collectionOrders: null })).toMatchObject({
      totalExcess: null,
      totalAmountCents: null,
    });
    expect(calc({ collectionOrders: 0, fullOrders: 0 })).toMatchObject({
      totalExcess: 0,
      totalAmountCents: 0,
    });
  });
  it("ambiguidade e ciclo incompleto impedem valor plausível parcial", () => {
    expect(calc({ blockingIssues: ["Tenant ambíguo"] })).toMatchObject({
      totalExcess: null,
      totalAmountCents: null,
    });
  });
  it.each([-1, 1.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    "recusa quantidade/preço inválido %s",
    value => {
      expect(() => calc({ collectionOrders: value })).toThrow();
      expect(() => calc({ collectionPriceCents: value })).toThrow();
    }
  );
  it("recusa overflow e política de alocação desconhecida", () => {
    expect(() => calc({ collectionOrders: Number.MAX_SAFE_INTEGER })).toThrow();
    expect(() => calculateOrderExcess(base, "unknown" as any)).toThrow();
  });
});

describe("tarifas contratuais", () => {
  it.each([
    ["0.09", 9],
    ["0.30", 30],
    ["0", 0],
    ["1.6", 160],
    ["123.45", 12345],
    [0.29, 29],
  ])("%s converte para %s centavos", (input, expected) =>
    expect(parsePriceCents(input)).toBe(expected)
  );
  it.each([null, undefined, "", "-1", "1.001", "1,00", "x", Infinity])(
    "ausente/inválido %s não vira zero",
    input => expect(parsePriceCents(input)).toBeNull()
  );
  it("vários contratos com mesma tarifa não somam unitários", () =>
    expect(resolveUnitPrice(["0.30", "0.30"])).toEqual({
      cents: 30,
      conflict: false,
    }));
  it("tarifas divergentes ou item sem preço exigem conferência", () => {
    expect(resolveUnitPrice(["0.30", "0.40"])).toEqual({
      cents: null,
      conflict: true,
    });
    expect(resolveUnitPrice(["0.30", null])).toEqual({
      cents: null,
      conflict: true,
    });
    expect(resolveUnitPrice([])).toEqual({ cents: null, conflict: false });
  });
});

describe("filtros e rodapé da apuração", () => {
  const filters = {
    search: "",
    plan: "all",
    pendingOnly: false,
    excessOnly: false,
  };
  it.each(["orgao", "cliente alfa", "tteste"])(
    "busca %s em nome e código sem acentos",
    search =>
      expect(matchesExcessOrdersFilters(row(), { ...filters, search })).toBe(
        true
      )
  );
  it("combina plano/pendência/excedente sem esconder tarifa fallback válida", () => {
    expect(
      matchesExcessOrdersFilters(row(), { ...filters, plan: "Outro" })
    ).toBe(false);
    expect(
      matchesExcessOrdersFilters(row(), { ...filters, pendingOnly: true })
    ).toBe(false);
    expect(
      matchesExcessOrdersFilters(row({ fullPriceCents: null }), {
        ...filters,
        pendingOnly: true,
      })
    ).toBe(false);
    expect(
      matchesExcessOrdersFilters(row({ collectionPriceCents: null }), {
        ...filters,
        pendingOnly: true,
        excessOnly: true,
      })
    ).toBe(true);
    expect(
      matchesExcessOrdersFilters(row({ collectionOrders: 0, fullOrders: 0 }), {
        ...filters,
        excessOnly: true,
      })
    ).toBe(false);
  });
  it("totaliza linhas exibidas sem transformar valores desconhecidos em cobrança zero definitiva", () => {
    const totals = sumExcessOrders([
      row(),
      row({ collectionPriceCents: null, fullPriceCents: null }),
      row({ collectionOrders: null, fullOrders: null }),
    ]);
    expect(totals).toMatchObject({
      organizations: 3,
      pending: 2,
      unpriced: 2,
      unknownConsumption: 1,
      unknownExcess: 1,
      collectionOrders: 2400,
      fullOrders: 280,
      collectionExcess: 400,
      fullExcess: 80,
      amountCents: 6800,
    });
  });
});
