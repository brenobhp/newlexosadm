import { beforeEach, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/mysql2";
import { getTableConfig } from "drizzle-orm/mysql-core";
import { organizationConsumptionSettings } from "../drizzle/schema";
import type { TrpcContext } from "./_core/context";
import {
  createOrderConsumptionSettingsRepository,
  getCurrentConsumptionSettings,
  orderConsumptionSettingsRouter,
  saveConsumptionSettings,
  withOrderConsumptionSettingsTransaction,
  type ConsumptionOrganizationLink,
  type ConsumptionSettingsRecord,
  type OrderConsumptionSettingsRepository,
} from "./orderConsumptionSettings";

const getDb = vi.hoisted(() => vi.fn());
vi.mock("./db", () => ({ getDb }));
const revision1 = "b8788aa1-093d-4113-945a-d377004a53e1";
const revision2 = "b8788aa1-093d-4113-945a-d377004a53e2";
const custom = (
  extra: Partial<ConsumptionSettingsRecord> = {}
): ConsumptionSettingsRecord => ({
  organizacaoId: "org1",
  startDay: 5,
  endDay: 4,
  revision: revision1,
  userId: 7,
  updatedAt: new Date("2026-12-01T00:00:00Z"),
  ...extra,
});

function memory(initial: ConsumptionSettingsRecord | null = null) {
  let record = initial;
  let links: ConsumptionOrganizationLink[] = [
    { organizacaoId: "ORG1", canal: "INBOUND" },
    { organizacaoId: " org1 ", canal: "INBOUND" },
  ];
  const calls: string[] = [];
  const repo: OrderConsumptionSettingsRepository = {
    findLinks: vi.fn(async (id, lock) => {
      calls.push(`links:${id}:${!!lock}`);
      return links.filter(
        link => link.organizacaoId.trim().toLowerCase() === id
      );
    }),
    findOverride: vi.fn(async (id, lock) => {
      calls.push(`override:${id}:${!!lock}`);
      return record && record.organizacaoId === id ? record : null;
    }),
    insert: vi.fn(async next => {
      calls.push("insert");
      record = next;
    }),
    replace: vi.fn(async (next, revision) => {
      calls.push(`replace:${revision}`);
      if (record?.revision !== revision) return false;
      record = next;
      return true;
    }),
    remove: vi.fn(async (_id, revision) => {
      calls.push(`remove:${revision}`);
      if (record?.revision !== revision) return false;
      record = null;
      return true;
    }),
  };
  return {
    repo,
    calls,
    record: () => record,
    setLinks: (next: ConsumptionOrganizationLink[]) => {
      links = next;
    },
  };
}

/** Driver double captures actual Drizzle SQL. It cannot establish a network connection. */
function fixture(replies: unknown[] = []) {
  const queries: { sql: string; params: unknown[] }[] = [];
  const driver = {
    query: vi.fn(async (query: { sql: string }, params: unknown[]) => {
      queries.push({ sql: query.sql, params });
      const fallback = /^select/i.test(query.sql) ? [] : { affectedRows: 1 };
      return [replies.shift() ?? fallback, []];
    }),
  };
  const db = drizzle(driver as any);
  const transaction = vi.fn(async work => work(db));
  Object.assign(db, { transaction });
  return {
    db,
    repo: createOrderConsumptionSettingsRepository(db),
    queries,
    transaction,
  };
}

function context(
  role: NonNullable<TrpcContext["user"]>["role"] | null
): TrpcContext {
  return {
    user: role
      ? {
          id: 7,
          name: "Autor",
          email: "autor@example.test",
          role,
          openId: "test-only",
          loginMethod: "manus",
          createdAt: new Date(),
          updatedAt: new Date(),
          lastSignedIn: new Date(),
        }
      : null,
    req: { headers: {}, protocol: "https" } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  getDb.mockReset();
});

describe("ciclo por organização lógica: serviço sem banco", () => {
  it("normaliza lower/trim e compartilha uma configuração por vários Códigos T", async () => {
    const h = memory();
    const result = await getCurrentConsumptionSettings(h.repo, " ORG1 ");
    expect(result).toMatchObject({
      organizacaoId: "org1",
      channel: "INBOUND",
      isCustom: false,
      cycle: { startDay: 21, endDay: 20 },
      expectedRevision: null,
      userId: null,
      updatedAt: null,
    });
    expect(h.calls).toEqual(["links:org1:false", "override:org1:false"]);
    expect(h.repo.insert).not.toHaveBeenCalled();
    expect(h.repo.replace).not.toHaveBeenCalled();
    expect(h.repo.remove).not.toHaveBeenCalled();
  });
  it("qualquer vínculo AR define canal canônico sem depender da ordem", async () => {
    const h = memory();
    h.setLinks([
      { organizacaoId: "org1", canal: "INBOUND" },
      { organizacaoId: "ORG1", canal: " ar " },
    ]);
    expect(await getCurrentConsumptionSettings(h.repo, "ORG1")).toMatchObject({
      channel: "AR",
      cycle: { startDay: 1, endDay: 31 },
      expectedRevision: null,
    });
    h.setLinks([{ organizacaoId: "org1", canal: "INBOUND" }]);
    expect((await getCurrentConsumptionSettings(h.repo, "org1")).cycle).toEqual(
      { startDay: 21, endDay: 20 }
    );
  });
  it("custom prevalece mesmo após alteração de canal e defaultCycle é sempre atualizado", async () => {
    const h = memory(custom());
    h.setLinks([{ organizacaoId: "org1", canal: "AR" }]);
    expect(await getCurrentConsumptionSettings(h.repo, "org1")).toMatchObject({
      cycle: { startDay: 5, endDay: 4 },
      defaultCycle: { startDay: 1, endDay: 31 },
      isCustom: true,
      expectedRevision: revision1,
    });
  });
  it("current e save retornam NOT_FOUND para organização inexistente, sem criar vínculos", async () => {
    const h = memory(custom());
    await expect(
      getCurrentConsumptionSettings(h.repo, "missing")
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      saveConsumptionSettings(
        h.repo,
        {
          organizacaoId: "missing",
          expectedRevision: null,
          cycle: { startDay: 1, endDay: 31 },
        },
        7
      )
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(h.repo.findOverride).not.toHaveBeenCalled();
    expect(h.repo.insert).not.toHaveBeenCalled();
  });
  it("primeira configuração trava vínculos antes de ler revisão e cria UUID + autor", async () => {
    const h = memory();
    const result = await saveConsumptionSettings(
      h.repo,
      {
        organizacaoId: " ORG1 ",
        expectedRevision: null,
        cycle: { startDay: 31, endDay: 30 },
      },
      8
    );
    expect(h.calls).toEqual([
      "links:org1:true",
      "override:org1:true",
      "insert",
    ]);
    expect(result).toMatchObject({
      organizacaoId: "org1",
      isCustom: true,
      userId: 8,
      cycle: { startDay: 31, endDay: 30 },
    });
    expect(result.expectedRevision).toMatch(/^[a-f0-9-]{36}$/);
    expect(result.updatedAt).toBeInstanceOf(Date);
  });
  it("salva explicitamente padrão como custom: mudança posterior de canal não altera override", async () => {
    const h = memory();
    await saveConsumptionSettings(
      h.repo,
      {
        organizacaoId: "org1",
        expectedRevision: null,
        cycle: { startDay: 21, endDay: 20 },
      },
      7
    );
    h.setLinks([{ organizacaoId: "org1", canal: "AR" }]);
    expect(await getCurrentConsumptionSettings(h.repo, "org1")).toMatchObject({
      isCustom: true,
      cycle: { startDay: 21, endDay: 20 },
      defaultCycle: { startDay: 1, endDay: 31 },
    });
  });
  it("atualiza com CAS e preserva a revisão quando os mesmos valores são salvos", async () => {
    const h = memory(custom());
    const same = await saveConsumptionSettings(
      h.repo,
      {
        organizacaoId: "org1",
        expectedRevision: revision1,
        cycle: { startDay: 5, endDay: 4 },
      },
      9
    );
    expect(same.expectedRevision).toBe(revision1);
    expect(h.repo.replace).not.toHaveBeenCalled();
    const updated = await saveConsumptionSettings(
      h.repo,
      {
        organizacaoId: "org1",
        expectedRevision: revision1,
        cycle: { startDay: 10, endDay: 9 },
      },
      9
    );
    expect(updated.expectedRevision).not.toBe(revision1);
    expect(h.repo.replace).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 9, startDay: 10 }),
      revision1
    );
  });
  it.each([null, revision2])(
    "rejeita revisão stale %s antes de qualquer DML",
    async revision => {
      const h = memory(custom());
      await expect(
        saveConsumptionSettings(
          h.repo,
          {
            organizacaoId: "org1",
            expectedRevision: revision,
            cycle: { startDay: 1, endDay: 31 },
          },
          7
        )
      ).rejects.toMatchObject({ code: "CONFLICT" });
      expect(h.repo.insert).not.toHaveBeenCalled();
      expect(h.repo.replace).not.toHaveBeenCalled();
      expect(h.repo.remove).not.toHaveBeenCalled();
    }
  );
  it("reset apaga só override, retorna default do canal relido e null revision", async () => {
    const h = memory(custom());
    h.setLinks([{ organizacaoId: "org1", canal: "AR" }]);
    expect(
      await saveConsumptionSettings(
        h.repo,
        { organizacaoId: "org1", expectedRevision: revision1, cycle: null },
        7
      )
    ).toMatchObject({
      cycle: { startDay: 1, endDay: 31 },
      expectedRevision: null,
      isCustom: false,
      userId: null,
    });
    expect(h.repo.remove).toHaveBeenCalledWith("org1", revision1);
    expect(h.record()).toBeNull();
    const restored = await saveConsumptionSettings(
      h.repo,
      {
        organizacaoId: "org1",
        expectedRevision: null,
        cycle: { startDay: 5, endDay: 4 },
      },
      7
    );
    expect(restored.isCustom).toBe(true);
    expect(restored.expectedRevision).not.toBe(revision1);
    await expect(
      saveConsumptionSettings(
        h.repo,
        { organizacaoId: "org1", expectedRevision: revision1, cycle: null },
        7
      )
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("reset sem override é idempotente e não realiza delete", async () => {
    const h = memory();
    expect(
      (
        await saveConsumptionSettings(
          h.repo,
          { organizacaoId: "org1", expectedRevision: null, cycle: null },
          7
        )
      ).isCustom
    ).toBe(false);
    expect(h.repo.remove).not.toHaveBeenCalled();
  });
  it("dois escritores com a mesma revisão não sobrescrevem o primeiro", async () => {
    const h = memory();
    await saveConsumptionSettings(
      h.repo,
      {
        organizacaoId: "org1",
        expectedRevision: null,
        cycle: { startDay: 2, endDay: 1 },
      },
      7
    );
    await expect(
      saveConsumptionSettings(
        h.repo,
        {
          organizacaoId: "org1",
          expectedRevision: null,
          cycle: { startDay: 3, endDay: 2 },
        },
        8
      )
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(h.record()?.startDay).toBe(2);
    expect(h.repo.insert).toHaveBeenCalledTimes(1);
  });
  it.each(["replace", "remove"] as const)(
    "CAS %s sem affectedRows falha como CONFLICT",
    async operation => {
      const h = memory(custom());
      vi.mocked(h.repo[operation]).mockResolvedValue(false);
      await expect(
        saveConsumptionSettings(
          h.repo,
          {
            organizacaoId: "org1",
            expectedRevision: revision1,
            cycle: operation === "remove" ? null : { startDay: 1, endDay: 31 },
          },
          7
        )
      ).rejects.toMatchObject({ code: "CONFLICT" });
    }
  );
});

describe("ciclo: router, permissões e validação sem banco real", () => {
  it.each(["admin", "contract_admin", "user", "viewer"] as const)(
    "%s pode ler default",
    async role => {
      const h = fixture([
        [
          ["ORG1", "INBOUND"],
          ["ORG1", "AR"],
        ],
        [],
      ]);
      getDb.mockResolvedValue(h.db);
      expect(
        await orderConsumptionSettingsRouter
          .createCaller(context(role))
          .current({ organizacaoId: " ORG1 " })
      ).toMatchObject({ channel: "AR", expectedRevision: null });
      expect(h.queries.every(q => q.sql.startsWith("select"))).toBe(true);
      expect(h.transaction).not.toHaveBeenCalled();
    }
  );
  it.each(["admin", "contract_admin"] as const)(
    "%s pode salvar em transação e restaurar padrão",
    async role => {
      const h = fixture([[["ORG1", "INBOUND"]], [], { affectedRows: 1 }]);
      getDb.mockResolvedValue(h.db);
      const result = await orderConsumptionSettingsRouter
        .createCaller(context(role))
        .save({
          organizacaoId: " ORG1 ",
          expectedRevision: null,
          cycle: { startDay: 1, endDay: 31 },
        });
      expect(result).toMatchObject({ isCustom: true, userId: 7 });
      expect(h.transaction).toHaveBeenCalledOnce();
      expect(h.queries[0].sql).toContain("for update");
      expect(h.queries[1].sql).toContain("for update");
      expect(h.queries[2].sql).toMatch(
        /^insert into `organization_consumption_settings`/
      );
      const reset = fixture([
        [["ORG1", "AR"]],
        [["org1", 1, 31, result.expectedRevision, 7, "2026-12-01 00:00:00"]],
        { affectedRows: 1 },
      ]);
      getDb.mockResolvedValue(reset.db);
      expect(
        await orderConsumptionSettingsRouter.createCaller(context(role)).save({
          organizacaoId: "org1",
          expectedRevision: result.expectedRevision,
          cycle: null,
        })
      ).toMatchObject({
        isCustom: false,
        expectedRevision: null,
        channel: "AR",
      });
      expect(reset.queries[2].sql).toMatch(
        /^delete from `organization_consumption_settings`/
      );
    }
  );
  it.each(["user", "viewer"] as const)(
    "%s não pode salvar nem resetar e não alcança o DB",
    async role => {
      const caller = orderConsumptionSettingsRouter.createCaller(context(role));
      for (const cycle of [null, { startDay: 1, endDay: 31 }])
        await expect(
          caller.save({ organizacaoId: "org1", expectedRevision: null, cycle })
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(getDb).not.toHaveBeenCalled();
    }
  );
  it("não autenticado não lê nem salva", async () => {
    const caller = orderConsumptionSettingsRouter.createCaller(context(null));
    await expect(
      caller.current({ organizacaoId: "org1" })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      caller.save({
        organizacaoId: "org1",
        expectedRevision: null,
        cycle: null,
      })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(getDb).not.toHaveBeenCalled();
  });
  it("credencial de integração não recebe acesso mesmo junto com sessão", async () => {
    for (const byPrincipal of [true, false]) {
      const ctx = context("admin");
      if (byPrincipal)
        Object.assign(ctx.req, { integrationPrincipal: { keyId: 1 } });
      else ctx.req.headers.authorization = "[REMOVIDO:CREDENCIAL]";
      const caller = orderConsumptionSettingsRouter.createCaller(ctx);
      await expect(
        caller.current({ organizacaoId: "org1" })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        caller.save({
          organizacaoId: "org1",
          expectedRevision: null,
          cycle: null,
        })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(getDb).not.toHaveBeenCalled();
  });
  it.each([
    { cycle: { startDay: 0, endDay: 20 } },
    { cycle: { startDay: 21, endDay: 32 } },
    { cycle: { startDay: 1.5, endDay: 20 } },
    { cycle: { startDay: "21", endDay: 20 } },
    { cycle: { startDay: 1 } },
    { cycle: undefined },
    { expectedRevision: "not-a-uuid" },
    { expectedRevision: undefined },
    { organizacaoId: "   " },
    { organizacaoId: "x".repeat(37) },
    { reset: true },
  ])("rejeita input inválido %j antes de acessar DB", async invalid => {
    await expect(
      orderConsumptionSettingsRouter.createCaller(context("admin")).save({
        organizacaoId: "org1",
        expectedRevision: null,
        cycle: null,
        ...invalid,
      } as any)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(getDb).not.toHaveBeenCalled();
  });
  it("NOT_FOUND sem organização e só os endpoints previstos", async () => {
    const h = fixture([[]]);
    getDb.mockResolvedValue(h.db);
    await expect(
      orderConsumptionSettingsRouter
        .createCaller(context("viewer"))
        .current({ organizacaoId: "missing" })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(Object.keys(orderConsumptionSettingsRouter._def.procedures)).toEqual(
      ["current", "save"]
    );
  });
});

describe("ciclo: SQL real gerado pelo Drizzle com driver mock", () => {
  it("normaliza consulta e trava todos os vínculos ordenados, inclusive sem override", async () => {
    const h = fixture([
      [
        ["ORG1", "AR"],
        [" org1 ", "INBOUND"],
      ],
    ]);
    expect(await h.repo.findLinks(" ORG1 ", true)).toHaveLength(2);
    expect(h.queries[0].sql).toContain(
      "lower(trim(`organizacoes`.`organizacao_id`)) = ?"
    );
    expect(h.queries[0].sql).toContain(
      "order by `organizacoes`.`id` asc for update"
    );
    expect(h.queries[0].params).toEqual(["org1"]);
  });
  it("override locking read usa PK organização e não replica Código T", async () => {
    const h = fixture([
      [["org1", 21, 20, revision1, 7, "2026-12-01 00:00:00"]],
    ]);
    expect(await h.repo.findOverride("org1", true)).toMatchObject({
      revision: revision1,
      startDay: 21,
    });
    expect(h.queries[0].sql).toMatch(
      /where `organization_consumption_settings`.`organizacao_id` = \? limit \? for update$/
    );
    expect(h.queries[0].sql).not.toMatch(/join|codigo_t/);
  });
  it("UPDATE e DELETE fazem CAS por orgId + revision e não alteram organizações/financeiro", async () => {
    const h = fixture();
    expect(
      await h.repo.replace(custom({ revision: revision2 }), revision1)
    ).toBe(true);
    expect(await h.repo.remove("org1", revision2)).toBe(true);
    for (const query of h.queries) {
      expect(query.sql).toContain(
        "where (`organization_consumption_settings`.`organizacao_id` = ? and `organization_consumption_settings`.`revision` = ?)"
      );
      expect(query.sql).not.toMatch(
        /`organizacoes`|`contratos`|`organization_order_package_history`/
      );
    }
    expect(h.queries[0].params.slice(-2)).toEqual(["org1", revision1]);
    expect(h.queries[1].params).toEqual(["org1", revision2]);
  });
  it("affectedRows zero retorna false, erros de transação propagam sem sucesso", async () => {
    const h = fixture([{ affectedRows: 0 }, { affectedRows: 0 }]);
    expect(await h.repo.replace(custom(), revision1)).toBe(false);
    expect(await h.repo.remove("org1", revision1)).toBe(false);
    getDb.mockResolvedValue({
      transaction: async () => {
        throw new Error("rollback synthetic");
      },
    });
    await expect(
      withOrderConsumptionSettingsTransaction(async () => "not committed")
    ).rejects.toThrow("rollback synthetic");
  });
  it("schema tem somente as seis colunas exigidas e PK organizacao_id", () => {
    const table = getTableConfig(organizationConsumptionSettings);
    expect(table.name).toBe("organization_consumption_settings");
    expect(table.columns.map(column => column.name)).toEqual([
      "organizacao_id",
      "start_day",
      "end_day",
      "revision",
      "user_id",
      "updated_at",
    ]);
    expect(
      table.columns.find(column => column.name === "organizacao_id")?.primary
    ).toBe(true);
  });
});
