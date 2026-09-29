import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

type AuthenticatedUser = NonNullable<TrpcContext["user"]>;

function createAdminContext(): TrpcContext {
  const user: AuthenticatedUser = {
    id: 1,
    openId: "admin-user",
    email: "admin@example.com",
    name: "Admin User",
    loginMethod: "manus",
    role: "admin",
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };

  return {
    user,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: () => {} } as unknown as TrpcContext["res"],
  };
}

function createUserContext(): TrpcContext {
  const user: AuthenticatedUser = {
    id: 2,
    openId: "regular-user",
    email: "user@example.com",
    name: "Regular User",
    loginMethod: "manus",
    role: "user",
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };

  return {
    user,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: () => {} } as unknown as TrpcContext["res"],
  };
}

function createViewerContext(): TrpcContext {
  const user: AuthenticatedUser = {
    id: 3,
    openId: "viewer-user",
    email: "viewer@example.com",
    name: "Viewer User",
    loginMethod: "manus",
    role: "viewer",
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };

  return {
    user,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: () => {} } as unknown as TrpcContext["res"],
  };
}

function createUnauthContext(): TrpcContext {
  return {
    user: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: () => {} } as unknown as TrpcContext["res"],
  };
}

describe("auth.me", () => {
  it("returns user when authenticated", async () => {
    const ctx = createAdminContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.auth.me();
    expect(result).not.toBeNull();
    expect(result?.email).toBe("admin@example.com");
    expect(result?.role).toBe("admin");
  });

  it("returns null when unauthenticated", async () => {
    const ctx = createUnauthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.auth.me();
    expect(result).toBeNull();
  });
});

describe("admin procedures - access control", () => {
  it("admin can access admin.users.list", async () => {
    const ctx = createAdminContext();
    const caller = appRouter.createCaller(ctx);
    // This should not throw (it queries the DB which may not be available in test,
    // but the auth check should pass)
    try {
      await caller.admin.users.list();
    } catch (e: any) {
      // DB not available is acceptable, but FORBIDDEN is not
      expect(e.code).not.toBe("FORBIDDEN");
    }
  }, 15000);

  it("regular user cannot access admin.users.list", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.admin.users.list();
      // Should not reach here
      expect(true).toBe(false);
    } catch (e: any) {
      expect(e.code).toBe("FORBIDDEN");
    }
  });

  it("unauthenticated user cannot access admin.users.list", async () => {
    const ctx = createUnauthContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.admin.users.list();
      expect(true).toBe(false);
    } catch (e: any) {
      expect(e.code).toBe("UNAUTHORIZED");
    }
  });
});

describe("importacao procedures - access control", () => {
  it("admin can access importacao.clientes", async () => {
    const ctx = createAdminContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.importacao.clientes({ rows: [] });
    } catch (e: any) {
      // DB errors are OK, auth errors are not
      expect(e.code).not.toBe("FORBIDDEN");
      expect(e.code).not.toBe("UNAUTHORIZED");
    }
  });

  it("regular user cannot access importacao.clientes", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.importacao.clientes({ rows: [] });
      expect(true).toBe(false);
    } catch (e: any) {
      expect(e.code).toBe("FORBIDDEN");
    }
  });
});

describe("clientes procedures - access control", () => {
  it("authenticated user can access clientes.list", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.clientes.list({ page: 1, pageSize: 10 });
    } catch (e: any) {
      // DB errors are OK, auth errors are not
      expect(e.code).not.toBe("UNAUTHORIZED");
    }
  });

  it("unauthenticated user cannot access clientes.list", async () => {
    const ctx = createUnauthContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.clientes.list({ page: 1, pageSize: 10 });
      expect(true).toBe(false);
    } catch (e: any) {
      expect(e.code).toBe("UNAUTHORIZED");
    }
  });
});

describe("contatos export procedures - access control", () => {
  it("viewer cannot fetch external contacts map", async () => {
    const caller = appRouter.createCaller(createViewerContext());
    await expect(caller.contatos_crud.externalContactsMap()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("viewer cannot fetch bulk emails map", async () => {
    const caller = appRouter.createCaller(createViewerContext());
    await expect(caller.contatos_crud.emailsMap()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("agrupadores procedures - access control", () => {
  it("authenticated user can list agrupadores", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.agrupadores.list();
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
    }
  });

  it("regular user cannot create agrupadores", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.agrupadores.create({ nome: "Test" });
      expect(true).toBe(false);
    } catch (e: any) {
      expect(e.code).toBe("FORBIDDEN");
    }
  });

  it("admin can create agrupadores", async () => {
    const ctx = createAdminContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.agrupadores.create({ nome: "Test Agrupador" });
    } catch (e: any) {
      // DB errors are OK
      expect(e.code).not.toBe("FORBIDDEN");
      expect(e.code).not.toBe("UNAUTHORIZED");
    }
  });
});

describe("planos procedures - access control", () => {
  it("admin can access planos.list", async () => {
    const ctx = createAdminContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.planos.list();
    } catch (e: any) {
      // DB errors are OK, auth errors are not
      expect(e.code).not.toBe("FORBIDDEN");
      expect(e.code).not.toBe("UNAUTHORIZED");
    }
  });

  it("regular user cannot access planos.list", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.planos.list();
      expect(true).toBe(false);
    } catch (e: any) {
      expect(e.code).toBe("FORBIDDEN");
    }
  });

  it("regular user cannot update planos", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.planos.update({ codigoProduto: "TEST", descricaoProduto: "Test" });
      expect(true).toBe(false);
    } catch (e: any) {
      expect(e.code).toBe("FORBIDDEN");
    }
  });

  it("regular user cannot delete planos", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.planos.delete({ codigoProduto: "TEST" });
      expect(true).toBe(false);
    } catch (e: any) {
      expect(e.code).toBe("FORBIDDEN");
    }
  });
});

