import { beforeEach, describe, expect, it, vi } from "vitest";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { normalizeClientCode, sanitizeClientCodes } from "../shared/clientCode";

const mocks = vi.hoisted(() => ({ execute: vi.fn(), getDb: vi.fn() }));
vi.mock("./db", async importOriginal => ({
  ...await importOriginal<typeof import("./db")>(),
  getDb: mocks.getDb,
}));
import { contratosRouter } from "./contratos";
const ctx: any = { user: { id: 1, role: "admin", openId: "test-admin" }, req: {}, res: {} };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getDb.mockResolvedValue({ execute: mocks.execute });
});

describe("Código T válido sem padrões de produto adicionais", () => {
  it("normalizes valid codes and preserves legacy formats", () => {
    expect(normalizeClientCode(" t75282 ")).toBe("T75282");
    expect(normalizeClientCode(" t-legacy/001 ")).toBe("T-LEGACY/001");
  });
  it("rejects missing and placeholder values without converting objects into codes", () => {
    for (const value of [null, undefined, "", "  ", "(vazio)", " (VAZIO) ", "vazio", "null", "(null)", "undefined", {}, []]) {
      expect(normalizeClientCode(value)).toBe("");
    }
  });
  it("deduplicates after normalization and safely handles non-array lists", () => {
    expect(sanitizeClientCodes(["(vazio)", " t75282 ", "T75282", " tdclrt ", "", null])).toEqual(["T75282", "TDCLRT"]);
    expect(sanitizeClientCodes(null)).toEqual([]);
  });
});

describe("Seletores e jobs de contratos", () => {
  it("filters all four selection modes without changing the legacy fixture rows", async () => {
    const rows = [{ codigo_t: "(vazio)" }, { codigo_t: " " }, { codigo_t: " t75282 " }, { codigo_t: "T75282" }, { codigo_t: "TDCLRT" }];
    mocks.execute.mockResolvedValue([rows]);
    const caller = contratosRouter.createCaller(ctx);
    expect(await caller.getAllClientCodes()).toEqual(["T75282", "TDCLRT"]);
    expect(await caller.getRecentContractClients()).toEqual(["T75282", "TDCLRT"]);
    expect(await caller.getClientsByProduct({ produto: "HUB" })).toEqual(["T75282", "TDCLRT"]);
    expect(await caller.getClientsOlderThan({ datetime: "2026-10-19 00:00:00" })).toEqual(["T75282", "TDCLRT"]);
    expect(rows[0]).toEqual({ codigo_t: "(vazio)" });
    expect(rows).toHaveLength(5);
  });
  it("rejects a job containing no valid code before accessing the database", async () => {
    const caller = contratosRouter.createCaller(ctx);
    await expect(caller.createContratosJob({ totalClients: 2, clientCodes: ["(vazio)", " "] })).rejects.toThrow("Código T válido");
    expect(mocks.getDb).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });
  it("creates a job with valid normalized codes and the matching client count", async () => {
    mocks.execute.mockResolvedValue([[]]);
    const caller = contratosRouter.createCaller(ctx);
    await caller.createContratosJob({ totalClients: 999, clientCodes: ["(vazio)", " t75282 ", "T75282", "TDCLRT"] });
    const query = new MySqlDialect().sqlToQuery(mocks.execute.mock.calls[0][0]);
    expect(query.params).toContain(2);
    expect(query.params).not.toContain(999);
    expect(query.params).toContain(JSON.stringify(["T75282", "TDCLRT"]));
  });
  it("rejects invalid results before incrementing counters or writing contracts", async () => {
    const caller = contratosRouter.createCaller(ctx);
    await expect(caller.appendContratosResults({ jobId: "test", clientCode: " (vazio) ", records: [] })).rejects.toThrow("Código T inválido");
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});
