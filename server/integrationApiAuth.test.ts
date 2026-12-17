import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import { createIntegrationAuthMiddleware, getIntegrationRoutePolicy } from "./integrationApiAuth";
import type { IntegrationPrincipal } from "./integrationKeys";

const token = `alx_live_${"a".repeat(43)}`;
const principal: IntegrationPrincipal = {
  keyId: 7,
  name: "Importador",
  scopes: ["clientes:write", "contratos:write", "faturamento:write", "contatos:write"],
  userId: 11,
  email: "admin@example.test",
};

type RequestOptions = {
  method?: string;
  path?: string;
  authorization?: string;
  body?: unknown;
  query?: Record<string, unknown>;
};

function response() {
  const res: any = {
    headers: {} as Record<string, string>,
    statusCode: undefined as number | undefined,
    body: undefined as unknown,
    setHeader: vi.fn((name: string, value: string) => { res.headers[name] = value; }),
    status: vi.fn((status: number) => { res.statusCode = status; return res; }),
    json: vi.fn((body: unknown) => { res.body = body; return res; }),
  };
  return res;
}

function request(options: RequestOptions = {}) {
  const {
    method = "POST",
    path = "/api/clientes-extension/create-job",
    body = { jobId: "job_01" },
    query = {},
  } = options;
  const authorization = Object.hasOwn(options, "authorization")
    ? options.authorization
    : `Bearer ${token}`;
  return {
    method,
    originalUrl: path,
    headers: authorization === undefined ? {} : { authorization },
    body,
    query,
  } as any;
}

function dependencies(overrides: Partial<Record<"findIntegrationPrincipal" | "integrationOwnsJob" | "touchIntegrationKey" | "integrationJobIdExists", any>> = {}) {
  return {
    findIntegrationPrincipal: vi.fn().mockResolvedValue(principal),
    integrationOwnsJob: vi.fn().mockResolvedValue(true),
    touchIntegrationKey: vi.fn().mockResolvedValue(undefined),
    integrationJobIdExists: vi.fn().mockResolvedValue(false),
    ...overrides,
  };
}

async function run(options: RequestOptions = {}, overrides: Parameters<typeof dependencies>[0] = {}) {
  const req = request(options);
  const res = response();
  const next = vi.fn();
  const deps = dependencies(overrides);
  await createIntegrationAuthMiddleware(deps as any)(req, res, next);
  return { req, res, next, deps };
}

describe("integration route policy", () => {
  it.each(["excessOrders.months", "excessOrders.report", "orderConsumptionSettings.current", "orderConsumptionSettings.save"])("nega integrações no endpoint de apuração %s", async (operation) => {
    for (const method of ["GET", "POST"]) {
      const path = `/api/trpc/${operation}`;
      expect(getIntegrationRoutePolicy(method, path)).toBeUndefined();
      const { res, next, deps } = await run({ method, path });
      expect(res.statusCode).toBe(403);
      expect(next).not.toHaveBeenCalled();
      expect(deps.touchIntegrationKey).not.toHaveBeenCalled();
    }
  });

  it.each(["current", "currentForExport", "history", "append", "previewImport", "commitImport"])("nega credenciais de integração no novo endpoint de pacotes %s", async (operation) => {
    const path = `/api/trpc/orderPackages.${operation}`;
    expect(getIntegrationRoutePolicy("POST", path)).toBeUndefined();
    const { res, next, deps } = await run({ path });
    expect(res.statusCode).toBe(403);
    expect(next).not.toHaveBeenCalled();
    expect(deps.touchIntegrationKey).not.toHaveBeenCalled();
  });

  it("nega export de pacotes por GET com credencial de integração", async () => {
    const path = "/api/trpc/orderPackages.currentForExport";
    expect(getIntegrationRoutePolicy("GET", path)).toBeUndefined();
    const { res, next, deps } = await run({ method: "GET", path });
    expect(res.statusCode).toBe(403);
    expect(next).not.toHaveBeenCalled();
    expect(deps.touchIntegrationKey).not.toHaveBeenCalled();
  });

  it("expõe somente os endpoints permanentes previstos e normaliza slash final", () => {
    expect(getIntegrationRoutePolicy("POST", "/api/clientes-extension/create-job"))
      .toMatchObject({ scope: "clientes:write", jobType: "clientes", operation: "create" });
    expect(getIntegrationRoutePolicy("POST", "/api/contratos-extension/receive-results"))
      .toMatchObject({ scope: "contratos:write", jobType: "contratos", operation: "job" });
    expect(getIntegrationRoutePolicy("POST", "/api/totvs-extension/receive-results/"))
      .toMatchObject({ scope: "faturamento:write", jobType: "faturamento", operation: "job" });
    expect(getIntegrationRoutePolicy("POST", "/api/contatos-extension/receive-batch"))
      .toMatchObject({ scope: "contatos:write", jobType: "contatos", operation: "job" });
    expect(getIntegrationRoutePolicy("GET", "/api/totvs-extension/session-status"))
      .toEqual({ operation: "status" });
  });
});

