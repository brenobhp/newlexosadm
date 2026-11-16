import { describe, expect, it, vi } from "vitest";
import {
  billingTimelineMetadata,
  classifyBillingTimeline,
  contractValueAtMonth,
  monthKeyToIndex,
  type BillingActivity,
  type BillingMatrixRow,
  type BillingSegment,
  type ParentContractPeriod,
} from "./faturamentoMatrix";
import { buildMrrMatrixFromBilling } from "./mrrMatrix";
import {
  matchesMrrMatrixFilters,
  type MrrMatrixFilters,
} from "../shared/mrrMatrixFilters";

// Estes testes só usam funções puras. Qualquer acesso acidental ao banco falha.
vi.mock("./db", () => {
  const forbidden = () => {
    throw new Error("Teste de aviso prévio não pode acessar banco");
  };
  return {
    buildCompetenciaEfetivaSQL: forbidden,
    buildDuplicateExclusionSQL: forbidden,
    getDb: forbidden,
    getExcecoesCompetenciaSet: forbidden,
    getReleasedCompetenceKeys: forbidden,
  };
});

const monthKeys = [
  "01/2026", "02/2026", "03/2026", "04/2026", "05/2026", "06/2026", "07/2026",
];

function contract(overrides: Partial<ParentContractPeriod> = {}): ParentContractPeriod {
  return {
    contractNumber: "PAI-1",
    status: "CANCELADO",
    cancellationStatus: null,
    isParent: true,
    signedAt: "2025-01-10",
    cancelledAt: "2026-05-15",
    situationAt: null,
    noticeMonths: "2 meses",
    noticeStart: "03/2026",
    noticeEnd: "05/2026",
    contractValue: 150,
    replacementStart: null,
    ...overrides,
  };
}

function filters(overrides: Partial<MrrMatrixFilters> = {}): MrrMatrixFilters {
  return {
    activeMonth: "all",
    nmrrMonth: "all",
    churnMonth: "all",
    mrrWithoutBillingMonth: "all",
    ...overrides,
  };
}

function billingRow(
  contracts: ParentContractPeriod[],
  keys = monthKeys,
  activity: BillingActivity[] = keys.map(() => ({ faturamento: 100, receita: 0 })),
): BillingMatrixRow {
  const indexes = keys.map((key) => monthKeyToIndex(key)!);
  const { billingStartedPosition: _position, ...metadata } = billingTimelineMetadata(
    activity, contracts, indexes, "12/2025",
  );
  const cells = classifyBillingTimeline(activity, contracts, indexes, "12/2025");
  const activeMonths = keys.filter((_, index) => [
    "active", "bonus", "bonus_notice", "exemption", "notice", "observation", "reactivated",
  ].includes(cells[index].kind));
  return {
    id: "org-1",
    name: "Organização de teste",
    tenantId: "tenant-1",
    codes: ["T1", "T2"],
    clientNames: ["Cliente 1", "Cliente 2"],
    ...metadata,
    analyticsActiveMonths: activeMonths,
    analyticsActiveMonthsWithoutGmv: activeMonths,
    gmvActiveMonths: [],
    contractValues: indexes.map((index) => contractValueAtMonth(contracts, index)),
    cells,
  };
}

function mrrRow(
  contracts: ParentContractPeriod[],
  keys = monthKeys,
  activity?: BillingActivity[],
  segment: BillingSegment = "HUB",
) {
  return buildMrrMatrixFromBilling({
    segment,
    months: keys.map((key) => ({ key, label: key })),
    rows: [billingRow(contracts, keys, activity)],
  }).rows[0];
}

function matchesNotice(row: Parameters<typeof matchesMrrMatrixFilters>[0], month: string) {
  return matchesMrrMatrixFilters(row, filters({ noticeStartMonth: month }));
}

