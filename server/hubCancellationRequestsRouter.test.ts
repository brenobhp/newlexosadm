import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";

const getRequests = vi.hoisted(() => vi.fn());
vi.mock("./hubCancellationRequests", () => ({ getMonthlyHubCancellationRequests: getRequests }));
import { appRouter } from "./routers";

function context(role: "admin" | "user" | "viewer" | null): TrpcContext {
  return {
    user: role === null ? null : {
      id: 1, openId: "test-only", name: "Teste", email: "test@example.invalid", role,
      loginMethod: "manus", createdAt: new Date(0), updatedAt: new Date(0), lastSignedIn: new Date(0),
    },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

beforeEach(() => {
  getRequests.mockReset();
  getRequests.mockResolvedValue([{ key: "02/2026", requestCount: 1, requestValue: 100, requestPercent: 10, openingMrr: 1000, unvaluedCount: 0, mes: "Fev", ano: 2026, label: "Fev/2026" }]);
});

describe("Analytics HUB requests: protected tRPC endpoint", () => {
  it("rejects unauthenticated access without consulting data", async () => {
    await expect(appRouter.createCaller(context(null)).analytics.hubCancellationRequests()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(getRequests).not.toHaveBeenCalled();
  });

  it("rejects viewer access without consulting data", async () => {
    await expect(appRouter.createCaller(context("viewer")).analytics.hubCancellationRequests()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(getRequests).not.toHaveBeenCalled();
  });

  it.each(["admin", "user"] as const)("allows %s and defaults to ALL/gross", async (role) => {
    const result = await appRouter.createCaller(context(role)).analytics.hubCancellationRequests();
    expect(getRequests).toHaveBeenCalledWith("ALL", "bruto");
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ requestCount: 1, requestValue: 100 });
  });

  it("forwards AR and net without using OAuth credentials in the query", async () => {
    await appRouter.createCaller(context("user")).analytics.hubCancellationRequests({ channel: "AR", tipoFaturamento: "liquido" });
    expect(getRequests).toHaveBeenCalledWith("AR", "liquido");
  });

  it("fills defaults in an empty input object", async () => {
    await appRouter.createCaller(context("user")).analytics.hubCancellationRequests({});
    expect(getRequests).toHaveBeenCalledWith("ALL", "bruto");
  });

  it("rejects invalid channel and billing mode", async () => {
    const caller = appRouter.createCaller(context("user"));
    await expect(caller.analytics.hubCancellationRequests({ channel: "ERP" as any })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller.analytics.hubCancellationRequests({ tipoFaturamento: "invalid" as any })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(getRequests).not.toHaveBeenCalled();
  });

  it("propagates data-source errors instead of presenting a successful zero series", async () => {
    getRequests.mockRejectedValueOnce(new Error("Fonte indisponível"));
    await expect(appRouter.createCaller(context("user")).analytics.hubCancellationRequests()).rejects.toThrow("Fonte indisponível");
  });
});
