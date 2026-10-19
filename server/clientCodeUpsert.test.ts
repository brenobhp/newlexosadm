import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  limit: vi.fn(), values: vi.fn(), writeWhere: vi.fn(), select: vi.fn(), insert: vi.fn(), update: vi.fn(),
}));
vi.mock("drizzle-orm/mysql2", () => ({
  drizzle: () => ({
    select: mocks.select,
    insert: mocks.insert,
    update: mocks.update,
  }),
}));
import { upsertClientes, upsertContratos } from "./db";

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "[REMOVIDO:CONNECTION_STRING]");
  vi.clearAllMocks();
  mocks.limit.mockResolvedValue([]);
  mocks.values.mockResolvedValue(undefined);
  mocks.writeWhere.mockResolvedValue(undefined);
  mocks.select.mockReturnValue({ from: () => ({ where: () => ({ limit: mocks.limit }) }) });
  mocks.insert.mockReturnValue({ values: mocks.values });
  mocks.update.mockReturnValue({ set: () => ({ where: mocks.writeWhere }) });
});

describe("Novos códigos inválidos não são persistidos", () => {
  it("rejects placeholder clients before querying or writing the mocked database", async () => {
    const result = await upsertClientes([{ codigo_t: "(vazio)" }, { codigo_t: "   " }, { codigo_t: null }]);
    expect(result).toMatchObject({ inserted: 0, updated: 0 });
    expect(result.errors).toHaveLength(3);
    expect(mocks.select).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("normalizes valid clients and skips invalid rows without losing valid rows", async () => {
    const result = await upsertClientes([{ codigo_t: "(vazio)" }, { codigo_t: " t75282 ", nome: "Cliente teste" }]);
    expect(result).toMatchObject({ inserted: 1, updated: 0 });
    expect(result.errors).toHaveLength(1);
    expect(mocks.values).toHaveBeenCalledWith(expect.objectContaining({ codigoT: "T75282", nome: "Cliente teste" }));
  });
  it("rejects invalid contract codes before querying or writing any contract", async () => {
    const result = await upsertContratos([
      { codigo_t: " (VAZIO) ", numero_contrato: "C1", codigo_produto: "P1" },
      { codigo_t: " ", numero_contrato: "C1", codigo_produto: "P1" },
    ]);
    expect(result).toMatchObject({ inserted: 0, updated: 0 });
    expect(result.errors).toHaveLength(2);
    expect(mocks.select).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("keeps valid contract identity and data while normalizing the client code", async () => {
    const result = await upsertContratos([{ codigo_t: " t75282 ", numero_contrato: "C1", codigo_produto: "P1", item: "2" }]);
    expect(result).toMatchObject({ inserted: 1, updated: 0, errors: [] });
    expect(mocks.values).toHaveBeenCalledWith(expect.objectContaining({ codigoT: "T75282", numeroContrato: "C1", codigoProduto: "P1", item: "2" }));
  });
});
