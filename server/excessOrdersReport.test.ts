import { describe, expect, it } from "vitest";
import {
  buildExcessOrdersReport,
  type ReportSnapshot,
} from "./excessOrdersReport";

function snapshot(patch: Partial<ReportSnapshot> = {}): ReportSnapshot {
  return {
    links: [
      {
        organizationId: "Org1",
        organizationName: "Organização",
        code: "T1",
        clientName: "Cliente Um",
        tenantId: 1,
        channel: "INBOUND",
      },
    ],
    contracts: [
      {
        id: 1,
        code: "T1",
        group: "Pedido Coleta",
        plan: null,
        product: "HUB",
        unitPrice: "0.30",
        signedAt: "2026-01-01",
      },
      {
        id: 2,
        code: "T1",
        group: "Pedido Full",
        plan: null,
        product: "HUB",
        unitPrice: "0.20",
        signedAt: "2026-01-01",
      },
      {
        id: 3,
        code: "T1",
        group: "Plano",
        plan: "Plus",
        product: "HUB",
        unitPrice: "500.00",
        signedAt: "2026-01-01",
      },
    ],
    packages: new Map([["org1", { orders: 1000, fullOrders: 100 }]]),
    settings: [],
    usage: [
      { tenantId: 1, day: "2026-10-20", full: 0, orders: 99999 },
      { tenantId: 1, day: "2026-10-21", full: 0, orders: 600 },
      { tenantId: 1, day: "2026-11-20", full: 0, orders: 600 },
      { tenantId: 1, day: "2026-11-21", full: 0, orders: 99999 },
      { tenantId: 1, day: "2026-11-05", full: 1, orders: 140 },
    ],
    testTenants: [],
    releasedMonths: new Set(["2026-10", "2026-11"]),
    availableMonths: ["2026-11", "2026-10"],
    firstDataDay: "2025-01-01",
    lastDataDay: "2026-11-30",
    ...patch,
  };
}
const report = (patch: Partial<ReportSnapshot> = {}) =>
  buildExcessOrdersReport(snapshot(patch), "2026-11", "coleta-first");