describe("organizacoes procedures - access control", () => {
  it("admin can access organizacoes.list", async () => {
    const ctx = createAdminContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.organizacoes.list();
    } catch (e: any) {
      expect(e.code).not.toBe("FORBIDDEN");
      expect(e.code).not.toBe("UNAUTHORIZED");
    }
  });

  it("regular user cannot access organizacoes.list", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.organizacoes.list();
      expect(true).toBe(false);
    } catch (e: any) {
      expect(e.code).toBe("FORBIDDEN");
    }
  });

  it("regular user cannot create organizacoes", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.organizacoes.create({ organizacaoId: "TEST", nome: "Test Org", codigoT: "T001" });
      expect(true).toBe(false);
    } catch (e: any) {
      expect(e.code).toBe("FORBIDDEN");
    }
  });
});

describe("clientes.list filter param", () => {
  it("accepts filter param lexos", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.clientes.list({ page: 1, pageSize: 10, filter: "lexos" });
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      // Input validation should pass
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });

  it("accepts filter param todos", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.clientes.list({ page: 1, pageSize: 10, filter: "todos" });
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });
});

describe("clientes.list produtoFilter param", () => {
  it("accepts produtoFilter param HUB", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.clientes.list({ page: 1, pageSize: 10, produtoFilter: "HUB" });
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });

  it("accepts produtoFilter param nao_identificado", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.clientes.list({ page: 1, pageSize: 10, produtoFilter: "nao_identificado" });
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });
});

describe("clientes.produtos endpoint", () => {
  it("returns an array of distinct products", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      const result = await caller.clientes.produtos();
      expect(Array.isArray(result)).toBe(true);
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });
});

describe("clientes.list tipoPlanoFilter and agrupadorFilter params", () => {
  it("accepts tipoPlanoFilter as array", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.clientes.list({ page: 1, pageSize: 10, tipoPlanoFilter: ["Lexos HUB Principal"] });
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });

  it("accepts agrupadorFilter as array", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      await caller.clientes.list({ page: 1, pageSize: 10, agrupadorFilter: ["Lexos HUB", "Gobots"] });
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });
});

describe("clientes.tiposContrato endpoint", () => {
  it("returns an array of distinct tipos contrato", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      const result = await caller.clientes.tiposContrato();
      expect(Array.isArray(result)).toBe(true);
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });
});

describe("clientes.agrupadores endpoint", () => {
  it("returns an array of distinct agrupadores", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      const result = await caller.clientes.agrupadores();
      expect(Array.isArray(result)).toBe(true);
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });
});

describe("clientes.inconsistencias with tipoPlanoFilter and agrupadorFilter", () => {
  it("accepts tipoPlanoFilter in inconsistencias", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      const result = await caller.clientes.inconsistencias({
        filter: "lexos",
        statusFilter: "ativos",
        tipoPlanoFilter: ["Lexos HUB Principal"],
      });
      expect(result).toHaveProperty("semReceita");
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });

  it("accepts agrupadorFilter in inconsistencias", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      const result = await caller.clientes.inconsistencias({
        filter: "lexos",
        statusFilter: "ativos",
        agrupadorFilter: ["Lexos HUB", "Gobots"],
      });
      expect(result).toHaveProperty("semReceita");
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });
});

describe("clientes.inconsistenciaClientes with tipoPlanoFilter and agrupadorFilter", () => {
  it("accepts tipoPlanoFilter in inconsistenciaClientes", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      const result = await caller.clientes.inconsistenciaClientes({
        type: "semReceita",
        tipoPlanoFilter: ["Lexos HUB Principal"],
      });
      expect(Array.isArray(result)).toBe(true);
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });

  it("accepts agrupadorFilter in inconsistenciaClientes", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);
    try {
      const result = await caller.clientes.inconsistenciaClientes({
        type: "hubSemTenant",
        agrupadorFilter: ["Lexos HUB"],
      });
      expect(Array.isArray(result)).toBe(true);
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });
});

