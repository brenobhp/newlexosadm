import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  BillingCellKind,
  BillingMatrixCell,
  BillingMatrixRow,
  BillingSegment,
} from "./faturamentoMatrix";
import {
  annotateMrrMatrixChannels,
  buildMrrMatrixFromBilling,
  type MrrMatrixRow,
} from "./mrrMatrix";
import {
  matchesMrrMatrixFilters,
  type MrrMatrixChannel,
  type MrrMatrixFilters,
} from "../shared/mrrMatrixFilters";

// Só helpers puros: imports transitivos não podem abrir banco ou consultar dados.
const databaseAccess = vi.hoisted(() => ({
  forbidden: vi.fn(() => {
    throw new Error("Teste de canal MRR não pode acessar banco");
  }),
}));
vi.mock("./db", () => ({
  buildCompetenciaEfetivaSQL: databaseAccess.forbidden,
  buildDuplicateExclusionSQL: databaseAccess.forbidden,
  getDb: databaseAccess.forbidden,
  getExcecoesCompetenciaSet: databaseAccess.forbidden,
  getReleasedCompetenceKeys: databaseAccess.forbidden,
  getFatorLiquido: databaseAccess.forbidden,
}));
afterEach(() => {
  expect(databaseAccess.forbidden).not.toHaveBeenCalled();
});

const monthKeys = ["01/2026", "02/2026", "03/2026", "04/2026", "05/2026", "06/2026"];
const months = monthKeys.map((key) => ({ key, label: key }));
type FilterableRow = Parameters<typeof matchesMrrMatrixFilters>[0];

function filters(overrides: Partial<MrrMatrixFilters> = {}): MrrMatrixFilters {
  return {
    activeMonth: "all",
    nmrrMonth: "all",
    churnMonth: "all",
    noticeStartMonth: "all",
    mrrWithoutBillingMonth: "all",
    ...overrides,
  };
}

function cell(kind: BillingCellKind, faturamento = 0): BillingMatrixCell {
  return { kind, label: kind, reason: `Fixture ${kind}`, faturamento, receita: 17 };
}

function billingRow(overrides: Partial<BillingMatrixRow> = {}): BillingMatrixRow {
  return {
    id: "org-1",
    name: "Organização de teste",
    tenantId: "tenant-1",
    codes: ["T1", "T2"],
    clientNames: ["Cliente 1", "Cliente 2"],
    contractedMonths: ["01/2026"],
    cancelledMonths: ["05/2026"],
    cancellationRequestMonths: ["04/2026"],
    noticeStartedMonths: ["03/2026"],
    billingStartedMonth: "01/2026",
    analyticsActiveMonths: monthKeys.slice(0, 4),
    analyticsActiveMonthsWithoutGmv: monthKeys.slice(0, 4),
    gmvActiveMonths: [],
    contractValues: [150, 150, 150, 150, 0, 0],
    cells: [
      cell("active", 100), cell("bonus"), cell("bonus_notice"),
      cell("notice"), cell("churn"), cell("residual", 75),
    ],
    ...overrides,
  };
}

function matrix(rows: BillingMatrixRow[] = [billingRow()], segment: BillingSegment = "HUB") {
  return buildMrrMatrixFromBilling({ segment, months, rows });
}

function channelRows(): MrrMatrixRow[] {
  const source = matrix([
    billingRow({ id: "org-ar" }),
    billingRow({ id: "org-inbound", cells: [
      cell("active", 300), cell("bonus"), cell("bonus_notice"),
      cell("notice"), cell("churn"), cell("residual", 50),
    ] }),
    billingRow({ id: "org-legacy" }),
  ]);
  const annotated = annotateMrrMatrixChannels(source, (row) => row.id === "org-ar");
  // Linha legada realmente sem metadata de canal, não apenas com canal INBOUND.
  return [...annotated.rows.slice(0, 2), source.rows[2]];
}

function select(rows: MrrMatrixRow[], channel: MrrMatrixChannel) {
  return rows.filter((row) => matchesMrrMatrixFilters(row, filters({ channel })));
}

const selectedMonths: MrrMatrixFilters = filters({
  channel: "AR",
  activeMonth: "01/2026",
  nmrrMonth: "01/2026",
  churnMonth: "05/2026",
  noticeStartMonth: "03/2026",
  mrrWithoutBillingMonth: "02/2026",
});