describe("MRR: Aviso prévio em = mês de entrada", () => {
  it("prioriza início explícito, não mês da solicitação de cancelamento", () => {
    const row = mrrRow([contract()]);
    expect(row.noticeStartedMonths).toEqual(["03/2026"]);
    expect(row.cancellationRequestMonths).toEqual(["05/2026"]);
    expect(matchesNotice(row, "03/2026")).toBe(true);
    expect(matchesNotice(row, "05/2026")).toBe(false);
  });

  it("usa fim menos duração como fallback, sem trocar pelo mês da solicitação", () => {
    const row = mrrRow([contract({ noticeStart: null, noticeEnd: "06/2026" })]);
    expect(row.noticeStartedMonths).toEqual(["04/2026"]);
    expect(row.cancellationRequestMonths).toEqual(["05/2026"]);
    expect(matchesNotice(row, "04/2026")).toBe(true);
    expect(matchesNotice(row, "05/2026")).toBe(false);
    expect(matchesNotice(row, "06/2026")).toBe(false);
  });

  it.each([
    { title: "data de cancelamento", cancelledAt: "2026-04-15", situationAt: null },
    { title: "data da situação", cancelledAt: null, situationAt: "2026-04-15" },
  ])("mantém fallback existente por $title quando não há datas de aviso", ({ cancelledAt, situationAt }) => {
    const row = mrrRow([contract({
      cancelledAt, situationAt, noticeMonths: null, noticeStart: null, noticeEnd: null,
    })]);
    expect(row.noticeStartedMonths).toEqual(["04/2026"]);
    expect(matchesNotice(row, "04/2026")).toBe(true);
    expect(matchesNotice(row, "03/2026")).toBe(false);
  });

  it("não inclui meses seguintes mesmo com aviso continuando nas células", () => {
    const row = mrrRow([contract()]);
    expect(row.cells.slice(2, 5).map((cell) => cell.kind)).toEqual(["notice", "notice", "notice"]);
    expect(matchesNotice(row, "03/2026")).toBe(true);
    for (const month of ["04/2026", "05/2026"]) {
      expect(matchesNotice(row, month)).toBe(false);
    }
  });

  it("inclui início em bonificação + aviso, não cada célula bonus_notice", () => {
    const row = mrrRow([contract({
      status: "Ativo",
      cancellationStatus: "PROGRAMADO",
      noticeEnd: "06/2026",
      bonusStart: "2026-03-01",
      bonusEnd: "2026-05-31",
    })], monthKeys, monthKeys.map((_, index) => ({
      faturamento: index < 2 ? 100 : 0,
      receita: 0,
    })));
    expect(row.cells[2].kind).toBe("bonus_notice");
    expect(row.cells[3].kind).toBe("bonus_notice");
    expect(row.cells[2].mrr).toBe(100);
    expect(row.noticeStartedMonths).toEqual(["03/2026"]);
    expect(matchesNotice(row, "03/2026")).toBe(true);
    expect(matchesNotice(row, "04/2026")).toBe(false);
  });

  it("não inventa início no primeiro mês visível para aviso antigo", () => {
    const row = mrrRow([contract({
      noticeStart: "11/2025", noticeEnd: "03/2026", cancelledAt: "2025-12-15",
    })]);
    expect(row.cells[0].kind).toBe("notice");
    expect(row.noticeStartedMonths).toEqual(["11/2025"]);
    expect(matchesNotice(row, "11/2025")).toBe(true);
    expect(matchesNotice(row, "01/2026")).toBe(false);
  });

  it("agrupa organização com vários pais, deduplica e ordena meses de entrada", () => {
    const row = mrrRow([
      contract({ contractNumber: "PAI-T2", noticeStart: "05/2026", noticeEnd: "06/2026" }),
      contract({ contractNumber: "PAI-T1", noticeStart: "03/2026", noticeEnd: "06/2026" }),
      contract({ contractNumber: "PAI-T1-DUP", noticeStart: "03/2026", noticeEnd: "06/2026" }),
    ]);
    expect(row.codes).toEqual(["T1", "T2"]);
    expect(row.noticeStartedMonths).toEqual(["03/2026", "05/2026"]);
    expect(matchesNotice(row, "03/2026")).toBe(true);
    expect(matchesNotice(row, "05/2026")).toBe(true);
    expect(matchesNotice(row, "04/2026")).toBe(false);
  });

  it("ignora adicional cancelado quando existe contrato-pai ativo", () => {
    const row = mrrRow([
      contract({ status: "Ativo", cancelledAt: null, noticeMonths: null, noticeStart: null, noticeEnd: null }),
      contract({ contractNumber: "ADICIONAL", isParent: false, noticeStart: "04/2026" }),
    ]);
    expect(row.noticeStartedMonths).toEqual([]);
    expect(matchesNotice(row, "04/2026")).toBe(false);
  });

  it("usa contratos disponíveis como fallback quando nenhum está marcado como pai", () => {
    const row = mrrRow([
      contract({ isParent: false }),
      contract({ contractNumber: "OUTRO", isParent: false, noticeStart: "04/2026" }),
    ]);
    expect(row.noticeStartedMonths).toEqual(["03/2026", "04/2026"]);
    expect(matchesNotice(row, "03/2026")).toBe(true);
    expect(matchesNotice(row, "04/2026")).toBe(true);
  });

  it.each(["TROCADO", "SUBSTITUÍDO"])("ignora contrato %s mesmo com datas de aviso", (status) => {
    const row = mrrRow([contract({ status, cancellationStatus: "PROGRAMADO" })]);
    expect(row.noticeStartedMonths).toEqual([]);
    expect(matchesNotice(row, "03/2026")).toBe(false);
  });

  it("ignora cancelamento de contrato com replacementStart de continuidade", () => {
    const row = mrrRow([contract({ replacementStart: monthKeyToIndex("07/2026") })]);
    expect(row.noticeStartedMonths).toEqual([]);
    expect(row.cancellationRequestMonths).toEqual([]);
    expect(matchesNotice(row, "03/2026")).toBe(false);
  });

  it("ignora solicitação desfeita: cancellationStatus CANCELADO e contrato Ativo", () => {
    const row = mrrRow([contract({ status: "Ativo", cancellationStatus: "CANCELADO" })]);
    expect(row.noticeStartedMonths).toEqual([]);
    expect(row.cancellationRequestMonths).toEqual([]);
    expect(matchesNotice(row, "03/2026")).toBe(false);
  });

  it("não transforma datas soltas de contrato ativo em entrada em aviso", () => {
    const row = mrrRow([contract({ status: "Ativo" })]);
    expect(row.noticeStartedMonths).toEqual([]);
    expect(matchesNotice(row, "03/2026")).toBe(false);
  });

  it("não infere início pela assinatura, atividade ou duração sem qualquer data de aviso/cancelamento", () => {
    const row = mrrRow([contract({
      cancelledAt: null, situationAt: null, noticeStart: null, noticeEnd: null, noticeMonths: "3 meses",
    })]);
    expect(row.noticeStartedMonths).toEqual([]);
    expect(matchesNotice(row, "01/2026")).toBe(false);
    expect(matchesNotice(row, "03/2026")).toBe(false);
  });

  it.each([
    { title: "fim anterior ao início", noticeStart: "04/2026", noticeEnd: "03/2026" },
    { title: "início sem fim determinável", noticeStart: "04/2026", noticeEnd: null },
    { title: "fim sem início determinável", noticeStart: null, noticeEnd: "04/2026" },
  ])("ignora intervalo inválido: $title", ({ noticeStart, noticeEnd }) => {
    const row = mrrRow([contract({
      cancelledAt: null, situationAt: null, noticeMonths: null, noticeStart, noticeEnd,
    })]);
    expect(row.noticeStartedMonths).toEqual([]);
    expect(matchesNotice(row, "04/2026")).toBe(false);
  });

  it("aceita início igual ao fim mesmo que célula já seja churn sem faturamento", () => {
    const row = mrrRow([contract({ noticeStart: "03/2026", noticeEnd: "03/2026" })],
      monthKeys, monthKeys.map(() => ({ faturamento: 0, receita: 0 })));
    expect(row.cells[2].kind).toBe("churn");
    expect(row.noticeStartedMonths).toEqual(["03/2026"]);
    expect(matchesNotice(row, "03/2026")).toBe(true);
  });
});