describe("createIntegrationAuthMiddleware", () => {
  it("mantém fluxo legado quando não há Bearer ou quando Bearer contém JWT legado", async () => {
    for (const authorization of [undefined, "Basic abc", "Bearer legacy.jwt.token"]) {
      const { req, res, next, deps } = await run({ authorization });
      expect(next).toHaveBeenCalledOnce();
      expect(req.integrationPrincipal).toBeUndefined();
      expect(res.status).not.toHaveBeenCalled();
      expect(deps.findIntegrationPrincipal).not.toHaveBeenCalled();
    }
  });

  it.each([
    ["clientes", "clientes:write", "/api/clientes-extension/create-job"],
    ["contratos", "contratos:write", "/api/contratos-extension/create-job"],
    ["faturamento", "faturamento:write", "/api/totvs-extension/create-job"],
    ["contatos", "contatos:write", "/api/contatos-extension/create-job"],
  ] as const)("aceita rota permanente %s com scope correspondente", async (_name, scope, path) => {
    const scopedPrincipal = { ...principal, scopes: [scope] };
    const { req, res, next, deps } = await run({ path }, { findIntegrationPrincipal: vi.fn().mockResolvedValue(scopedPrincipal) });

    expect(next).toHaveBeenCalledOnce();
    expect(req.integrationPrincipal).toEqual(scopedPrincipal);
    expect(res.headers["Cache-Control"]).toBe("no-store");
    expect(deps.integrationJobIdExists).toHaveBeenCalledOnce();
    expect(deps.touchIntegrationKey).toHaveBeenCalledWith(scopedPrincipal.keyId);
  });

  it("aceita status sem escopo e sem jobId", async () => {
    const { next, deps, res } = await run({
      method: "GET",
      path: "/api/totvs-extension/session-status?ignored=true",
      body: undefined,
    }, { findIntegrationPrincipal: vi.fn().mockResolvedValue({ ...principal, scopes: [] }) });

    expect(next).toHaveBeenCalledOnce();
    expect(deps.integrationOwnsJob).not.toHaveBeenCalled();
    expect(deps.integrationJobIdExists).not.toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it.each([
    ["GET", "/api/totvs-extension/job-state"],
    ["POST", "/api/totvs-extension/resume-job"],
    ["POST", "/api/totvs-extension/heartbeat"],
  ])("retomada %s %s exige faturamento e o job da própria chave", async (method, path) => {
    const options = { method, path, body: { jobId: "own_job" }, query: { jobId: "own_job" } };
    const accepted = await run(options);
    expect(accepted.next).toHaveBeenCalledOnce();
    expect(accepted.deps.integrationOwnsJob).toHaveBeenCalledWith(principal.keyId, "faturamento", "own_job");
    const foreign = await run(options, { integrationOwnsJob: vi.fn().mockResolvedValue(false) });
    expect(foreign.res.statusCode).toBe(403);
    const wrongScope = await run(options, { findIntegrationPrincipal: vi.fn().mockResolvedValue({ ...principal, scopes: ["clientes:write"] }) });
    expect(wrongScope.res.statusCode).toBe(403);
  });

  it.each([
    ["tRPC", "/api/trpc/integrationKeys.list"],
    ["sync", "/api/sync/clientes"],
    ["gerador JWT", "/api/totvs-extension/token"],
    ["endpoint futuro", "/api/clientes-extension/delete-everything"],
    ["inconsistência global", "/api/totvs-extension/report-inconsistency"],
    ["resolução global", "/api/totvs-extension/resolve-inconsistency"],
  ])("nega token permanente em %s fora da allowlist", async (_name, path) => {
    const { res, next, deps } = await run({ path, body: {} });

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: "Credencial sem permissão para esta operação" });
    expect(next).not.toHaveBeenCalled();
    expect(deps.touchIntegrationKey).not.toHaveBeenCalled();
  });

  it("retorna 403 quando credencial não tem scope", async () => {
    const { res, next, deps } = await run({}, {
      findIntegrationPrincipal: vi.fn().mockResolvedValue({ ...principal, scopes: ["contratos:write"] }),
    });

    expect(res.statusCode).toBe(403);
    expect(next).not.toHaveBeenCalled();
    expect(deps.integrationJobIdExists).not.toHaveBeenCalled();
  });

  it("retorna 401 para credencial revogada/inválida, sem vazar token nem registrar logs", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      const { res, next, deps } = await run({}, { findIntegrationPrincipal: vi.fn().mockResolvedValue(null) });

      expect(res.statusCode).toBe(401);
      expect(res.body).toEqual({ error: "Credencial de integração inválida ou revogada" });
      expect(JSON.stringify(res.body)).not.toContain(token);
      expect(next).not.toHaveBeenCalled();
      expect(deps.touchIntegrationKey).not.toHaveBeenCalled();
      expect(consoleError).not.toHaveBeenCalled();
      expect(consoleLog).not.toHaveBeenCalled();
    } finally {
      consoleError.mockRestore();
      consoleLog.mockRestore();
    }
  });

  it("não aceita apiKey na query como credencial", async () => {
    const { req, res, next, deps } = await run({ authorization: undefined, query: { apiKey: token } });

    expect(next).toHaveBeenCalledOnce();
    expect(req.integrationPrincipal).toBeUndefined();
    expect(res.status).not.toHaveBeenCalled();
    expect(deps.findIntegrationPrincipal).not.toHaveBeenCalled();
  });

  it("retorna 400 para jobId ausente, inválido ou maior que o limite nativo de 50", async () => {
    for (const jobId of [undefined, "", "bad id", "x".repeat(51), "x".repeat(101)]) {
      const { res, next, deps } = await run({ body: { jobId } });
      expect(res.statusCode).toBe(400);
      expect(res.body).toEqual({ error: "jobId válido é obrigatório para a integração" });
      expect(next).not.toHaveBeenCalled();
      expect(deps.integrationJobIdExists).not.toHaveBeenCalled();
    }
  });

  it("aceita jobId de faturamento no limite de 50 e rejeita 51 antes de acessar jobs", async () => {
    const path = "/api/totvs-extension/create-job";
    const accepted = await run({ path, body: { jobId: "x".repeat(50) } });
    expect(accepted.next).toHaveBeenCalledOnce();
    const denied = await run({ path, body: { jobId: "x".repeat(51) } });
    expect(denied.res.statusCode).toBe(400);
    expect(denied.deps.integrationJobIdExists).not.toHaveBeenCalled();
  });

  it("nega alterações globais mesmo com escopo faturamento e job próprio válido", async () => {
    for (const path of ["/api/totvs-extension/report-inconsistency", "/api/totvs-extension/resolve-inconsistency"]) {
      const result = await run({ path, body: { jobId: "own_job", clientCode: "TDCLRT", type: "client_not_found" } });
      expect(result.res.statusCode).toBe(403);
      expect(result.next).not.toHaveBeenCalled();
      expect(result.deps.integrationOwnsJob).not.toHaveBeenCalled();
    }
  });

  it("retorna 403 quando job pertence a outra chave", async () => {
    const { res, next, deps } = await run({
      path: "/api/contratos-extension/receive-results",
    }, { integrationOwnsJob: vi.fn().mockResolvedValue(false) });

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: "A importação não pertence a esta credencial" });
    expect(next).not.toHaveBeenCalled();
    expect(deps.touchIntegrationKey).not.toHaveBeenCalled();
  });

  it("retorna 409 para criação com jobId duplicado", async () => {
    const { res, next, deps } = await run({}, { integrationJobIdExists: vi.fn().mockResolvedValue(true) });

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({ error: "jobId já utilizado. Use um identificador único por importação." });
    expect(next).not.toHaveBeenCalled();
    expect(deps.integrationOwnsJob).not.toHaveBeenCalled();
    expect(deps.touchIntegrationKey).not.toHaveBeenCalled();
  });

  it("falha fechada com 503 em erro de dependência sem vazar token ou logar", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const { res, next } = await run({}, {
        findIntegrationPrincipal: vi.fn().mockRejectedValue(new Error(`database failed for ${token}`)),
      });

      expect(res.statusCode).toBe(503);
      expect(res.body).toEqual({ error: "Não foi possível validar a credencial de integração. Tente novamente." });
      expect(JSON.stringify(res.body)).not.toContain(token);
      expect(next).not.toHaveBeenCalled();
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      consoleError.mockRestore();
    }
  });
});

describe("native Express wiring", () => {
  it("registra middleware de integração antes dos handlers nativos da extensão", async () => {
    const indexSource = await readFile(new URL("./_core/index.ts", import.meta.url), "utf8");
    const middlewareUse = indexSource.indexOf('app.use("/api", createIntegrationAuthMiddleware())');
    const firstExtensionRoute = indexSource.indexOf('app.post("/api/totvs-extension/create-job"');

    expect(middlewareUse).toBeGreaterThanOrEqual(0);
    expect(middlewareUse).toBeLessThan(firstExtensionRoute);
  });
});