describe("montagem real por organização lógica", () => {
  it("usa datas inclusivas 21–20 e não vaza dias fora do ciclo", () => {
    expect(report()[0]).toMatchObject({
      organizationId: "org1",
      periodStart: "2026-10-21",
      periodEnd: "2026-11-20",
      collectionOrders: 1200,
      fullOrders: 140,
      totalAmountCents: 6800,
      plan: "Plus",
      issues: [],
    });
  });
  it("vários CódigosT/links repetidos não multiplicam consumo nem tarifas", () => {
    const data = snapshot();
    data.links.push(
      { ...data.links[0], code: "T2", clientName: "Cliente Dois" },
      { ...data.links[0] }
    );
    data.contracts.push({ ...data.contracts[0], id: 4, code: "T2" });
    const rows = report(data);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      codes: ["T1", "T2"],
      collectionOrders: 1200,
      collectionPriceCents: 30,
      totalAmountCents: 6800,
    });
  });
  it("vários tenants únicos são somados uma vez por organização", () => {
    const data = snapshot();
    data.links.push({ ...data.links[0], tenantId: 2 });
    data.usage.push({ tenantId: 2, day: "2026-11-10", full: 0, orders: 100 });
    expect(report(data)[0]).toMatchObject({
      collectionOrders: 1300,
      tenantIds: [1, 2],
    });
  });
  it("tenant de duas organizações fica pendente nas duas, sem escolher nem duplicar", () => {
    const data = snapshot();
    data.links.push({ ...data.links[0], organizationId: "Org2" });
    const rows = report(data);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.collectionOrders).toBeNull();
      expect(row.totalAmountCents).toBeNull();
      expect(row.issues.join(" ")).toContain("múltiplas organizações");
    }
  });
  it("tenant teste não aparece como cliente de consumo zero", () => {
    expect(report({ testTenants: [1] })).toEqual([]);
  });
  it("sem tenant conserva linha pendente em vez de zerar", () => {
    const data = snapshot();
    data.links[0].tenantId = null;
    expect(report(data)[0]).toMatchObject({
      collectionOrders: null,
      totalAmountCents: null,
    });
  });
  it("sem fatos do tenant no ciclo não assume zero com cobertura de outro tenant", () => {
    const data = snapshot();
    data.usage = data.usage.map(item => ({ ...item, tenantId: 999 }));
    expect(report(data)[0]).toMatchObject({
      collectionOrders: null,
      fullOrders: null,
      totalAmountCents: null,
    });
    expect(report(data)[0].issues.join(" ")).toContain(
      "consumo não confirmado"
    );
  });
  it("dois tenants com dados de apenas um não produzem cobrança parcial definitiva", () => {
    const data = snapshot();
    data.links.push({ ...data.links[0], tenantId: 2 });
    expect(report(data)[0].totalAmountCents).toBeNull();
  });
  it("fato observado com zero continua distinto de ausência de fatos", () => {
    expect(
      report({
        usage: [{ tenantId: 1, day: "2026-11-10", full: 0, orders: 0 }],
      })[0]
    ).toMatchObject({
      collectionOrders: 0,
      fullOrders: 0,
      totalAmountCents: 0,
      issues: [],
    });
  });
  it("AR usa o mês calendário e override de ciclo prevalece sobre canal", () => {
    const data = snapshot();
    data.links[0].channel = "AR";
    expect(report(data)[0]).toMatchObject({
      periodStart: "2026-11-01",
      periodEnd: "2026-11-30",
      collectionOrders: 100599,
    });
    data.settings = [{ organizationId: "ORG1", startDay: 15, endDay: 14 }];
    expect(report(data)[0]).toMatchObject({
      periodStart: "2026-10-15",
      periodEnd: "2026-11-14",
      collectionOrders: 100599,
    });
  });
  it("cruzamento com mês bloqueado não retorna consumo parcial nem cobrança", () => {
    const rows = report({ releasedMonths: new Set(["2026-11"]) });
    expect(rows[0]).toMatchObject({
      collectionOrders: null,
      fullOrders: null,
      totalAmountCents: null,
    });
    expect(rows[0].issues.join(" ")).toContain("sem dados diários liberados");
  });
  it("dados mensais ausentes ou período após última data são pendências", () => {
    expect(
      report({ availableMonths: ["2026-11"] })[0].totalAmountCents
    ).toBeNull();
    expect(report({ lastDataDay: "2026-11-19" })[0].issues.join(" ")).toContain(
      "não cobre todo"
    );
  });
  it("recusa seleção direta de competência bloqueada ou inexistente", () => {
    expect(() => report({ releasedMonths: new Set(["2026-10"]) })).toThrow();
    expect(() => report({ availableMonths: ["2026-10"] })).toThrow();
  });
  it("tarifas Coleta diferentes não são somadas/escolhidas silenciosamente", () => {
    const data = snapshot();
    data.contracts.push({ ...data.contracts[0], id: 4, unitPrice: "0.40" });
    expect(report(data)[0]).toMatchObject({
      collectionPriceCents: null,
      totalAmountCents: null,
      totalExcess: 240,
    });
    expect(report(data)[0].issues.join(" ")).toContain(
      "Tarifas Coleta divergentes"
    );
  });
  it("tarifas Full conflitantes não viram fallback Coleta", () => {
    const data = snapshot();
    data.contracts.push({ ...data.contracts[1], id: 4, unitPrice: "0.40" });
    expect(report(data)[0]).toMatchObject({
      fullPriceCents: null,
      fullPriceConflict: true,
      usesCollectionPriceForFull: false,
      fullAmountCents: null,
      totalAmountCents: null,
    });
  });
  it("Full sem item usa Coleta e coluna Full fica ausente", () => {
    const data = snapshot();
    data.contracts = data.contracts.filter(
      item => item.group !== "Pedido Full"
    );
    expect(report(data)[0]).toMatchObject({
      fullPriceCents: null,
      usesCollectionPriceForFull: true,
      totalAmountCents: 7200,
      issues: [],
    });
  });
  it("plano HUB mais recente não é substituído por plano ERP ou preço de pedido", () => {
    const data = snapshot();
    data.contracts.push(
      { ...data.contracts[2], id: 5, signedAt: "2026-08-01", plan: "Master" },
      {
        ...data.contracts[2],
        id: 6,
        signedAt: "2026-09-01",
        product: "ERP",
        plan: "ERP Premium",
      }
    );
    expect(report(data)[0].plan).toBe("Master");
  });
  it("canal divergente nos vínculos impede cobrança ambígua", () => {
    const data = snapshot();
    data.links.push({ ...data.links[0], code: "T2", channel: "AR" });
    expect(report(data)[0].totalAmountCents).toBeNull();
    data.settings = [{ organizationId: "org1", startDay: 21, endDay: 20 }];
    expect(report(data)[0]).toMatchObject({
      totalAmountCents: 6800,
      issues: [],
    });
  });
});