describe("MRR: compatibilidade e composição do filtro de aviso", () => {
  it("all ou filtro omitido mantém cliente sem aviso e linha legada sem metadata", () => {
    const row = mrrRow([contract({
      status: "Ativo", cancelledAt: null, noticeMonths: null, noticeStart: null, noticeEnd: null,
    })]);
    const { noticeStartedMonths: _notice, ...legacyRow } = row;
    for (const candidate of [row, legacyRow]) {
      expect(matchesMrrMatrixFilters(candidate, filters())).toBe(true);
      expect(matchesNotice(candidate, "all")).toBe(true);
      expect(matchesNotice(candidate, "03/2026")).toBe(false);
    }
  });

  it("não usa célula notice como fallback para linha legada sem meses de entrada", () => {
    const { noticeStartedMonths: _notice, ...legacyRow } = mrrRow([contract()]);
    expect(legacyRow.cells[2].kind).toBe("notice");
    expect(matchesMrrMatrixFilters(legacyRow, filters())).toBe(true);
    expect(matchesNotice(legacyRow, "03/2026")).toBe(false);
  });

  const combinedRow = {
    noticeStartedMonths: ["03/2026"],
    analyticsActiveMonthsWithoutGmv: ["01/2026"],
    mrrActiveMonths: ["01/2026", "02/2026", "03/2026"],
    nmrrMonths: ["01/2026"],
    churnMonths: ["06/2026"],
    mrrWithoutBillingMonths: ["02/2026"],
  };
  const combinedFilters = filters({
    noticeStartMonth: "03/2026",
    activeMonth: "01/2026",
    nmrrMonth: "01/2026",
    churnMonth: "06/2026",
    mrrWithoutBillingMonth: "02/2026",
  });

  it("combina aviso com todos os filtros existentes por AND", () => {
    expect(matchesMrrMatrixFilters(combinedRow, combinedFilters)).toBe(true);
    expect(matchesMrrMatrixFilters(combinedRow, { ...combinedFilters, noticeStartMonth: "04/2026" })).toBe(false);
  });

  it.each(["activeMonth", "nmrrMonth", "churnMonth", "mrrWithoutBillingMonth"] as const)(
    "não anula %s quando aviso corresponde",
    (key) => {
      expect(matchesMrrMatrixFilters(combinedRow, {
        ...combinedFilters, [key]: "07/2026",
      })).toBe(false);
    },
  );

  it("all no novo filtro não anula restrições existentes", () => {
    expect(matchesMrrMatrixFilters(combinedRow, filters({ activeMonth: "07/2026", noticeStartMonth: "all" }))).toBe(false);
  });
});