describe("analytics endpoints", () => {
  const adminCaller = appRouter.createCaller(createAdminContext());
  const userCaller = appRouter.createCaller(createUserContext());
  const unauthCaller = appRouter.createCaller(createUnauthContext());

  it("authenticated user can access analytics.mrrByProduto", async () => {
    const result = await userCaller.analytics.mrrByProduto();
    expect(Array.isArray(result)).toBe(true);
  });

  it("authenticated user can access analytics.mrrByAgrupador", async () => {
    const result = await userCaller.analytics.mrrByAgrupador();
    expect(Array.isArray(result)).toBe(true);
  });

  it("unauthenticated user cannot access analytics.mrrByProduto", async () => {
    await expect(unauthCaller.analytics.mrrByProduto()).rejects.toThrow();
  });

  it("unauthenticated user cannot access analytics.mrrByAgrupador", async () => {
    await expect(unauthCaller.analytics.mrrByAgrupador()).rejects.toThrow();
  });
});

describe("planos.unregistered endpoint", () => {
  const adminCaller = appRouter.createCaller(createAdminContext());
  const userCaller = appRouter.createCaller(createUserContext());
  const unauthCaller = appRouter.createCaller(createUnauthContext());

  it("admin can access planos.unregistered", async () => {
    const result = await adminCaller.planos.unregistered();
    expect(Array.isArray(result)).toBe(true);
    // Each item should have codigoProduto and descricaoProduto
    if (result.length > 0) {
      expect(result[0]).toHaveProperty("codigoProduto");
      expect(result[0]).toHaveProperty("descricaoProduto");
    }
  });

  it("non-admin user cannot access planos.unregistered", async () => {
    await expect(userCaller.planos.unregistered()).rejects.toThrow();
  });

  it("unauthenticated user cannot access planos.unregistered", async () => {
    await expect(unauthCaller.planos.unregistered()).rejects.toThrow();
  });

  it("returns unique products (no duplicate codigo_produto)", async () => {
    const result = await adminCaller.planos.unregistered();
    const codes = result.map((r) => r.codigoProduto);
    const uniqueCodes = [...new Set(codes)];
    expect(codes.length).toBe(uniqueCodes.length);
  });
});

describe("analytics.receitaMensal endpoint", () => {
  const userCaller = appRouter.createCaller(createUserContext());
  const unauthCaller = appRouter.createCaller(createUnauthContext());

  it("authenticated user can access analytics.receitaMensal", async () => {
    const result = await userCaller.analytics.receitaMensal();
    expect(Array.isArray(result)).toBe(true);
    if (result.length > 0) {
      expect(result[0]).toHaveProperty("mes");
      expect(result[0]).toHaveProperty("ano");
      expect(result[0]).toHaveProperty("valor");
    }
  });

  it("unauthenticated user cannot access analytics.receitaMensal", async () => {
    await expect(unauthCaller.analytics.receitaMensal()).rejects.toThrow();
  });
});

describe("analytics.mrrMensal endpoint", () => {
  const userCaller = appRouter.createCaller(createUserContext());
  const unauthCaller = appRouter.createCaller(createUnauthContext());

  it("authenticated user can access analytics.mrrMensal", async () => {
    const result = await userCaller.analytics.mrrMensal();
    expect(Array.isArray(result)).toBe(true);
    if (result.length > 0) {
      expect(result[0]).toHaveProperty("mes");
      expect(result[0]).toHaveProperty("mrr");
      expect(result[0].mes).toMatch(/^\d{4}-\d{2}$/);
    }
  });

  it("unauthenticated user cannot access analytics.mrrMensal", async () => {
    await expect(unauthCaller.analytics.mrrMensal()).rejects.toThrow();
  });
});

describe("analytics.mrrMovements endpoint", () => {
  const userCaller = appRouter.createCaller(createUserContext());
  const unauthCaller = appRouter.createCaller(createUnauthContext());

  it("authenticated user can access analytics.mrrMovements", async () => {
    const result = await userCaller.analytics.mrrMovements();
    expect(Array.isArray(result)).toBe(true);
    if (result.length > 0) {
      expect(result[0]).toHaveProperty("mes");
      expect(result[0]).toHaveProperty("newMRR");
      expect(result[0]).toHaveProperty("churn");
      expect(result[0]).toHaveProperty("expansion");
      expect(result[0].mes).toMatch(/^\d{4}-\d{2}$/);
    }
  });

  it("unauthenticated user cannot access analytics.mrrMovements", async () => {
    await expect(unauthCaller.analytics.mrrMovements()).rejects.toThrow();
  });
});

