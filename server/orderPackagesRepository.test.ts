import { describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/mysql2";
import {
  createOrderPackageRepository,
  withOrderPackageTransaction,
} from "./orderPackagesRepository";

const getDb = vi.hoisted(() => vi.fn());
vi.mock("./db", () => ({ getDb }));

function fixture(replies: unknown[][] = []) {
  const queries: { sql: string; params: unknown[] }[] = [];
  const driver = {
    query: vi.fn(async (query: { sql: string }, params: unknown[]) => {
      queries.push({ sql: query.sql, params });
      return [replies.shift() ?? [], []];
    }),
  };
  return {
    repo: createOrderPackageRepository(drizzle(driver as any)),
    queries,
    driver,
  };
}
const columns = (id: number, orgId: string, orders: number) => [
  id,
  orgId,
  orders,
  null,
  7,
  "Autor preservado",
  "actor@example.test",
  "manual",
  1796730000000,
];

describe("pacotes: SQL de histórico sem banco real", () => {
  it("locks organização existente mesmo antes da primeira versão, sem modificar vínculo", async () => {
    const { repo, queries } = fixture([[["ORG1", "T001", "Org um"]]]);
    expect(await repo.findLinks(["ORG1"], [], true)).toEqual([
      { organizacaoId: "ORG1", codigoT: "T001", organizationName: "Org um" },
    ]);
    expect(queries[0].sql).toMatch(/^select /);
    expect(queries[0].sql).toContain("from `organizacoes`");
    expect(queries[0].sql).toContain(
      "order by `organizacoes`.`id` asc for update"
    );
    expect(queries[0].params).toEqual(["ORG1"]);
  });
  it("preview não faz lock nem escrita", async () => {
    const { repo, queries } = fixture();
    await repo.findLinks(["ORG1"], ["T001"]);
    expect(queries[0].sql).not.toMatch(/for update|insert|update|delete/i);
    expect(queries[0].sql).toContain(" or ");
  });
  it("latest lê uma única versão por orgId, mesmo com múltiplos Códigos T", async () => {
    const { repo, queries } = fixture([
      [columns(5, "ORG1", 100), columns(8, "ORG2", 0)],
    ]);
    const result = await repo.latest(["ORG1", "ORG2"]);
    expect(result.get("org1")).toMatchObject({
      id: 5,
      orders: 100,
      actorName: "Autor preservado",
      createdAt: 1796730000000,
    });
    expect(result.get("org2")?.orders).toBe(0);
    expect(queries[0].sql).toContain("MAX(");
    expect(queries[0].sql).toContain("group by");
    expect(queries[0].sql).not.toContain("`organizacoes`");
    expect(queries[0].sql).not.toContain("`users`");
  });
  it("histórico ordena versões recentes e pagina por cursor sem perder registros", async () => {
    const { repo, queries } = fixture([
      [
        columns(7, "ORG1", 700),
        columns(6, "ORG1", 600),
        columns(5, "ORG1", 500),
      ],
    ]);
    expect(await repo.history("ORG1", 9, 2)).toMatchObject({
      items: [{ id: 7 }, { id: 6 }],
      nextCursor: 6,
    });
    expect(queries[0].sql).toContain("`id` < ?");
    expect(queries[0].sql).toContain(
      "order by `organization_order_package_history`.`id` desc limit ?"
    );
    expect(queries[0].params).toEqual(["ORG1", 9, 3]);
  });
  it("não consulta banco para listas vazias", async () => {
    const { repo, queries } = fixture();
    expect(await repo.findLinks([], [])).toEqual([]);
    expect((await repo.latest([])).size).toBe(0);
    await repo.insert([]);
    expect(queries).toHaveLength(0);
  });
  it("persistência somente INSERT na tabela histórica, sem sobrescrever pacote ou organização", async () => {
    const { repo, queries } = fixture();
    await repo.insert([
      {
        organizacaoId: "ORG1",
        orders: 0,
        previousOrders: 1000,
        actorUserId: 7,
        actorName: "Autor",
        actorEmail: null,
        source: "import",
        createdAt: 1796730000000,
      },
    ]);
    expect(queries).toHaveLength(1);
    expect(queries[0].sql).toMatch(
      /^insert into `organization_order_package_history`/
    );
    expect(queries[0].sql).not.toMatch(/on duplicate|update|delete/i);
    expect(queries[0].params).toEqual([
      "ORG1",
      0,
      1000,
      7,
      "Autor",
      null,
      "import",
      1796730000000,
    ]);
  });
  it("falha propaga pelo wrapper transacional, sem reportar sucesso", async () => {
    const transaction = vi.fn(async work => {
      await work(drizzle({ query: async () => [[], []] } as any));
      throw new Error("rollback synthetic");
    });
    getDb.mockResolvedValue({ transaction });
    await expect(
      withOrderPackageTransaction(async repo => {
        await repo.insert([]);
        return "not committed";
      })
    ).rejects.toThrow("rollback synthetic");
    expect(transaction).toHaveBeenCalledTimes(1);
  });
});
