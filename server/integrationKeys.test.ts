import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTableConfig, MySqlDialect } from "drizzle-orm/mysql-core";

const dbMocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  listRows: [] as any[],
  principalRows: [] as any[],
  insertValues: vi.fn(),
  returningId: vi.fn(),
  updateSet: vi.fn(),
  updateWhere: vi.fn(),
  db: null as any,
}));

vi.mock("./db", () => ({ getDb: dbMocks.getDb }));

import {
  createIntegrationKey,
  findIntegrationPrincipal,
  generateIntegrationCredential,
  hashIntegrationToken,
  listIntegrationKeys,
  parseIntegrationScopes,
  revokeIntegrationKey,
} from "./integrationKeys";
import { integrationApiKeys, integrationImportJobs } from "../drizzle/schema";
import { integrationKeysRouter } from "./integrationKeysRouter";

function mockedDb() {
  const limit = vi.fn(() => Promise.resolve(dbMocks.principalRows));
  const where = vi.fn(() => ({ limit }));
  const innerJoin = vi.fn(() => ({ where }));
  const orderBy = vi.fn(() => Promise.resolve(dbMocks.listRows));
  const leftJoin = vi.fn(() => ({ orderBy }));
  const from = vi.fn(() => ({ innerJoin, leftJoin, where }));
  const select = vi.fn(() => ({ from }));

  dbMocks.insertValues.mockReturnValue({ $returningId: dbMocks.returningId });
  dbMocks.updateSet.mockReturnValue({ where: dbMocks.updateWhere });

  return {
    select,
    insert: vi.fn(() => ({ values: dbMocks.insertValues })),
    update: vi.fn(() => ({ set: dbMocks.updateSet })),
  };
}