describe("analytics.mrrMovementDetail endpoint", () => {
  const userCaller = appRouter.createCaller(createUserContext());
  const unauthCaller = appRouter.createCaller(createUnauthContext());

  it("authenticated user can access analytics.mrrMovementDetail for newMRR", async () => {
    const result = await userCaller.analytics.mrrMovementDetail({ tipo: 'newMRR', mes: '2026-01' });
    expect(Array.isArray(result)).toBe(true);
    if (result.length > 0) {
      expect(result[0]).toHaveProperty("codigoT");
      expect(result[0]).toHaveProperty("nome");
      expect(result[0]).toHaveProperty("mrrTotal");
      expect(result[0]).toHaveProperty("plano");
      expect(result[0]).toHaveProperty("statusContrato");
    }
  });

  it("authenticated user can access analytics.mrrMovementDetail for churn", async () => {
    const result = await userCaller.analytics.mrrMovementDetail({ tipo: 'churn', mes: '2026-01' });
    expect(Array.isArray(result)).toBe(true);
  });

  it("authenticated user can access analytics.mrrMovementDetail for expansion", async () => {
    const result = await userCaller.analytics.mrrMovementDetail({ tipo: 'expansion', mes: '2026-01' });
    expect(Array.isArray(result)).toBe(true);
  });

  it("unauthenticated user cannot access analytics.mrrMovementDetail", async () => {
    await expect(unauthCaller.analytics.mrrMovementDetail({ tipo: 'newMRR', mes: '2026-01' })).rejects.toThrow();
  });

  it("rejects invalid mes format", async () => {
    await expect(userCaller.analytics.mrrMovementDetail({ tipo: 'newMRR', mes: 'invalid' })).rejects.toThrow();
  });
});

