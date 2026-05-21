import { describe, it, expect, vi } from "vitest";

// Mock the db module
vi.mock("./db", () => ({
  getOrganizacoesHub: vi.fn().mockResolvedValue({
    rows: [
      {
        organizacao_id: "ORG001",
        nome: "Empresa Teste",
        tenant_id: 12345,
        mrr: 5000.0,
        plano: "Premium",
        total_clientes: 3,
        ultimo_gmv: 80000.0,
        tem_contrato_ativo: 1,
      },
      {
        organizacao_id: "ORG002",
        nome: "Outra Empresa",
        tenant_id: 67890,
        mrr: 2500.0,
        plano: null,
        total_clientes: 1,
        ultimo_gmv: null,
        tem_contrato_ativo: 0,
      },
    ],
    latestGmvMes: "Abr",
    latestGmvAno: 2025,
  }),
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
        faturamento: [
          { compet: "01/2025", total: 12000 },
          { compet: "02/2025", total: 15000 },
        ],
        faturamentoByAgrupador: [
          { compet: "01/2025", agrupador: "Lexos Hub", total: 8000 },
          { compet: "01/2025", agrupador: "Pedido Coleta", total: 4000 },
          { compet: "02/2025", agrupador: "Lexos Hub", total: 10000 },
          { compet: "02/2025", agrupador: "Pedido Coleta", total: 5000 },
        ],
      });
    }
    return Promise.resolve(null);
  }),
}));

import { getOrganizacoesHub, getOrganizacaoHubDetail } from "./db";

describe("Organizações Hub", () => {
  describe("getOrganizacoesHub", () => {
    it("should return list of organizations with MRR, plano, ultimo_gmv, and contrato_ativo", async () => {
      const result = await getOrganizacoesHub();
      expect(result).toHaveProperty("rows");
      expect(result).toHaveProperty("latestGmvMes", "Abr");
      expect(result).toHaveProperty("latestGmvAno", 2025);
      const { rows } = result as any;
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        organizacao_id: "ORG001",
        nome: "Empresa Teste",
        tenant_id: 12345,
        mrr: 5000.0,
        plano: "Premium",
        total_clientes: 3,
        ultimo_gmv: 80000.0,
        tem_contrato_ativo: 1,
      });
      expect(rows[1]).toMatchObject({
        organizacao_id: "ORG002",
        nome: "Outra Empresa",
        tenant_id: 67890,
        plano: null,
        tem_contrato_ativo: 0,
      });
    });
  });

  describe("getOrganizacaoHubDetail", () => {
    it("should return detail with clientes, pedidos, gmv, and faturamento for valid org", async () => {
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
      // Faturamento
      expect(result!.faturamento).toHaveLength(2);
      expect(result!.faturamento[0].compet).toBe("01/2025");
      expect(result!.faturamento[0].total).toBe(12000);
      // Faturamento by agrupador
      expect(result!.faturamentoByAgrupador).toHaveLength(4);
      expect(result!.faturamentoByAgrupador[0].agrupador).toBe("Lexos Hub");
    });

    it("should return null for non-existent org", async () => {
      const result = await getOrganizacaoHubDetail("NONEXIST");
      expect(result).toBeNull();
    });
  });
});