function context(role: "admin" | "user" | "viewer" | null) {
  return {
    user: role === null ? null : {
      id: role === "admin" ? 11 : 22,
      openId: `${role}-test`,
      email: `${role}@example.test`,
      name: role,
      loginMethod: "manus",
      role,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: { headers: {}, protocol: "https" },
    res: { clearCookie: () => undefined },
  } as any;
}

function validToken() {
  return `alx_live_${"a".repeat(43)}`;
}

function activeKey(overrides: Record<string, unknown> = {}) {
  const token = validToken();
  return {
    id: 7,
    name: "Produção",
    tokenHash: hashIntegrationToken(token),
    scopesJson: JSON.stringify(["clientes:write"]),
    revokedAt: null,
    userId: 11,
    role: "admin",
    email: "admin@example.test",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  dbMocks.listRows = [];
  dbMocks.principalRows = [];
  dbMocks.returningId.mockResolvedValue([{ id: 41 }]);
  dbMocks.updateWhere.mockResolvedValue(undefined);
  dbMocks.db = mockedDb();
  dbMocks.getDb.mockResolvedValue(dbMocks.db);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("integration credential material", () => {
  it("gera token alx_live_ aleatório com 32 bytes base64url, hash SHA-256 e hint não reversível", () => {
    const first = generateIntegrationCredential();
    const second = generateIntegrationCredential();

    expect(first.token).toMatch(/^alx_live_[A-Za-z0-9_-]{43}$/);
    expect(first.token).not.toBe(second.token);
    expect(first.tokenHash).toBe(hashIntegrationToken(first.token));
    expect(first.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(first.tokenHint).toMatch(/^alx_live_[A-Za-z0-9_-]{8}…[A-Za-z0-9_-]{4}$/);
    expect(first.tokenHint).not.toContain(first.token);
    expect(first.tokenHint.length).toBeLessThan(first.token.length);
  });

  it("faz parse de scopes fail-closed e elimina somente duplicatas válidas", () => {
    expect(parseIntegrationScopes('["clientes:write", "clientes:write", "contatos:write"]'))
      .toEqual(["clientes:write", "contatos:write"]);

    for (const value of ["", "null", "{}", "[]", '["clientes:write", "admin:all"]', '["clientes:write", 1]', "not-json"]) {
      expect(parseIntegrationScopes(value)).toEqual([]);
    }
  });
});

describe("integration key persistence through mocked Drizzle", () => {
  it("create persiste somente hash, hint, nome, scopes deduplicados e epoch; plaintext volta uma única vez", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-24T12:00:00.000Z"));

    const created = await createIntegrationKey("Importador ERP", ["clientes:write", "clientes:write", "contatos:write"], 11);
    const stored = dbMocks.insertValues.mock.calls[0]?.[0];

    expect(created).toMatchObject({
      id: 41,
      name: "Importador ERP",
      scopes: ["clientes:write", "contatos:write"],
      createdAt: Date.now(),
    });
    expect(created.token).toMatch(/^alx_live_[A-Za-z0-9_-]{43}$/);
    expect(stored).toEqual({
      name: "Importador ERP",
      tokenHash: hashIntegrationToken(created.token),
      tokenHint: created.tokenHint,
      scopesJson: JSON.stringify(["clientes:write", "contatos:write"]),
      createdBy: 11,
      createdAt: Date.now(),
    });
    expect(stored).not.toHaveProperty("token");
    expect(JSON.stringify(stored)).not.toContain(created.token);
  });

  it("list nunca seleciona ou retorna token plaintext/hash", async () => {
    dbMocks.listRows = [{
      id: 41,
      name: "Importador ERP",
      tokenHint: "alx_live_abcdefgh…1234",
      scopesJson: '["clientes:write"]',
      createdAt: 123,
      lastUsedAt: null,
      revokedAt: null,
      createdByName: "Admin",
    }];

    const listed = await listIntegrationKeys();
    const selection = dbMocks.db.select.mock.calls[0]?.[0];

    expect(Object.keys(selection)).not.toContain("tokenHash");
    expect(listed).toEqual([{
      id: 41,
      name: "Importador ERP",
      tokenHint: "alx_live_abcdefgh…1234",
      scopes: ["clientes:write"],
      createdAt: 123,
      lastUsedAt: null,
      revokedAt: null,
      createdByName: "Admin",
    }]);
    expect(JSON.stringify(listed)).not.toContain("tokenHash");
    expect(JSON.stringify(listed)).not.toContain("alx_live_abcdefghijklmnopqrstuvwxyzABCDEFGHIJK");
  });

  it("revoke escreve primeiro timestamp e condiciona update a revoked_at IS NULL", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-24T12:00:00.000Z"));

    await expect(revokeIntegrationKey(41, 11)).resolves.toEqual({ success: true });

    expect(dbMocks.updateSet).toHaveBeenCalledWith({ revokedAt: Date.now(), revokedBy: 11 });
    const condition = dbMocks.updateWhere.mock.calls[0]?.[0] as any;
    const { sql: sqlText } = new MySqlDialect().sqlToQuery(condition);
    expect(sqlText.toLowerCase()).toMatch(/`revoked_at`\s+is\s+null/);
  });
});

describe("findIntegrationPrincipal", () => {
  it("rejeita tokens malformados antes de consultar banco", async () => {
    for (const token of ["", "alx_live_short", `alx_test_${"a".repeat(43)}`, `alx_live_${"+".repeat(43)}`]) {
      await expect(findIntegrationPrincipal(token)).resolves.toBeNull();
    }
    expect(dbMocks.getDb).not.toHaveBeenCalled();
  });

  it.each([
    ["revogada", activeKey({ revokedAt: 123 })],
    ["dono atual não admin", activeKey({ role: "user" })],
    ["scopes inválidos", activeKey({ scopesJson: '["admin:all"]' })],
    ["hash armazenado divergente", activeKey({ tokenHash: "b".repeat(64) })],
  ])("rejeita chave %s", async (_reason, key) => {
    dbMocks.principalRows = [key];
    await expect(findIntegrationPrincipal(validToken())).resolves.toBeNull();
  });

  it("não usa cache: aceita chave válida sem expiração e revalida revogação posterior", async () => {
    dbMocks.principalRows = [activeKey({ scopesJson: '["clientes:write", "contatos:write"]' })];

    await expect(findIntegrationPrincipal(validToken())).resolves.toEqual({
      keyId: 7,
      name: "Produção",
      scopes: ["clientes:write", "contatos:write"],
      userId: 11,
      email: "admin@example.test",
    });

    dbMocks.principalRows = [activeKey({ revokedAt: 999 })];
    await expect(findIntegrationPrincipal(validToken())).resolves.toBeNull();
    expect(dbMocks.db.select).toHaveBeenCalledTimes(2);
  });
});

describe("integration keys schema contract", () => {
  it("mantém tabelas sem coluna plaintext e índices únicos de hash/job", () => {
    const keys = getTableConfig(integrationApiKeys);
    const jobs = getTableConfig(integrationImportJobs);

    expect(keys.columns.map(column => column.name)).toEqual(expect.arrayContaining([
      "id", "name", "token_hash", "token_hint", "scopes_json", "created_by", "created_at", "last_used_at", "revoked_at", "revoked_by",
    ]));
    expect(keys.columns.map(column => column.name)).not.toContain("token");
    expect(keys.indexes.find(index => index.config.name === "uq_integration_key_hash")?.config.unique).toBe(true);
    expect(jobs.indexes.find(index => index.config.name === "uq_integration_import_job")?.config.unique).toBe(true);
    expect(jobs.indexes.find(index => index.config.name === "uq_integration_import_job")?.config.columns.map(column => column.name))
      .toEqual(["job_type", "job_id"]);
  });
});

describe("integrationKeysRouter authorization and validation", () => {
  it.each(["viewer", "user", null] as const)("nega list/create/revoke para %s sem tocar DB", async role => {
    const caller = integrationKeysRouter.createCaller(context(role));

    await expect(caller.list()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.create({ name: "ERP", scopes: ["clientes:write"] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.revoke({ id: 41 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(dbMocks.getDb).not.toHaveBeenCalled();
  });

  it("valida nome e mínimo de um scope antes de chamar DB", async () => {
    const caller = integrationKeysRouter.createCaller(context("admin"));

    await expect(caller.create({ name: "   ", scopes: ["clientes:write"] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller.create({ name: "ERP", scopes: [] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller.create({ name: "x".repeat(81), scopes: ["clientes:write"] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(dbMocks.getDb).not.toHaveBeenCalled();
  });

  it("permite list/create/revoke a admin usando somente DB mockado", async () => {
    dbMocks.listRows = [{
      id: 41, name: "Existente", tokenHint: "alx_live_abcdefgh…1234", scopesJson: '["clientes:write"]',
      createdAt: 123, lastUsedAt: null, revokedAt: null, createdByName: "Admin",
    }];
    const caller = integrationKeysRouter.createCaller(context("admin"));

    await expect(caller.list()).resolves.toHaveLength(1);
    const created = await caller.create({ name: "Nova chave", scopes: ["faturamento:write"] });
    await expect(caller.revoke({ id: 41 })).resolves.toEqual({ success: true });

    expect(created).toMatchObject({ id: 41, name: "Nova chave", scopes: ["faturamento:write"] });
    expect(created.token).toMatch(/^alx_live_[A-Za-z0-9_-]{43}$/);
    expect(dbMocks.getDb).toHaveBeenCalledTimes(3);
  });
});