describe.each(["HUB", "ERP"] as const)("MRR %s: repasse de metadata sem alterar cálculo", (segment) => {
  it("preserva meses de entrada no row spread e mantém valores/fontes/eventos", () => {
    const keys = ["01/2026", "02/2026", "03/2026", "04/2026", "05/2026", "06/2026"];
    const source = billingRow([contract({ noticeEnd: "04/2026" })], keys, [
      { faturamento: 100, receita: 0 },
      { faturamento: 0, receita: 0 },
      { faturamento: 0, receita: 0 },
      { faturamento: 100, receita: 0 },
      { faturamento: 80, receita: 0 },
      { faturamento: 0, receita: 0 },
    ]);
    const input = { segment, months: keys.map((key) => ({ key, label: key })), rows: [source] };
    const inputSnapshot = structuredClone(input);
    const { noticeStartedMonths: _notice, ...legacySource } = source;
    const baseline = buildMrrMatrixFromBilling({ ...input, rows: [legacySource] }).rows[0];
    const row = buildMrrMatrixFromBilling(input).rows[0];
    const rowSnapshot = structuredClone(row);

    expect(row.noticeStartedMonths).toEqual(["03/2026"]);
    expect(row.cells.map((cell) => cell.mrr)).toEqual([100, 100, 100, 100, 0, 0]);
    expect(row.cells.map((cell) => cell.mrrSource)).toEqual([
      "billing", "prior_billing", "prior_billing", "billing", "none", "none",
    ]);
    expect(row.churnMonths).toEqual(["05/2026"]);
    expect(row.mrrWithoutBillingMonths).toEqual(["02/2026", "03/2026"]);
    expect(row.cells).toEqual(baseline.cells);
    expect(row.nmrrMonths).toEqual(baseline.nmrrMonths);
    expect(row.churnMonths).toEqual(baseline.churnMonths);
    expect(row.mrrActiveMonths).toEqual(baseline.mrrActiveMonths);
    expect(row.mrrWithoutBillingMonths).toEqual(baseline.mrrWithoutBillingMonths);
    expect([row].filter((item) => matchesNotice(item, "03/2026"))).toHaveLength(1);
    expect([row].filter((item) => matchesNotice(item, "04/2026"))).toHaveLength(0);
    expect(row).toEqual(rowSnapshot);
    expect(input).toEqual(inputSnapshot);
  });
});
