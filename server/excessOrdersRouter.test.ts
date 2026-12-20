import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
const calls = vi.hoisted(() => ({
  months: vi.fn(),
  report: vi.fn(),
  snapshot: vi.fn(),
  billing: vi.fn(),
}));
vi.mock("./excessOrdersReport", () => ({
  loadExcessReportMonths: calls.months,
  loadExcessOrdersReport: calls.report,
  loadExcessReportSnapshot: calls.snapshot,
}));
vi.mock("./excessOrdersBilling", () => ({ buildExcessBilling: calls.billing }));
import { excessOrdersRouter } from "./excessOrdersRouter";
function context(
  role: "admin" | "contract_admin" | "user" | "viewer" | null
): TrpcContext {
  return {
    user: role
      ? {
          id: 1,
          role,
          name: "Teste",
          email: "test@example.test",
          openId: "test",
          loginMethod: "manus",
          createdAt: new Date(),
          updatedAt: new Date(),
          lastSignedIn: new Date(),
        }
      : null,
    req: { headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}
beforeEach(() => {
  vi.resetAllMocks();
  calls.months.mockResolvedValue({
    availableMonths: ["2026-11", "2026-10"],
    releasedMonths: new Set(["2026-11", "2026-10"]),
    dataMonths: ["2026-11", "2026-10"],
  });
  calls.report.mockResolvedValue({ month: "2026-11", rows: [] });
});
describe("relatório de excedentes: acesso somente leitura", () => {
  it.each(["admin", "contract_admin", "user", "viewer"] as const)(
    "%s pode visualizar sem permissões novas de escrita/exportação",
    async role => {
      const caller = excessOrdersRouter.createCaller(context(role));
      expect(await caller.months()).toEqual({
        months: ["2026-11", "2026-10"],
        latestMonth: "2026-11",
      });
      expect(
        await caller.report({ month: "2026-11", allocation: "coleta-first" })
      ).toEqual({ month: "2026-11", rows: [] });
      expect(calls.report).toHaveBeenCalledWith(
        "2026-11",
        "coleta-first",
        expect.objectContaining({ availableMonths: ["2026-11", "2026-10"] })
      );
    }
  );
  it("sem sessão não acessa nem consulta fonte", async () => {
    const caller = excessOrdersRouter.createCaller(context(null));
    await expect(caller.months()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(
      caller.report({ month: "2026-11", allocation: "coleta-first" })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(calls.months).not.toHaveBeenCalled();
    expect(calls.report).not.toHaveBeenCalled();
  });
  it.each(["2026-12", "2025-01"])(
    "competência não disponível %s é rejeitada antes da carga de dados",
    async month => {
      await expect(
        excessOrdersRouter
          .createCaller(context("user"))
          .report({ month, allocation: "coleta-first" })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(calls.report).not.toHaveBeenCalled();
    }
  );
  it.each(["2026-00", "2026-13", "11/2026", "2026-11' OR 1=1 --"])(
    "mês inválido %s não chega ao serviço",
    async month => {
      await expect(
        excessOrdersRouter
          .createCaller(context("user"))
          .report({ month, allocation: "coleta-first" })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(calls.months).not.toHaveBeenCalled();
    }
  );
  it("regra de pool não é inferida a partir de entrada ausente/desconhecida", async () => {
    const caller = excessOrdersRouter.createCaller(context("user"));
    await expect(
      caller.report({ month: "2026-11" } as any)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller.report({ month: "2026-11", allocation: "max-price" } as any)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(calls.report).not.toHaveBeenCalled();
  });
  it("sem meses disponíveis retorna estado vazio sem inventar seleção", async () => {
    calls.months.mockResolvedValue({ availableMonths: [] });
    expect(
      await excessOrdersRouter.createCaller(context("user")).months()
    ).toEqual({ months: [], latestMonth: null });
  });
  it.each(["admin", "contract_admin", "user"] as const)(
    "%s monta os arquivos de cobrança do mês",
    async role => {
      calls.snapshot.mockResolvedValue("snapshot");
      calls.billing.mockReturnValue({ month: "2026-11" });
      const caller = excessOrdersRouter.createCaller(context(role));
      expect(await caller.billing({ month: "2026-11" })).toEqual({
        month: "2026-11",
      });
      expect(calls.billing).toHaveBeenCalledWith("snapshot", "2026-11");
    }
  );
  it("viewer, sem sessão ou mês indisponível não geram cobrança", async () => {
    await expect(
      excessOrdersRouter
        .createCaller(context("viewer"))
        .billing({ month: "2026-11" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      excessOrdersRouter
        .createCaller(context(null))
        .billing({ month: "2026-11" })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(calls.months).not.toHaveBeenCalled();
    await expect(
      excessOrdersRouter
        .createCaller(context("admin"))
        .billing({ month: "2026-12" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(calls.snapshot).not.toHaveBeenCalled();
  });
  it("router só oferece consultas, sem mutação", () => {
    for (const procedure of Object.values(excessOrdersRouter._def.procedures))
      expect((procedure as any)._def.type).toBe("query");
    expect(Object.keys(excessOrdersRouter._def.procedures).sort()).toEqual([
      "billing",
      "months",
      "report",
    ]);
  });
});
