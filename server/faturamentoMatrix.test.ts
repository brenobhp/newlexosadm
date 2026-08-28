import { describe, expect, it } from "vitest";
import {
  billingTimelineMetadata,
  classifyBillingTimeline,
  monthKeyToIndex,
  type BillingActivity,
  type ParentContractPeriod,
} from "./faturamentoMatrix";

const months = ["01/2026", "02/2026", "03/2026", "04/2026", "05/2026", "06/2026", "07/2026"]
  .map((value) => monthKeyToIndex(value)!);

function activity(values: Array<[number, number]>): BillingActivity[] {
  return values.map(([faturamento, receita]) => ({ faturamento, receita }));
}

describe("classifyBillingTimeline", () => {
  it("classifica lacuna de até 3 meses seguida de retorno como isenção", () => {
    const result = classifyBillingTimeline(activity([
      [100, 0], [0, 0], [0, 0], [120, 0], [130, 0], [140, 0], [150, 0],
    ]), [], months);

    expect(result[1].kind).toBe("exemption");
    expect(result[2].kind).toBe("exemption");
    expect(result[3].kind).toBe("active");
  });

  it("usa receita contábil para identificar atividade sem exibir faturamento", () => {
    const result = classifyBillingTimeline(activity([
      [0, 250], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0],
    ]), [], months);

    expect(result[0]).toMatchObject({ kind: "active", faturamento: 0, receita: 250 });
  });

  it("antecipa churn após fim do aviso e sinaliza faturamento residual", () => {
    const contracts: ParentContractPeriod[] = [{
      status: "CANCELADO",
      signedAt: "2025-08-04",
      cancelledAt: "2026-05-02",
      noticeMonths: "1",
      noticeStart: "04/2026",
      noticeEnd: "05/2026",
    }];
    const result = classifyBillingTimeline(activity([
      [100, 0], [100, 0], [100, 0], [100, 0], [100, 0], [80, 0], [0, 0],
    ]), contracts, months);

    expect(result[3].kind).toBe("notice");
    expect(result[4].kind).toBe("notice");
    expect(result[5].kind).toBe("residual");
    expect(result[6].kind).toBe("churn");
  });

  it("não usa contrato adicional ativo para impedir churn quando pai foi cancelado", () => {
    const contracts: ParentContractPeriod[] = [{
      status: "CANCELADO",
      signedAt: "2025-08-04",
      cancelledAt: "2026-05-02",
      noticeMonths: "1",
      noticeStart: "04/2026",
      noticeEnd: "05/2026",
    }];
    const result = classifyBillingTimeline(activity([
      [100, 0], [100, 0], [100, 0], [100, 0], [100, 0], [0, 0], [0, 0],
    ]), contracts, months);

    expect(result[5].kind).toBe("churn");
    expect(result[6].kind).toBe("churn");
  });

  it("usa data da situação como fallback quando contrato cancelado não tem data específica", () => {
    const contracts: ParentContractPeriod[] = [{
      status: "CANCELADO",
      signedAt: "2025-05-30",
      cancelledAt: null,
      situationAt: "2025-11-06",
      noticeMonths: null,
      noticeStart: null,
      noticeEnd: null,
    }];
    const result = classifyBillingTimeline(activity([
      [100, 0], [100, 0], [100, 0], [100, 0], [100, 0], [0, 0], [0, 0],
    ]), contracts, months);

    expect(result[5].kind).toBe("churn");
    expect(result[6].kind).toBe("churn");
    expect(result[5].reason).toContain("Contrato-pai cancelado");
  });

  it("classifica meses cobertos por bonificação como ativos sem falso churn", () => {
    const contracts: ParentContractPeriod[] = [{
      status: "ATIVO",
      signedAt: "2026-06-24",
      cancelledAt: null,
      noticeMonths: null,
      noticeStart: null,
      noticeEnd: null,
      bonusStart: "2026-06-02",
      bonusEnd: "2026-09-02",
      billingDueAt: "2026-10-14",
    }];
    const result = classifyBillingTimeline(activity([
      [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0],
    ]), contracts, months);

    expect(result[5].kind).toBe("bonus");
    expect(result[6].kind).toBe("bonus");
    expect(result[5].reason).toContain("02/06/2026");
  });

  it("combina bonificação parcial com cancelamento programado durante o aviso prévio", () => {
    const contracts: ParentContractPeriod[] = [
      {
        status: "ATIVO",
        cancellationStatus: "PROGRAMADO",
        isParent: true,
        signedAt: "2026-03-24",
        cancelledAt: "2026-05-29",
        noticeMonths: null,
        noticeStart: null,
        noticeEnd: "12/2026",
        bonusStart: "2026-06-02",
        bonusEnd: "2026-11-02",
        billingDueAt: "2026-04-14",
      },
      {
        status: "ATIVO",
        cancellationStatus: "PROGRAMADO",
        isParent: false,
        signedAt: "2026-03-24",
        cancelledAt: "2026-05-29",
        noticeMonths: null,
        noticeStart: null,
        noticeEnd: "12/2026",
      },
    ];
    const result = classifyBillingTimeline(activity([
      [0, 0], [0, 0], [0, 0], [100, 0], [100, 0], [0, 0], [0, 0],
    ]), contracts, months);

    expect(result[5].kind).toBe("bonus_notice");
    expect(result[6].kind).toBe("bonus_notice");
    expect(result[5].reason).toContain("Cancelamento programado em 29/05/2026");
    expect(result[5].reason).toContain("Bonificação parcial (1/2 itens)");
  });

  it("confirma churn no último mês do aviso quando já não existe atividade", () => {
    const extendedMonths = ["11/2026", "12/2026", "01/2027"].map((value) => monthKeyToIndex(value)!);
    const contracts: ParentContractPeriod[] = [{
      status: "ATIVO",
      cancellationStatus: "PROGRAMADO",
      isParent: true,
      signedAt: "2026-03-24",
      cancelledAt: "2026-05-29",
      noticeMonths: null,
      noticeStart: null,
      noticeEnd: "12/2026",
    }];
    const result = classifyBillingTimeline(activity([[0, 0], [0, 0], [0, 0]]), contracts, extendedMonths);

    expect(result[0].kind).toBe("notice");
    expect(result[1].kind).toBe("churn");
    expect(result[1].reason).toContain("Último mês do aviso prévio sem faturamento");
    expect(result[2].kind).toBe("churn");
  });

  it("distingue mês anterior à contratação de contrato vigente sem faturamento", () => {
    const contracts: ParentContractPeriod[] = [{
      status: "ATIVO",
      isParent: true,
      signedAt: "2026-03-24",
      cancelledAt: null,
      noticeMonths: null,
      noticeStart: null,
      noticeEnd: null,
    }];
    const result = classifyBillingTimeline(activity([
      [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0],
    ]), contracts, months);

    expect(result[0]).toMatchObject({ kind: "before", label: "Ainda não contratado" });
    expect(result[1]).toMatchObject({ kind: "before", label: "Ainda não contratado" });
    expect(result[2]).toMatchObject({ kind: "contracted_no_billing", label: "Faturamento não iniciado" });
  });

  it("marca contrato antigo vigente sem faturamento desde o primeiro mês da matriz", () => {
    const contracts: ParentContractPeriod[] = [{
      status: "ATIVO",
      isParent: true,
      signedAt: "2025-06-01",
      cancelledAt: null,
      noticeMonths: null,
      noticeStart: null,
      noticeEnd: null,
    }];
    const result = classifyBillingTimeline(activity([
      [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0],
    ]), contracts, months);

    expect(result.every((cell) => cell.kind === "contracted_no_billing")).toBe(true);
  });

  it("indica cobrança em agosto para contrato-pai assinado em julho", () => {
    const contracts: ParentContractPeriod[] = [{
      status: "ATIVO",
      isParent: true,
      contractValue: 1637.84,
      signedAt: "2026-07-17",
      cancelledAt: null,
      noticeMonths: null,
      noticeStart: null,
      noticeEnd: null,
    }];
    const result = classifyBillingTimeline(activity([
      [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0],
    ]), contracts, months);

    expect(result[6]).toMatchObject({
      kind: "contracted_no_billing",
      label: "Faturamento não iniciado",
      futureBillingMonth: "08/2026",
      futureBillingMonthLabel: "AGO/2026",
      futureBillingAmount: 1637.84,
    });
    expect(result[6].futureBillingReason).toContain("contratação em 17/07/2026");
  });

  it("indica cobrança em agosto após bonificação encerrada em julho", () => {
    const contracts: ParentContractPeriod[] = [{
      status: "ATIVO",
      isParent: true,
      contractValue: 1554.94,
      signedAt: "2026-07-17",
      cancelledAt: null,
      noticeMonths: null,
      noticeStart: null,
      noticeEnd: null,
      bonusStart: "2026-07-02",
      bonusEnd: "2026-07-02",
    }];
    const result = classifyBillingTimeline(activity([
      [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0],
    ]), contracts, months);

    expect(result[6]).toMatchObject({
      kind: "bonus",
      futureBillingMonth: "08/2026",
      futureBillingMonthLabel: "AGO/2026",
      futureBillingAmount: 1554.94,
    });
    expect(result[6].futureBillingReason).toContain("término da bonificação em 02/07/2026");
  });

  it("prioriza primeiro vencimento explícito na projeção de cobrança", () => {
    const contracts: ParentContractPeriod[] = [{
      status: "ATIVO",
      isParent: true,
      contractValue: 900,
      signedAt: "2026-06-24",
      cancelledAt: null,
      noticeMonths: null,
      noticeStart: null,
      noticeEnd: null,
      bonusStart: "2026-06-02",
      bonusEnd: "2026-09-02",
      billingDueAt: "2026-10-14",
    }];
    const result = classifyBillingTimeline(activity([
      [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0],
    ]), contracts, months);

    expect(result[6]).toMatchObject({
      kind: "bonus",
      futureBillingMonth: "10/2026",
      futureBillingMonthLabel: "OUT/2026",
      futureBillingAmount: 900,
    });
    expect(result[6].futureBillingReason).toContain("primeiro vencimento em 14/10/2026");
  });

  it("não exibe bonificação quando o mês possui faturamento", () => {
    const contracts: ParentContractPeriod[] = [{
      status: "ATIVO",
      isParent: true,
      signedAt: "2026-01-10",
      cancelledAt: null,
      noticeMonths: null,
      noticeStart: null,
      noticeEnd: null,
      bonusStart: "2026-01-01",
      bonusEnd: "2026-03-31",
    }];
    const result = classifyBillingTimeline(activity([
      [100, 0], [110, 0], [120, 0], [0, 0], [0, 0], [0, 0], [0, 0],
    ]), contracts, months);

    expect(result[0]).toMatchObject({ kind: "active", billingStarted: true });
    expect(result[1].kind).toBe("active");
    expect(result[2].kind).toBe("active");
  });

  it("mantém aviso prévio, mas omite bonificação quando existe faturamento", () => {
    const contracts: ParentContractPeriod[] = [{
      status: "ATIVO",
      cancellationStatus: "PROGRAMADO",
      isParent: true,
      signedAt: "2026-01-10",
      cancelledAt: "2026-03-15",
      noticeMonths: null,
      noticeStart: "03/2026",
      noticeEnd: "07/2026",
      bonusStart: "2026-03-01",
      bonusEnd: "2026-07-31",
    }];
    const result = classifyBillingTimeline(activity([
      [100, 0], [100, 0], [80, 0], [80, 0], [80, 0], [80, 0], [80, 0],
    ]), contracts, months);

    expect(result[2].kind).toBe("notice");
    expect(result[6].kind).toBe("notice");
    expect(result[6].reason).not.toContain("Bonificação");
  });

  it("deriva meses de contratação, cancelamento e primeiro faturamento", () => {
    const contracts: ParentContractPeriod[] = [{
      status: "CANCELADO",
      cancellationStatus: "PROGRAMADO",
      isParent: true,
      signedAt: "2026-03-24",
      cancelledAt: "2026-06-15",
      noticeMonths: null,
      noticeStart: "06/2026",
      noticeEnd: "07/2026",
    }];
    const metadata = billingTimelineMetadata(activity([
      [0, 0], [0, 0], [0, 0], [250, 0], [200, 0], [0, 0], [0, 0],
    ]), contracts, months);

    expect(metadata).toMatchObject({
      contractedMonths: ["03/2026"],
      cancelledMonths: ["07/2026"],
      cancellationRequestMonths: ["06/2026"],
      billingStartedMonth: "04/2026",
      billingStartedPosition: 3,
    });
  });

  it("não marca início dentro da matriz quando o primeiro faturamento histórico é anterior", () => {
    const result = classifyBillingTimeline(activity([
      [100, 0], [100, 0], [100, 0], [100, 0], [100, 0], [100, 0], [100, 0],
    ]), [], months, "12/2025");
    const metadata = billingTimelineMetadata(activity([
      [100, 0], [100, 0], [100, 0], [100, 0], [100, 0], [100, 0], [100, 0],
    ]), [], months, "12/2025");

    expect(result.some((cell) => cell.billingStarted)).toBe(false);
    expect(metadata).toMatchObject({ billingStartedMonth: "12/2025", billingStartedPosition: -1 });
  });

  it("não presume início no primeiro mês exibido para contrato antigo", () => {
    const contracts: ParentContractPeriod[] = [{
      status: "ATIVO",
      isParent: true,
      signedAt: "2024-06-10",
      cancelledAt: null,
      noticeMonths: null,
      noticeStart: null,
      noticeEnd: null,
    }];
    const result = classifyBillingTimeline(activity([
      [100, 0], [100, 0], [100, 0], [100, 0], [100, 0], [100, 0], [100, 0],
    ]), contracts, months, "01/2026");
    const metadata = billingTimelineMetadata(activity([
      [100, 0], [100, 0], [100, 0], [100, 0], [100, 0], [100, 0], [100, 0],
    ]), contracts, months, "01/2026");

    expect(result.some((cell) => cell.billingStarted)).toBe(false);
    expect(metadata).toMatchObject({ billingStartedMonth: null, billingStartedPosition: -1 });
  });

  it("ignora contratação informada depois de faturamento já existente", () => {
    const contracts: ParentContractPeriod[] = [{
      status: "ATIVO",
      isParent: true,
      signedAt: "2026-07-10",
      cancelledAt: null,
      noticeMonths: null,
      noticeStart: null,
      noticeEnd: null,
    }];
    const metadata = billingTimelineMetadata(activity([
      [100, 0], [100, 0], [100, 0], [100, 0], [100, 0], [100, 0], [100, 0],
    ]), contracts, months, "01/2026");

    expect(metadata.contractedMonths).toEqual([]);
  });

  it("não considera faturamento pós-churn como início do faturamento", () => {
    const contracts: ParentContractPeriod[] = [{
      status: "CANCELADO",
      isParent: true,
      signedAt: "2025-01-10",
      cancelledAt: "2026-05-15",
      noticeMonths: null,
      noticeStart: "05/2026",
      noticeEnd: "05/2026",
    }];
    const values = activity([
      [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [100, 0], [0, 0],
    ]);
    const result = classifyBillingTimeline(values, contracts, months, "06/2026");
    const metadata = billingTimelineMetadata(values, contracts, months, "06/2026");

    expect(result[5].kind).toBe("residual");
    expect(result[5].billingStarted).not.toBe(true);
    expect(metadata).toMatchObject({
      cancelledMonths: ["05/2026"],
      cancellationRequestMonths: ["05/2026"],
      billingStartedMonth: null,
      billingStartedPosition: -1,
    });
  });

  it("usa início da bonificação quando anterior à assinatura para o mês de contratação", () => {
    const contracts: ParentContractPeriod[] = [
      {
        status: "ATIVO",
        signedAt: "2026-07-31",
        cancelledAt: null,
        noticeMonths: null,
        noticeStart: null,
        noticeEnd: null,
        bonusStart: "2026-06-02",
        bonusEnd: "2026-08-02",
      },
      {
        status: "ATIVO",
        signedAt: "2026-07-31",
        cancelledAt: null,
        noticeMonths: null,
        noticeStart: null,
        noticeEnd: null,
        bonusStart: "2026-08-02",
        bonusEnd: "2049-12-02",
      },
    ];
    const metadata = billingTimelineMetadata(activity([
      [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0],
    ]), contracts, months);

    expect(metadata.contractedMonths).toEqual(["06/2026"]);
  });

  it("trata status de cancelamento CANCELADO em contrato ativo como solicitação desfeita", () => {
    const contracts: ParentContractPeriod[] = [{
      status: "ATIVO",
      cancellationStatus: "CANCELADO",
      isParent: true,
      signedAt: "2026-01-10",
      cancelledAt: "2026-04-10",
      noticeMonths: null,
      noticeStart: "04/2026",
      noticeEnd: "05/2026",
    }];
    const values = activity([
      [100, 0], [100, 0], [100, 0], [100, 0], [100, 0], [100, 0], [100, 0],
    ]);
    const result = classifyBillingTimeline(values, contracts, months);
    const metadata = billingTimelineMetadata(values, contracts, months);

    expect(result.every((cell) => cell.kind === "active")).toBe(true);
    expect(metadata.cancelledMonths).toEqual([]);
    expect(metadata.cancellationRequestMonths).toEqual([]);
  });

  it("trata troca contínua de contrato-pai como isenção, sem churn ou cancelamento", () => {
    const contracts: ParentContractPeriod[] = [
      {
        contractNumber: "CONTDCLKB",
        segment: "HUB",
        status: "CANCELADO",
        isParent: true,
        signedAt: "2023-10-31",
        cancelledAt: "2026-05-13",
        noticeMonths: null,
        noticeStart: null,
        noticeEnd: "06/2026",
        replacementStart: monthKeyToIndex("07/2026"),
      },
      {
        contractNumber: "CONTDCLKB",
        segment: "HUB",
        status: "ATIVO",
        isParent: true,
        signedAt: "2026-07-01",
        cancelledAt: null,
        noticeMonths: null,
        noticeStart: null,
        noticeEnd: null,
      },
    ];
    const values = activity([
      [100, 0], [100, 0], [100, 0], [100, 0], [100, 0], [0, 0], [120, 0],
    ]);
    const result = classifyBillingTimeline(values, contracts, months);
    const metadata = billingTimelineMetadata(values, contracts, months);

    expect(result[4].kind).toBe("active");
    expect(result[5].kind).toBe("exemption");
    expect(result[6].kind).toBe("active");
    expect(metadata.cancelledMonths).toEqual([]);
    expect(metadata.cancellationRequestMonths).toEqual([]);
  });
});