describe("clientes.detail endpoint", () => {
  const userCaller = appRouter.createCaller(createUserContext());
  const unauthCaller = appRouter.createCaller(createUnauthContext());

  it("authenticated user can access clientes.detail", async () => {
    try {
      const result = await userCaller.clientes.detail({ codigoT: "NONEXISTENT" });
      // If no DB error, result should be null for nonexistent client
      expect(result).toBeNull();
    } catch (e: any) {
      // DB errors are OK, auth errors are not
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });

  it("unauthenticated user cannot access clientes.detail", async () => {
    await expect(unauthCaller.clientes.detail({ codigoT: "TEST" })).rejects.toThrow();
  });
});

describe("clientes.inconsistenciaClientes receitaSemContrato", () => {
  const userCaller = appRouter.createCaller(createUserContext());

  it("accepts receitaSemContrato type in inconsistenciaClientes", async () => {
    try {
      const result = await userCaller.clientes.inconsistenciaClientes({
        type: "receitaSemContrato",
      });
      expect(Array.isArray(result)).toBe(true);
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });

  it("accepts receitaSemContrato with produtoFilter", async () => {
    try {
      const result = await userCaller.clientes.inconsistenciaClientes({
        type: "receitaSemContrato",
        produtoFilter: "HUB",
      });
      expect(Array.isArray(result)).toBe(true);
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });
});

describe("clientes.list with inconsistencia receitaSemContrato", () => {
  const userCaller = appRouter.createCaller(createUserContext());

  it("accepts inconsistencia receitaSemContrato in list", async () => {
    try {
      await userCaller.clientes.list({
        page: 1,
        pageSize: 10,
        inconsistencia: "receitaSemContrato",
      });
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });
});

describe("analytics.fatMonths endpoint", () => {
  const userCaller = appRouter.createCaller(createUserContext());
  const unauthCaller = appRouter.createCaller(createUnauthContext());

  it("authenticated user can access analytics.fatMonths", async () => {
    const result = await userCaller.analytics.fatMonths();
    expect(Array.isArray(result)).toBe(true);
    if (result.length > 0) {
      expect(result[0]).toMatch(/^\d{4}-\d{2}$/);
    }
  });

  it("unauthenticated user cannot access analytics.fatMonths", async () => {
    await expect(unauthCaller.analytics.fatMonths()).rejects.toThrow();
  });
});

describe("analytics.mrrWaterfall endpoint", () => {
  const userCaller = appRouter.createCaller(createUserContext());
  const unauthCaller = appRouter.createCaller(createUnauthContext());

  it("authenticated user can access analytics.mrrWaterfall", async () => {
    const result = await userCaller.analytics.mrrWaterfall({ mesInicial: '2026-01', mesFinal: '2026-02' });
    expect(result).toHaveProperty("components");
    expect(result).toHaveProperty("mesInicial", "2026-01");
    expect(result).toHaveProperty("mesFinal", "2026-02");
    expect(Array.isArray(result.components)).toBe(true);
    if (result.components.length > 0) {
      expect(result.components[0]).toHaveProperty("name");
      expect(result.components[0]).toHaveProperty("value");
      expect(result.components[0]).toHaveProperty("clientCount");
      expect(result.components[0]).toHaveProperty("breakdown");
    }
  });

  it("unauthenticated user cannot access analytics.mrrWaterfall", async () => {
    await expect(unauthCaller.analytics.mrrWaterfall({ mesInicial: '2026-01', mesFinal: '2026-02' })).rejects.toThrow();
  });

  it("rejects invalid mes format", async () => {
    await expect(userCaller.analytics.mrrWaterfall({ mesInicial: 'invalid', mesFinal: '2026-02' })).rejects.toThrow();
  });
});

describe("analytics.mrrWaterfallDrillDown endpoint", () => {
  const userCaller = appRouter.createCaller(createUserContext());
  const unauthCaller = appRouter.createCaller(createUnauthContext());

  it("authenticated user can access mrrWaterfallDrillDown for churn", async () => {
    const result = await userCaller.analytics.mrrWaterfallDrillDown({
      mesInicial: '2026-01',
      mesFinal: '2026-02',
      componente: 'churn',
    });
    expect(Array.isArray(result)).toBe(true);
    if (result.length > 0) {
      expect(result[0]).toHaveProperty("codigoT");
      expect(result[0]).toHaveProperty("nome");
      expect(result[0]).toHaveProperty("valorInicial");
      expect(result[0]).toHaveProperty("valorFinal");
      expect(result[0]).toHaveProperty("diferenca");
      expect(result[0]).toHaveProperty("tipoContrato");
      expect(result[0]).toHaveProperty("componente");
    }
  });

  it("authenticated user can access mrrWaterfallDrillDown for novasVendas", async () => {
    const result = await userCaller.analytics.mrrWaterfallDrillDown({
      mesInicial: '2026-01',
      mesFinal: '2026-02',
      componente: 'novasVendas',
    });
    expect(Array.isArray(result)).toBe(true);
  });

  it("authenticated user can access mrrWaterfallDrillDown for mrrInicial", async () => {
    const result = await userCaller.analytics.mrrWaterfallDrillDown({
      mesInicial: '2026-01',
      mesFinal: '2026-02',
      componente: 'mrrInicial',
    });
    expect(Array.isArray(result)).toBe(true);
  });

  it("authenticated user can access mrrWaterfallDrillDown for mrrFinal", async () => {
    const result = await userCaller.analytics.mrrWaterfallDrillDown({
      mesInicial: '2026-01',
      mesFinal: '2026-02',
      componente: 'mrrFinal',
    });
    expect(Array.isArray(result)).toBe(true);
  });

  it("authenticated user can access mrrWaterfallDrillDown for expansao", async () => {
    const result = await userCaller.analytics.mrrWaterfallDrillDown({
      mesInicial: '2026-01',
      mesFinal: '2026-02',
      componente: 'expansao',
    });
    expect(Array.isArray(result)).toBe(true);
  });

  it("authenticated user can access mrrWaterfallDrillDown for retracao", async () => {
    const result = await userCaller.analytics.mrrWaterfallDrillDown({
      mesInicial: '2026-01',
      mesFinal: '2026-02',
      componente: 'retracao',
    });
    expect(Array.isArray(result)).toBe(true);
  });

  it("unauthenticated user cannot access mrrWaterfallDrillDown", async () => {
    await expect(unauthCaller.analytics.mrrWaterfallDrillDown({
      mesInicial: '2026-01',
      mesFinal: '2026-02',
      componente: 'churn',
    })).rejects.toThrow();
  });

  it("rejects invalid componente", async () => {
    await expect(userCaller.analytics.mrrWaterfallDrillDown({
      mesInicial: '2026-01',
      mesFinal: '2026-02',
      componente: 'invalidType' as any,
    })).rejects.toThrow();
  });

  it("rejects invalid mes format", async () => {
    await expect(userCaller.analytics.mrrWaterfallDrillDown({
      mesInicial: 'bad',
      mesFinal: '2026-02',
      componente: 'churn',
    })).rejects.toThrow();
  });
});

describe("receitaContabil endpoint", () => {
  const userCaller = appRouter.createCaller(createUserContext());
  const unauthCaller = appRouter.createCaller(createUnauthContext());

  it("authenticated user can access receitaContabil without filter", async () => {
    const result = await userCaller.receitaContabil();
    expect(result).toHaveProperty("meses");
    expect(result).toHaveProperty("clientes");
    expect(Array.isArray(result.meses)).toBe(true);
    expect(Array.isArray(result.clientes)).toBe(true);
    if (result.meses.length > 0) {
      expect(result.meses[0]).toHaveProperty("mes");
      expect(result.meses[0]).toHaveProperty("ano");
      expect(result.meses[0]).toHaveProperty("label");
    }
    if (result.clientes.length > 0) {
      expect(result.clientes[0]).toHaveProperty("codigoT");
      expect(result.clientes[0]).toHaveProperty("nome");
      expect(result.clientes[0]).toHaveProperty("valores");
    }
  });

  it("authenticated user can access receitaContabil with filter", async () => {
    const result = await userCaller.receitaContabil({ filter: "TDCL00" });
    expect(result).toHaveProperty("meses");
    expect(result).toHaveProperty("clientes");
    expect(Array.isArray(result.clientes)).toBe(true);
  });

  it("unauthenticated user cannot access receitaContabil", async () => {
    await expect(unauthCaller.receitaContabil()).rejects.toThrow();
  });

  it("accepts mesComparacao with inconsistencia receitaSemFaturamento", async () => {
    const result = await userCaller.receitaContabil({ mesComparacao: "ABR/2026", inconsistencia: "receitaSemFaturamento" });
    expect(result).toHaveProperty("meses");
    expect(result).toHaveProperty("clientes");
    expect(Array.isArray(result.clientes)).toBe(true);
  });

  it("accepts mesComparacao with inconsistencia divergencia", async () => {
    const result = await userCaller.receitaContabil({ mesComparacao: "ABR/2026", inconsistencia: "divergencia" });
    expect(result).toHaveProperty("meses");
    expect(result).toHaveProperty("clientes");
    expect(Array.isArray(result.clientes)).toBe(true);
  });
});

describe("clientes.list with inconsistencia receitaSemFaturamento", () => {
  const userCaller = appRouter.createCaller(createUserContext());

  it("accepts inconsistencia receitaSemFaturamento in list", async () => {
    try {
      await userCaller.clientes.list({
        page: 1,
        pageSize: 10,
        inconsistencia: "receitaSemFaturamento",
      });
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });
});

describe("clientes.list with inconsistencia faturamentoSemReceita (dynamic)", () => {
  const userCaller = appRouter.createCaller(createUserContext());

  it("accepts inconsistencia faturamentoSemReceita in list", async () => {
    try {
      await userCaller.clientes.list({
        page: 1,
        pageSize: 10,
        inconsistencia: "faturamentoSemReceita",
      });
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });
});

describe("clientes.inconsistenciaClientes with receitaSemFaturamento", () => {
  const userCaller = appRouter.createCaller(createUserContext());

  it("accepts receitaSemFaturamento type", async () => {
    try {
      const result = await userCaller.clientes.inconsistenciaClientes({
        type: "receitaSemFaturamento",
      });
      expect(Array.isArray(result)).toBe(true);
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });
});

describe("clientes.inconsistencias includes receitaSemFaturamento count", () => {
  const userCaller = appRouter.createCaller(createUserContext());

  it("returns receitaSemFaturamento in counts", async () => {
    const result = await userCaller.clientes.inconsistencias({});
    expect(result).toHaveProperty("receitaSemFaturamento");
    expect(typeof result.receitaSemFaturamento).toBe("number");
  });
});

describe("clientes.list with inconsistencia divergenciaFatReceita", () => {
  const userCaller = appRouter.createCaller(createUserContext());

  it("accepts inconsistencia divergenciaFatReceita in list", async () => {
    try {
      await userCaller.clientes.list({
        page: 1,
        pageSize: 10,
        inconsistencia: "divergenciaFatReceita",
        tipoFaturamento: "bruto",
        fatCompet: "01/2026",
      });
    } catch (e: any) {
      expect(e.code).not.toBe("UNAUTHORIZED");
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });
});

describe("clientes.inconsistencias includes divergenciaFatReceita count", () => {
  const userCaller = appRouter.createCaller(createUserContext());

  it("returns divergenciaFatReceita in counts when fatCompet provided", async () => {
    const result = await userCaller.clientes.inconsistencias({
      fatCompet: "01/2026",
      tipoFaturamento: "bruto",
    });
    expect(result).toHaveProperty("divergenciaFatReceita");
    expect(typeof result.divergenciaFatReceita).toBe("number");
  });

  it("returns divergenciaFatReceita as 0 when no fatCompet provided", async () => {
    const result = await userCaller.clientes.inconsistencias({});
    expect(result).toHaveProperty("divergenciaFatReceita");
    expect(result.divergenciaFatReceita).toBe(0);
  });
});

describe("analytics.faturamentoPorProdutoMensal", () => {
  const userCaller = appRouter.createCaller(createUserContext());
  const unauthCaller = appRouter.createCaller(createUnauthContext());

  it("authenticated user can access faturamentoPorProdutoMensal with default tipo", async () => {
    const result = await userCaller.analytics.faturamentoPorProdutoMensal();
    expect(Array.isArray(result)).toBe(true);
    if (result.length > 0) {
      expect(result[0]).toHaveProperty("compet");
      expect(result[0]).toHaveProperty("serie");
      expect(result[0]).toHaveProperty("valor");
    }
  });

  it("authenticated user can access faturamentoPorProdutoMensal with tipo liquido", async () => {
    const result = await userCaller.analytics.faturamentoPorProdutoMensal({ tipo: "liquido" });
    expect(Array.isArray(result)).toBe(true);
  });

  it("unauthenticated user cannot access faturamentoPorProdutoMensal", async () => {
    await expect(unauthCaller.analytics.faturamentoPorProdutoMensal()).rejects.toThrow();
  });
});

describe("planos.update with tipoReceita", () => {
  const adminCaller = appRouter.createCaller(createAdminContext());

  it("accepts tipoReceita in update input", async () => {
    try {
      await adminCaller.planos.update({
        codigoProduto: "TEST-001",
        tipoReceita: "Transacional",
      });
    } catch (e: any) {
      // May fail due to non-existent record, but should not fail on input validation
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });
});

describe("planos.create with tipoReceita", () => {
  const adminCaller = appRouter.createCaller(createAdminContext());

  it("accepts tipoReceita in create input", async () => {
    try {
      await adminCaller.planos.create({
        codigoProduto: "TEST-TIPO-RECEITA-" + Date.now(),
        tipoReceita: "Recorrente",
        produto: "HUB",
      });
    } catch (e: any) {
      // May fail due to DB constraints, but should not fail on input validation
      expect(e.code).not.toBe("BAD_REQUEST");
    }
  });
});

describe("admin.excecoesCompetencia procedures", () => {
  const caller = appRouter.createCaller(createAdminContext());

  it("list returns array of excecoes", async () => {
    const result = await caller.admin.excecoesCompetencia.list();
    expect(Array.isArray(result)).toBe(true);
    // Should have pre-seeded data (2017 + 2018 = 24 months)
    expect(result.length).toBeGreaterThanOrEqual(24);
    // Each item should have id, mes, ano
    if (result.length > 0) {
      expect(result[0]).toHaveProperty("id");
      expect(result[0]).toHaveProperty("mes");
      expect(result[0]).toHaveProperty("ano");
    }
  });

  it("create adds a new excecao", async () => {
    const before = await caller.admin.excecoesCompetencia.list();
    await caller.admin.excecoesCompetencia.create({ mes: "06", ano: 2099, descricao: "Teste" });
    const after = await caller.admin.excecoesCompetencia.list();
    expect(after.length).toBe(before.length + 1);
    const created = after.find((e: any) => e.ano === 2099 && e.mes === "06");
    expect(created).toBeDefined();
    expect(created!.descricao).toBe("Teste");
    // Cleanup
    await caller.admin.excecoesCompetencia.delete({ id: created!.id });
  });

  it("delete removes an excecao", async () => {
    await caller.admin.excecoesCompetencia.create({ mes: "07", ano: 2099 });
    const list = await caller.admin.excecoesCompetencia.list();
    const item = list.find((e: any) => e.ano === 2099 && e.mes === "07");
    expect(item).toBeDefined();
    await caller.admin.excecoesCompetencia.delete({ id: item!.id });
    const afterDelete = await caller.admin.excecoesCompetencia.list();
    expect(afterDelete.find((e: any) => e.id === item!.id)).toBeUndefined();
  });

  it("non-admin cannot access excecoesCompetencia", async () => {
    const userCaller = appRouter.createCaller(createUserContext());
    await expect(userCaller.admin.excecoesCompetencia.list()).rejects.toThrow();
  });
});

describe("analytics.hubOrgsAtivasPorMesReceitaFat endpoint", () => {
  const userCaller = appRouter.createCaller(createUserContext());
  const unauthCaller = appRouter.createCaller(createUnauthContext());

  it("authenticated user can access hubOrgsAtivasPorMesReceitaFat", async () => {
    const result = await userCaller.analytics.hubOrgsAtivasPorMesReceitaFat();
    expect(Array.isArray(result)).toBe(true);
    if (result.length > 0) {
      expect(result[0]).toHaveProperty("mes");
      expect(result[0]).toHaveProperty("ano");
      expect(result[0]).toHaveProperty("ativos");
    }
  }, 60_000);

  it("accepts includeGmv=false and never exceeds totals with GMV", async () => {
    const withoutGmv = await userCaller.analytics.hubOrgsAtivasPorMesReceitaFat({ includeGmv: false });
    const withGmv = await userCaller.analytics.hubOrgsAtivasPorMesReceitaFat({ includeGmv: true });

    expect(withoutGmv.length).toBe(withGmv.length);
    withoutGmv.forEach((period, index) => {
      expect(withGmv[index]?.ativos ?? 0).toBeGreaterThanOrEqual(period.ativos);
    });
  }, 120_000);

  it("unauthenticated user cannot access hubOrgsAtivasPorMesReceitaFat", async () => {
    await expect(unauthCaller.analytics.hubOrgsAtivasPorMesReceitaFat()).rejects.toThrow();
  });
});

describe("analytics.erpsAtivosPorMes endpoint", () => {
  const userCaller = appRouter.createCaller(createUserContext());
  const unauthCaller = appRouter.createCaller(createUnauthContext());

  it("authenticated user can access erpsAtivosPorMes", async () => {
    const result = await userCaller.analytics.erpsAtivosPorMes();
    expect(Array.isArray(result)).toBe(true);
    if (result.length > 0) {
      expect(result[0]).toHaveProperty("mes");
      expect(result[0]).toHaveProperty("ano");
      expect(result[0]).toHaveProperty("ativos");
    }
  });

  it("unauthenticated user cannot access erpsAtivosPorMes", async () => {
    await expect(unauthCaller.analytics.erpsAtivosPorMes()).rejects.toThrow();
  });
});

describe("analytics.monthlyMrrChurn endpoint", () => {
  const userCaller = appRouter.createCaller(createUserContext());
  const unauthCaller = appRouter.createCaller(createUnauthContext());

  it("returns monthly HUB MRR and churn filtered by channel", async () => {
    const result = await userCaller.analytics.monthlyMrrChurn({ segment: "HUB", channel: "AR", tipoFaturamento: "bruto" });
    expect(Array.isArray(result)).toBe(true);
    if (result.length > 0) {
      expect(result[0]).toHaveProperty("mrr");
      expect(result[0]).toHaveProperty("churnValue");
      expect(result[0]).toHaveProperty("churnPercent");
      expect(result[0]).toHaveProperty("churnCount");
    }
  }, 120_000);

  it("returns monthly ERP MRR and churn", async () => {
    const result = await userCaller.analytics.monthlyMrrChurn({ segment: "ERP", channel: "INBOUND", tipoFaturamento: "liquido" });
    expect(Array.isArray(result)).toBe(true);
  }, 120_000);

  it("blocks unauthenticated access", async () => {
    await expect(unauthCaller.analytics.monthlyMrrChurn({ segment: "HUB", channel: "ALL", tipoFaturamento: "bruto" })).rejects.toThrow();
  });
});

describe("analytics HUB churn breakdown endpoints", () => {
  const userCaller = appRouter.createCaller(createUserContext());
  const unauthCaller = appRouter.createCaller(createUnauthContext());

  it("returns monthly churn by HUB plan with revenue and logo denominators", async () => {
    const result = await userCaller.analytics.hubPlanChurn({ tipoFaturamento: "bruto", channel: "AR" });
    expect(Array.isArray(result.plans)).toBe(true);
    expect(Array.isArray(result.months)).toBe(true);
    expect(Array.isArray(result.points)).toBe(true);
    if (result.points.length > 0) {
      expect(result.points[0]).toHaveProperty("openingRevenue");
      expect(result.points[0]).toHaveProperty("churnRevenue");
      expect(result.points[0]).toHaveProperty("revenuePercent");
      expect(result.points[0]).toHaveProperty("openingLogos");
      expect(result.points[0]).toHaveProperty("churnLogos");
      expect(result.points[0]).toHaveProperty("logoPercent");
    }
  }, 120_000);

  it("returns revenue churn percentage by GMV range", async () => {
    const result = await userCaller.analytics.hubGmvRangeRevenueChurn();
    expect(Array.isArray(result.ranges)).toBe(true);
    expect(Array.isArray(result.months)).toBe(true);
    expect(Array.isArray(result.monthly)).toBe(true);
    expect(result.tipoFaturamento).toBe("bruto");
    expect(result.totals).toHaveProperty("churnRevenuePercent");
    if (result.ranges.length > 0) {
      expect(result.ranges[0]).toHaveProperty("openingRevenue");
      expect(result.ranges[0]).toHaveProperty("churnRevenue");
      expect(result.ranges[0]).toHaveProperty("churnRevenuePercent");
      expect(result.ranges[0]).toHaveProperty("gmvSharePercent");
      expect(result.ranges[0]).toHaveProperty("revenueSharePercent");
    }

    const net = await userCaller.analytics.hubGmvRangeRevenueChurn({ tipoFaturamento: "liquido" });
    expect(net.tipoFaturamento).toBe("liquido");
  }, 120_000);

  it("blocks unauthenticated access", async () => {
    await expect(unauthCaller.analytics.hubPlanChurn({ tipoFaturamento: "bruto", channel: "INBOUND" })).rejects.toThrow();
    await expect(unauthCaller.analytics.hubGmvRangeRevenueChurn()).rejects.toThrow();
  });
});

describe("totvs.cancelledClientsReport endpoint", () => {
  const userCaller = appRouter.createCaller(createUserContext());
  const unauthCaller = appRouter.createCaller(createUnauthContext());

  it("returns cancelled clients from February 2026 with report fields", async () => {
    const result = await userCaller.totvs.cancelledClientsReport();
    expect(Array.isArray(result.months)).toBe(true);
    expect(Array.isArray(result.rows)).toBe(true);
    if (result.rows.length > 0) {
      expect(result.rows[0]).toHaveProperty("segment");
      expect(result.rows[0]).toHaveProperty("organizationName");
      expect(result.rows[0]).toHaveProperty("codes");
      expect(result.rows[0]).toHaveProperty("churnValue");
      expect(result.rows[0]).toHaveProperty("noticePeriod");
      expect(result.rows[0]).toHaveProperty("contacts");
    }
  }, 120_000);

  it("blocks unauthenticated access", async () => {
    await expect(unauthCaller.totvs.cancelledClientsReport()).rejects.toThrow();
  });
});