describe("MRR: filtro de canal e composição AND", () => {
  it("canal omitido e ALL mantêm AR, INBOUND e linha sem metadata", () => {
    const rows = channelRows();
    expect(rows.map((row) => row.channel)).toEqual(["AR", "INBOUND", undefined]);
    expect(rows.filter((row) => matchesMrrMatrixFilters(row, filters()))).toEqual(rows);
    expect(select(rows, "ALL")).toEqual(rows);
  });

  it("AR inclui somente organizações AR", () => {
    expect(select(channelRows(), "AR").map((row) => row.id)).toEqual(["org-ar"]);
  });

  it("INBOUND inclui canal explícito e fallback undefined, nunca AR", () => {
    const rows = channelRows();
    expect(select(rows, "INBOUND").map((row) => row.id)).toEqual(["org-inbound", "org-legacy"]);
    expect(matchesMrrMatrixFilters({}, filters({ channel: "INBOUND" }))).toBe(true);
    expect(matchesMrrMatrixFilters({}, filters({ channel: "AR" }))).toBe(false);
  });

  it("quantidade e soma mensal de MRR em AR + INBOUND reconciliam com ALL", () => {
    const rows = channelRows();
    const ar = select(rows, "AR");
    const inbound = select(rows, "INBOUND");
    const all = select(rows, "ALL");
    expect(ar.length).toBe(1);
    expect(inbound.length).toBe(2);
    expect(ar.length + inbound.length).toBe(all.length);
    expect(ar.some((row) => inbound.includes(row))).toBe(false);
    const sumAt = (items: MrrMatrixRow[], position: number) =>
      items.reduce((sum, row) => sum + row.cells[position].mrr, 0);
    expect(months.map((_, position) => sumAt(all, position))).toEqual([500, 500, 500, 500, 0, 0]);
    months.forEach((_, position) => {
      expect(sumAt(ar, position) + sumAt(inbound, position)).toBe(sumAt(all, position));
    });
  });

  it.each([
    ["activeMonth", "01/2026", "analyticsActiveMonthsWithoutGmv"],
    ["nmrrMonth", "01/2026", "nmrrMonths"],
    ["churnMonth", "05/2026", "churnMonths"],
    ["noticeStartMonth", "03/2026", "noticeStartedMonths"],
    ["mrrWithoutBillingMonth", "02/2026", "mrrWithoutBillingMonths"],
  ] as const)("combina canal AND %s sem anular nenhuma restrição", (key, month, metadataKey) => {
    const rows = channelRows();
    const ar = rows[0];
    const candidate: FilterableRow = { ...ar, [metadataKey]: [] };
    expect(matchesMrrMatrixFilters(ar, filters({ channel: "AR", [key]: month }))).toBe(true);
    expect(matchesMrrMatrixFilters(ar, filters({ channel: "INBOUND", [key]: month }))).toBe(false);
    expect(matchesMrrMatrixFilters(rows[1], filters({ channel: "AR", [key]: month }))).toBe(false);
    expect(matchesMrrMatrixFilters(candidate, filters({ channel: "AR", [key]: month }))).toBe(false);
    expect(matchesMrrMatrixFilters(candidate, filters({ channel: "ALL", [key]: month }))).toBe(false);
    if (key === "activeMonth") {
      // MRR contratual não substitui população ativa do Analytics.
      expect(ar.mrrActiveMonths).toContain(month);
      expect(candidate.mrrActiveMonths).toContain(month);
    }
  });

  it("exige canal e todos os filtros juntos, com aviso pelo início e não pela solicitação", () => {
    const ar = channelRows()[0];
    expect(matchesMrrMatrixFilters(ar, selectedMonths)).toBe(true);
    expect(matchesMrrMatrixFilters(ar, { ...selectedMonths, channel: "INBOUND" })).toBe(false);
    for (const key of ["activeMonth", "nmrrMonth", "churnMonth", "noticeStartMonth", "mrrWithoutBillingMonth"] as const) {
      expect(matchesMrrMatrixFilters(ar, { ...selectedMonths, [key]: "06/2026" })).toBe(false);
    }
    expect(matchesMrrMatrixFilters(ar, { ...selectedMonths, noticeStartMonth: "04/2026" })).toBe(false);
    expect(matchesMrrMatrixFilters(ar, { ...selectedMonths, noticeStartMonth: "all" })).toBe(true);
  });

  it("limpar filtros para all e canal ALL recupera população completa", () => {
    const rows = channelRows();
    expect(rows.filter((row) => matchesMrrMatrixFilters(row, selectedMonths)).map((row) => row.id)).toEqual(["org-ar"]);
    const cleared = filters({ channel: "ALL" });
    expect(cleared).toEqual({
      activeMonth: "all", nmrrMonth: "all", churnMonth: "all",
      noticeStartMonth: "all", mrrWithoutBillingMonth: "all", channel: "ALL",
    });
    expect(rows.filter((row) => matchesMrrMatrixFilters(row, cleared))).toEqual(rows);
  });
});

