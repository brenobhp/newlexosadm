import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_PACKAGE_EXPORT_BATCH_ROWS,
  type OrderPackageRecord,
} from "../shared/orderPackages";
import type { TrpcContext } from "./_core/context";

const calls = vi.hoisted(() => ({
  read: vi.fn(),
  transaction: vi.fn(),
  latest: vi.fn(),
  insert: vi.fn(),
}));
vi.mock("./orderPackagesRepository", () => ({
  withOrderPackageRepository: calls.read,
  withOrderPackageTransaction: calls.transaction,
}));
import { orderPackagesRouter } from "./orderPackagesRouter";

function context(
  role: NonNullable<TrpcContext["user"]>["role"] | null
): TrpcContext {
  return {
    user: role
      ? {
          id: 2,
          name: "Usuário teste",
          email: "test@example.test",
          role,
          openId: "test-export",
          loginMethod: "manus",
          createdAt: new Date(0),
          updatedAt: new Date(0),
          lastSignedIn: new Date(0),
        }
      : null,
    req: { headers: {}, protocol: "https" } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}
function record(
  organizacaoId: string,
  orders: number | null,
  fullOrders: number | null,
  id = 20
): OrderPackageRecord {
  return {
    organizacaoId,
    orders,
    fullOrders,
    id,
    previousOrders: 1,
    previousFullOrders: 2,
    actorUserId: 9,
    actorName: "Autor privado",
    actorEmail: "private@example.test",
    source: "manual",
    createdAt: 10,
  };
}
beforeEach(() => {
  vi.resetAllMocks();
  calls.latest.mockResolvedValue(
    new Map([
      ["org-one", record("ORG-ONE", 3000, 7000)],
      ["org-zero", record("ORG-ZERO", 0, 0)],
      ["org-coleta", record("ORG-COLETA", 1000, null)],
      ["org-full", record("ORG-FULL", null, 5000)],
      ["org-outside", record("ORG-OUTSIDE", 999, 999)],
    ])
  );
  calls.read.mockImplementation(work =>
    work({ latest: calls.latest, insert: calls.insert })
  );
});

describe("pacotes: consulta atual para Copiar tudo", () => {
  it.each(["admin", "contract_admin", "user"] as const)(
    "%s exporta apenas limites dos IDs solicitados, sem auditoria ou escrita",
    async role => {
      const result = await orderPackagesRouter
        .createCaller(context(role))
        .currentForExport({
          organizacaoIds: [
            "ORG-ONE",
            "org-zero",
            "org-coleta",
            "org-full",
            "org-missing",
          ],
        });
      expect(result).toEqual({
        "org-one": { orders: 3000, fullOrders: 7000 },
        "org-zero": { orders: 0, fullOrders: 0 },
        "org-coleta": { orders: 1000, fullOrders: null },
        "org-full": { orders: null, fullOrders: 5000 },
        "org-missing": { orders: null, fullOrders: null },
      });
      expect(calls.latest).toHaveBeenCalledOnce();
      expect(calls.latest).toHaveBeenCalledWith([
        "org-one",
        "org-zero",
        "org-coleta",
        "org-full",
        "org-missing",
      ]);
      expect(calls.transaction).not.toHaveBeenCalled();
      expect(calls.insert).not.toHaveBeenCalled();
    }
  );
  it("normaliza case/espaços e deduplica IDs antes da consulta", async () => {
    const result = await orderPackagesRouter
      .createCaller(context("user"))
      .currentForExport({
        organizacaoIds: [" ORG-ONE ", "org-one", "ORG-ONE"],
      });
    expect(calls.latest).toHaveBeenCalledWith(["org-one"]);
    expect(Object.keys(result)).toEqual(["org-one"]);
  });
  it("lote vazio não consulta banco", async () => {
    expect(
      await orderPackagesRouter
        .createCaller(context("user"))
        .currentForExport({ organizacaoIds: [] })
    ).toEqual({});
    expect(calls.read).not.toHaveBeenCalled();
  });
  it.each([
    ["viewer", "FORBIDDEN"],
    [null, "UNAUTHORIZED"],
  ] as const)("perfil %s não recebe mapa", async (role, code) => {
    await expect(
      orderPackagesRouter
        .createCaller(context(role))
        .currentForExport({ organizacaoIds: ["org-one"] })
    ).rejects.toMatchObject({ code });
    expect(calls.read).not.toHaveBeenCalled();
    expect(calls.latest).not.toHaveBeenCalled();
  });
  it("aceita mil IDs e rejeita mil e um antes da leitura", async () => {
    const caller = orderPackagesRouter.createCaller(context("admin"));
    await caller.currentForExport({
      organizacaoIds: Array.from(
        { length: MAX_PACKAGE_EXPORT_BATCH_ROWS },
        (_, i) => `org-${i}`
      ),
    });
    expect(calls.latest.mock.calls[0][0]).toHaveLength(1000);
    calls.read.mockClear();
    await expect(
      caller.currentForExport({
        organizacaoIds: Array.from(
          { length: MAX_PACKAGE_EXPORT_BATCH_ROWS + 1 },
          (_, i) => `org-${i}`
        ),
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(calls.read).not.toHaveBeenCalled();
  });
  it.each([[""], [" "], ["x".repeat(37)]])(
    "ID inválido é rejeitado antes da consulta",
    async invalid => {
      await expect(
        orderPackagesRouter
          .createCaller(context("user"))
          .currentForExport({ organizacaoIds: [invalid] })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(calls.read).not.toHaveBeenCalled();
    }
  );
  it("consulta a revisão atual a cada chamada, sem manter snapshot antigo", async () => {
    const caller = orderPackagesRouter.createCaller(context("admin"));
    await caller.currentForExport({ organizacaoIds: ["org-one"] });
    calls.latest.mockResolvedValueOnce(
      new Map([["org-one", record("ORG-ONE", 4000, 0, 21)]])
    );
    expect(
      await caller.currentForExport({ organizacaoIds: ["org-one"] })
    ).toEqual({ "org-one": { orders: 4000, fullOrders: 0 } });
    expect(calls.latest).toHaveBeenCalledTimes(2);
  });
  it("erro de consulta é propagado sem devolver mapa vazio enganoso", async () => {
    calls.latest.mockRejectedValueOnce(new Error("read failed"));
    await expect(
      orderPackagesRouter
        .createCaller(context("user"))
        .currentForExport({ organizacaoIds: ["org-one"] })
    ).rejects.toThrow("read failed");
    expect(calls.insert).not.toHaveBeenCalled();
  });
});
