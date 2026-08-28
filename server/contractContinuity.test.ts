import { describe, expect, it } from "vitest";
import { annotateContractContinuity } from "../shared/contractContinuity";

describe("contract continuity", () => {
  it("detecta contrato cancelado substituído no mês seguinte pelo mesmo contrato e segmento", () => {
    const result = annotateContractContinuity([
      {
        id: "old-parent", code: "TDCLKB", contractNumber: "CONTDCLKB", segment: "HUB", isParent: true,
        status: "CANCELADO", signedAt: "2023-10-31", cancelledAt: "2026-05-13", noticeEnd: "06/2026",
      },
      {
        id: "old-child", code: "TDCLKB", contractNumber: "CONTDCLKB", segment: "HUB", isParent: false,
        status: "CANCELADO", signedAt: "2023-10-31", cancelledAt: "2026-05-13", noticeEnd: "06/2026",
      },
      {
        id: "new-parent", code: "TDCLKB", contractNumber: "CONTDCLKB", segment: "HUB", isParent: true,
        status: "ATIVO", signedAt: "2026-07-01",
      },
    ]);

    expect(result.find(({ record }) => record.id === "old-parent")?.replacementStart).not.toBeNull();
    expect(result.find(({ record }) => record.id === "old-child")?.replacementStart).not.toBeNull();
    expect(result.find(({ record }) => record.id === "new-parent")?.replacementStart).toBeNull();
  });

  it("não confunde recontratação tardia ou outro contrato com troca contínua", () => {
    const result = annotateContractContinuity([
      {
        id: "old", code: "A", contractNumber: "OLD", segment: "HUB", isParent: true,
        status: "CANCELADO", signedAt: "2025-01-01", noticeEnd: "05/2026",
      },
      {
        id: "other", code: "A", contractNumber: "NEW", segment: "HUB", isParent: true,
        status: "ATIVO", signedAt: "2026-06-01",
      },
      {
        id: "late", code: "A", contractNumber: "OLD", segment: "HUB", isParent: true,
        status: "ATIVO", signedAt: "2026-08-01",
      },
    ]);

    expect(result.find(({ record }) => record.id === "old")?.replacementStart).toBeNull();
  });
});
