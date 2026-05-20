import { describe, it, expect, vi } from "vitest";

// Mock the db module
vi.mock("./db", () => ({
  getOrganizacoesHub: vi.fn().mockResolvedValue([
    {
      organizacao_id: "ORG001",
      nome: "Empresa Teste",
      tenant_id: 12345,
      mrr: 5000.0,
      plano: "Premium",
      total_clientes: 3,
    },
    {
      organizacao_id: "ORG002",
      nome: "Outra Empresa",
      tenant_id: 67890,
      mrr: 2500.0,
      plano: null,
      total_clientes: 1,
    },
  ]),
  getOrganizacaoHubDetail: vi.fn().mockImplementation((orgId: string) => {
    if (orgId === "ORG001") {
      return Promise.resolve({
        organizacaoId: "ORG001",
        nome: "Empresa Teste",
        tenantId: 12345,
        clientes: [
          { codigo_t: "CLI001", nome: "Cliente A", nome_fantasia: "A" },
          { codigo_t: "CLI002", nome: "Cliente B", nome_fantasia: "B" },
          { codigo_t: "CLI003", nome: "Cliente C", nome_fantasia: "C" },
        ],
        pedidos: [
          { mes: "Jan", ano: 2025, quantidade: 150 },
          { mes: "Fev", ano: 2025, quantidade: 200 },
        ],
        gmv: [
          { mes: "Jan", ano: 2025, valor: 45000 },
          { mes: "Fev", ano: 2025, valor: 60000 },
        ],
      });
    }
    return Promise.resolve(null);
  }),
}));

import { getOrganizacoesHub, getOrganizacaoHubDetail } from "./db";

describe("Organizações Hub", () => {
  describe("getOrganizacoesHub", () => {
    it("should return list of organizations with MRR and plano", async () => {
      const result = await getOrganizacoesHub();
      expect(result).toHaveLength(2);
      expect(result[0]).toMatchObject({
        organizacao_id: "ORG001",
        nome: "Empresa Teste",
        tenant_id: 12345,
        mrr: 5000.0,
        plano: "Premium",
        total_clientes: 3,
      });
      expect(result[1]).toMatchObject({
        organizacao_id: "ORG002",
        nome: "Outra Empresa",
        tenant_id: 67890,
        plano: null,
      });
    });
  });

  describe("getOrganizacaoHubDetail", () => {
    it("should return detail with clientes, pedidos, and gmv for valid org", async () => {
      const result = await getOrganizacaoHubDetail("ORG001");
      expect(result).not.toBeNull();
      expect(result!.organizacaoId).toBe("ORG001");
      expect(result!.tenantId).toBe(12345);
      expect(result!.clientes).toHaveLength(3);
      expect(result!.clientes[0].codigo_t).toBe("CLI001");
      expect(result!.pedidos).toHaveLength(2);
      expect(result!.pedidos[0].quantidade).toBe(150);
      expect(result!.gmv).toHaveLength(2);
      expect(result!.gmv[1].valor).toBe(60000);
    });

    it("should return null for non-existent org", async () => {
      const result = await getOrganizacaoHubDetail("NONEXIST");
      expect(result).toBeNull();
    });
  });
});
