import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import { users } from "../drizzle/schema";

const mocks = vi.hoisted(() => ({
  createUser: vi.fn(),
  updateUserRole: vi.fn(),
  getDb: vi.fn(() => {
    throw new Error("Real DB forbidden");
  }),
  mergePendingUserByEmail: vi.fn(),
  upsertUser: vi.fn(),
  exchangeCodeForToken: vi.fn(),
  getUserInfo: vi.fn(),
  createSessionToken: vi.fn(),
}));
vi.mock("./db", async importOriginal => ({
  ...(await importOriginal<typeof import("./db")>()),
  createUser: mocks.createUser,
  updateUserRole: mocks.updateUserRole,
  getDb: mocks.getDb,
  mergePendingUserByEmail: mocks.mergePendingUserByEmail,
  upsertUser: mocks.upsertUser,
}));
vi.mock("./_core/sdk", () => ({
  sdk: {
    exchangeCodeForToken: mocks.exchangeCodeForToken,
    getUserInfo: mocks.getUserInfo,
    createSessionToken: mocks.createSessionToken,
  },
}));
import { appRouter } from "./routers";
import { registerOAuthRoutes } from "./_core/oauth";

function context(role: NonNullable<TrpcContext["user"]>["role"]): TrpcContext {
  return {
    user: {
      id: 7,
      name: "Contrato",
      email: "contract@example.test",
      role,
      openId: "synthetic-contract-user",
      loginMethod: "manus",
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}
beforeEach(() => {
  vi.clearAllMocks();
});

describe("Administrador de Contratos é perfil específico, não admin geral", () => {
  it("enum mantém todos os perfis existentes e inclui contract_admin", () =>
    expect(users.role.enumValues).toEqual([
      "user",
      "admin",
      "viewer",
      "contract_admin",
    ]));
  it("admin pode pré-cadastrar perfil e trocar atribuição", async () => {
    const caller = appRouter.createCaller(context("admin"));
    await caller.admin.users.create({
      name: "Contrato",
      email: "contract@example.test",
      role: "contract_admin",
    });
    await caller.admin.users.updateRole({ userId: 7, role: "contract_admin" });
    expect(mocks.createUser).toHaveBeenCalledWith({
      name: "Contrato",
      email: "contract@example.test",
      role: "contract_admin",
    });
    expect(mocks.updateUserRole).toHaveBeenCalledWith(7, "contract_admin");
  });
  it.each(["contract_admin", "user", "viewer"] as const)(
    "%s não cria usuário ou promove perfil",
    async role => {
      const caller = appRouter.createCaller(context(role));
      await expect(
        caller.admin.users.create({
          name: "Forjado",
          email: "fake@example.test",
          role: "admin",
        })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        caller.admin.users.updateRole({ userId: 7, role: "admin" })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(mocks.createUser).not.toHaveBeenCalled();
      expect(mocks.updateUserRole).not.toHaveBeenCalled();
    }
  );
  it("contract_admin não acessa administração e importações antigas", async () => {
    const caller = appRouter.createCaller(context("contract_admin"));
    await expect(caller.admin.users.list()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(caller.organizacoes.list()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(caller.planos.list()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(caller.admin.statusAtualizacao.counts()).rejects.toMatchObject(
      { code: "FORBIDDEN" }
    );
    await expect(
      caller.importacao.clientes({ rows: [] })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller.importacao.contratos({ rows: [] })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller.importacao.organizacoes({ rows: [] })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.integrationKeys.list()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
});

describe("perfil pré-cadastrado no primeiro OAuth", () => {
  it.each(["contract_admin", "viewer", "user", "admin"] as const)(
    "mantém %s sem fallback ou promoção",
    async role => {
      let callback: any;
      registerOAuthRoutes({
        get: (_path: string, fn: any) => {
          callback = fn;
        },
      } as any);
      mocks.exchangeCodeForToken.mockResolvedValue({
        accessToken: "[REMOVIDO:CREDENCIAL]",
      });
      mocks.getUserInfo.mockResolvedValue({
        openId: "synthetic-new-open-id",
        email: "contract@example.test",
        name: "Contrato",
      });
      mocks.mergePendingUserByEmail.mockResolvedValue(role);
      mocks.upsertUser.mockResolvedValue(undefined);
      mocks.createSessionToken.mockResolvedValue("synthetic-session");
      const res: any = {
        cookie: vi.fn(),
        redirect: vi.fn(),
        status: vi.fn(() => res),
        json: vi.fn(),
      };
      await callback(
        {
          query: { code: "synthetic-code", state: "synthetic-state" },
          protocol: "https",
          headers: {},
        },
        res
      );
      expect(mocks.upsertUser).toHaveBeenCalledWith(
        expect.objectContaining({ role, openId: "synthetic-new-open-id" })
      );
      expect(res.redirect).toHaveBeenCalledWith(302, "/");
      expect(mocks.getDb).not.toHaveBeenCalled();
    }
  );
});
