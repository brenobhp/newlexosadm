import { describe, it, expect } from "vitest";
import { contratosRouter } from "./contratos";

describe("Contratos module exports", () => {
  it("should export contratosRouter with all expected procedures", () => {
    expect(contratosRouter).toBeDefined();

    // Listing procedures
    expect(contratosRouter.listContratos).toBeDefined();
    expect(contratosRouter.exportAllContratos).toBeDefined();
    expect(contratosRouter.distinctProdutos).toBeDefined();
    expect(contratosRouter.distinctTipoContrato).toBeDefined();
    expect(contratosRouter.distinctStatus).toBeDefined();

    // Client selection procedures
    expect(contratosRouter.getAllClientCodes).toBeDefined();
    expect(contratosRouter.getRecentContractClients).toBeDefined();
    expect(contratosRouter.getClientsByProduct).toBeDefined();
    expect(contratosRouter.getClientsOlderThan).toBeDefined();
    expect(contratosRouter.getAvailableProducts).toBeDefined();

    // Job lifecycle procedures
    expect(contratosRouter.createContratosJob).toBeDefined();
    expect(contratosRouter.appendContratosResults).toBeDefined();
    expect(contratosRouter.completeContratosJob).toBeDefined();
    expect(contratosRouter.stopContratosJob).toBeDefined();
    expect(contratosRouter.contratosJobProgress).toBeDefined();
    expect(contratosRouter.listContratosJobs).toBeDefined();
    expect(contratosRouter.getActiveContratosJob).toBeDefined();
    expect(contratosRouter.deleteContratosJob).toBeDefined();
  });
});

describe("Contratos router procedures are callable", () => {
  it("should have listContratos as a query procedure", () => {
    // Verify it's a tRPC procedure (has _def)
    expect((contratosRouter.listContratos as any)._def).toBeDefined();
    expect((contratosRouter.listContratos as any)._def.type).toBe("query");
  });

  it("should have exportAllContratos as a query procedure", () => {
    expect((contratosRouter.exportAllContratos as any)._def).toBeDefined();
    expect((contratosRouter.exportAllContratos as any)._def.type).toBe("query");
  });

  it("should have distinctProdutos as a query procedure", () => {
    expect((contratosRouter.distinctProdutos as any)._def).toBeDefined();
    expect((contratosRouter.distinctProdutos as any)._def.type).toBe("query");
  });

  it("should have distinctTipoContrato as a query procedure", () => {
    expect((contratosRouter.distinctTipoContrato as any)._def).toBeDefined();
    expect((contratosRouter.distinctTipoContrato as any)._def.type).toBe("query");
  });

  it("should have distinctStatus as a query procedure", () => {
    expect((contratosRouter.distinctStatus as any)._def).toBeDefined();
    expect((contratosRouter.distinctStatus as any)._def.type).toBe("query");
  });

  it("should have getAllClientCodes as a query procedure", () => {
    expect((contratosRouter.getAllClientCodes as any)._def).toBeDefined();
    expect((contratosRouter.getAllClientCodes as any)._def.type).toBe("query");
  });

  it("should have contratosJobProgress as a query procedure", () => {
    expect((contratosRouter.contratosJobProgress as any)._def).toBeDefined();
    expect((contratosRouter.contratosJobProgress as any)._def.type).toBe("query");
  });

  it("should have stopContratosJob as a mutation procedure", () => {
    expect((contratosRouter.stopContratosJob as any)._def).toBeDefined();
    expect((contratosRouter.stopContratosJob as any)._def.type).toBe("mutation");
  });

  it("should have deleteContratosJob as a mutation procedure", () => {
    expect((contratosRouter.deleteContratosJob as any)._def).toBeDefined();
    expect((contratosRouter.deleteContratosJob as any)._def.type).toBe("mutation");
  });

  it("should have createContratosJob as a mutation procedure", () => {
    expect((contratosRouter.createContratosJob as any)._def).toBeDefined();
    expect((contratosRouter.createContratosJob as any)._def.type).toBe("mutation");
  });

  it("should have appendContratosResults as a mutation procedure", () => {
    expect((contratosRouter.appendContratosResults as any)._def).toBeDefined();
    expect((contratosRouter.appendContratosResults as any)._def.type).toBe("mutation");
  });
});