describe("MRR: anotação pura de canal por organização", () => {
  it("usa org.id no predicado, preserva múltiplos códigos e não duplica organização", () => {
    const source = matrix([
      billingRow({ id: "org-ar", codes: ["T1", "T2", "T3"] }),
      billingRow({ id: "org-inbound", codes: ["org-ar", "T4"] }),
    ]);
    const channelByOrganization = new Map<string, "AR" | "INBOUND">([["org-ar", "AR"]]);
    const isArRow = vi.fn((row: MrrMatrixRow) => channelByOrganization.get(row.id) === "AR");
    const annotated = annotateMrrMatrixChannels(source, isArRow);
    expect(annotated.rows).toHaveLength(2);
    expect(annotated.rows.map((row) => [row.id, row.channel])).toEqual([
      ["org-ar", "AR"], ["org-inbound", "INBOUND"],
    ]);
    expect(annotated.rows.map((row) => row.codes)).toEqual(source.rows.map((row) => row.codes));
    expect(isArRow).toHaveBeenCalledTimes(2);
    expect(isArRow).toHaveBeenNthCalledWith(1, source.rows[0]);
    expect(isArRow).toHaveBeenNthCalledWith(2, source.rows[1]);
    expect(select(annotated.rows, "AR")).toHaveLength(1);
  });

  it("predicado omitido anota HUB como INBOUND, inclusive organização sem classificação", () => {
    const source = matrix([billingRow({ id: "org-sem-canal" })]);
    const annotated = annotateMrrMatrixChannels(source);
    expect(source.rows[0].channel).toBeUndefined();
    expect(annotated.rows[0].channel).toBe("INBOUND");
    expect(select(annotated.rows, "INBOUND")).toHaveLength(1);
    expect(select(annotated.rows, "AR")).toHaveLength(0);
  });

  it("ERP é sempre INBOUND mesmo com predicado AR true; filtro AR fica vazio", () => {
    const source = matrix([billingRow({ id: "erp-ar" }), billingRow({ id: "erp-outro" })], "ERP");
    const annotated = annotateMrrMatrixChannels(source, () => true);
    expect(annotated.segment).toBe("ERP");
    expect(annotated.rows.map((row) => row.channel)).toEqual(["INBOUND", "INBOUND"]);
    expect(select(annotated.rows, "AR")).toEqual([]);
    expect(select(annotated.rows, "INBOUND")).toEqual(annotated.rows);
    expect(select(annotated.rows, "ALL")).toEqual(annotated.rows);
  });

  it("adiciona apenas metadata sem mutar input, cores, MRR, fontes, aviso ou bonificação", () => {
    const kinds: BillingCellKind[] = [
      "before", "contracted_no_billing", "active", "bonus", "bonus_notice",
      "exemption", "notice", "observation", "reactivated", "churn", "residual",
    ];
    const keys = kinds.map((_, index) => `${String(index + 1).padStart(2, "0")}/2026`);
    const cells = kinds.map((kind) => cell(kind, kind === "active" ? 100 : kind === "reactivated" ? 120 : kind === "residual" ? 75 : 0));
    const source = billingRow({
      contractedMonths: ["02/2026"], cancelledMonths: ["10/2026"],
      noticeStartedMonths: ["05/2026"], contractValues: kinds.map(() => 150), cells,
    });
    const input = {
      segment: "HUB" as const,
      months: keys.map((key) => ({ key, label: key })),
      rows: [source], fixtureTag: "metadata-preservada",
    };
    const inputSnapshot = structuredClone(input);
    const built = buildMrrMatrixFromBilling(input);
    const builtSnapshot = structuredClone(built);
    const annotated = annotateMrrMatrixChannels(built, () => true);
    const row = annotated.rows[0];
    expect(annotated).not.toBe(built);
    expect(annotated.rows).not.toBe(built.rows);
    expect(row).not.toBe(built.rows[0]);
    expect(annotated.fixtureTag).toBe(input.fixtureTag);
    expect(row.channel).toBe("AR");
    expect(row.cells.map((item) => item.kind)).toEqual(kinds);
    expect(row.cells.map((item) => item.mrr)).toEqual([0, 150, 100, 100, 100, 100, 100, 100, 120, 0, 0]);
    expect(row.cells.map((item) => item.mrrSource)).toEqual([
      "none", "contract", "billing", "prior_billing", "prior_billing", "prior_billing",
      "prior_billing", "prior_billing", "billing", "none", "none",
    ]);
    expect(row.nmrrMonths).toEqual(["02/2026"]);
    expect(row.churnMonths).toEqual(["10/2026"]);
    expect(row.noticeStartedMonths).toEqual(["05/2026"]);
    expect(row.cells[3]).toMatchObject({ kind: "bonus", mrr: 100, mrrWithoutBilling: true });
    expect(row.cells[4]).toMatchObject({ kind: "bonus_notice", mrr: 100, mrrWithoutBilling: true });
    expect(row.cells[10]).toMatchObject({ kind: "residual", faturamento: 75, mrr: 0 });
    const { channel: _channel, ...withoutChannel } = row;
    expect(withoutChannel).toEqual(builtSnapshot.rows[0]);
    expect(row.cells).toEqual(builtSnapshot.rows[0].cells);
    select(annotated.rows, "AR");
    select(annotated.rows, "INBOUND");
    expect(built).toEqual(builtSnapshot);
    expect(input).toEqual(inputSnapshot);
  });
});
