import type { NextFunction, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { getDb } from "./db";
import {
  INTEGRATION_TOKEN_PREFIX, bindIntegrationJob, findIntegrationPrincipal,
  integrationOwnsJob, touchIntegrationKey, type IntegrationJobType, type IntegrationPrincipal,
} from "./integrationKeys";
import type { IntegrationScope } from "../shared/integrationScopes";

export type IntegrationAuthenticatedRequest = Request & { integrationPrincipal?: IntegrationPrincipal };
interface ImportRoutePolicy {
  scope?: IntegrationScope;
  jobType?: IntegrationJobType;
  operation: "create" | "job" | "lookup" | "status";
}

const importRoutes: Record<string, ImportRoutePolicy> = {
  "GET /api/totvs-extension/session-status": { operation: "status" },
};
for (const [prefix, jobType, scope, receiver] of [
  ["clientes-extension", "clientes", "clientes:write", "receive-results"],
  ["contratos-extension", "contratos", "contratos:write", "receive-results"],
  ["totvs-extension", "faturamento", "faturamento:write", "receive-results"],
  ["contatos-extension", "contatos", "contatos:write", "receive-batch"],
] as const) {
  importRoutes[`POST /api/${prefix}/create-job`] = { scope, jobType, operation: "create" };
  importRoutes[`POST /api/${prefix}/${receiver}`] = { scope, jobType, operation: "job" };
  importRoutes[`POST /api/${prefix}/complete-job`] = { scope, jobType, operation: "job" };
}
importRoutes["GET /api/totvs-extension/failed-clients"] = { scope: "faturamento:write", jobType: "faturamento", operation: "job" };
importRoutes["GET /api/totvs-extension/job-state"] = { scope: "faturamento:write", jobType: "faturamento", operation: "job" };
importRoutes["POST /api/totvs-extension/resume-job"] = { scope: "faturamento:write", jobType: "faturamento", operation: "job" };
importRoutes["POST /api/totvs-extension/heartbeat"] = { scope: "faturamento:write", jobType: "faturamento", operation: "job" };
importRoutes["POST /api/totvs-extension/match-planos"] = { scope: "faturamento:write", operation: "lookup" };
// Global inconsistency mutations are deliberately not granted to integration credentials.
importRoutes["POST /api/contatos-extension/report-error"] = { scope: "contatos:write", jobType: "contatos", operation: "job" };

export function getIntegrationRoutePolicy(method: string, path: string): ImportRoutePolicy | undefined {
  return importRoutes[`${method} ${path.replace(/\/+$/, "")}`];
}

export async function integrationJobIdExists(jobType: IntegrationJobType, jobId: string): Promise<boolean> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const query = jobType === "faturamento"
    ? sql`SELECT id FROM totvs_jobs WHERE id = ${jobId} LIMIT 1`
    : jobType === "contratos"
      ? sql`SELECT job_id FROM contratos_jobs WHERE job_id = ${jobId} LIMIT 1`
      : sql`SELECT job_id FROM clientes_jobs WHERE job_id = ${jobId} LIMIT 1`;
  const [rows] = await db.execute(query) as any;
  if (rows?.length) return true;
  const [links] = await db.execute(sql`SELECT id FROM integration_import_jobs WHERE job_type = ${jobType} AND job_id = ${jobId} LIMIT 1`) as any;
  return !!links?.length;
}

const defaults = { findIntegrationPrincipal, integrationOwnsJob, touchIntegrationKey, integrationJobIdExists };

/** Database errors fail closed. Never log bearer values or accept credentials in the URL. */
export function createIntegrationAuthMiddleware(deps = defaults) {
  return async (req: IntegrationAuthenticatedRequest, res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    const token = typeof header === "string" && header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token.startsWith(INTEGRATION_TOKEN_PREFIX)) return next(); // Preserve legacy extension JWT and OAuth.
    res.setHeader("Cache-Control", "no-store");
    try {
      const principal = await deps.findIntegrationPrincipal(token);
      if (!principal) return res.status(401).json({ error: "Credencial de integração inválida ou revogada" });
      const pathname = req.originalUrl.split("?")[0];
      const policy = getIntegrationRoutePolicy(req.method, pathname);
      if (!policy || (policy.scope && !principal.scopes.includes(policy.scope))) {
        return res.status(403).json({ error: "Credencial sem permissão para esta operação" });
      }
      if (policy.jobType) {
        const jobId = req.method === "GET" ? req.query.jobId : req.body?.jobId;
        // Native totvs_jobs.id is varchar(50); use the same safe limit for all import jobs.
        if (typeof jobId !== "string" || !/^[A-Za-z0-9_-]{1,50}$/.test(jobId)) {
          return res.status(400).json({ error: "jobId válido é obrigatório para a integração" });
        }
        if (policy.operation === "create") {
          if (await deps.integrationJobIdExists(policy.jobType, jobId)) {
            return res.status(409).json({ error: "jobId já utilizado. Use um identificador único por importação." });
          }
        } else if (!await deps.integrationOwnsJob(principal.keyId, policy.jobType, jobId)) {
          return res.status(403).json({ error: "A importação não pertence a esta credencial" });
        }
      }
      await deps.touchIntegrationKey(principal.keyId);
      req.integrationPrincipal = principal;
      return next();
    } catch {
      return res.status(503).json({ error: "Não foi possível validar a credencial de integração. Tente novamente." });
    }
  };
}

/** Called only after a native job has been successfully created. */
export async function bindRequestIntegrationJob(req: Request, jobType: IntegrationJobType, jobId: string) {
  const principal = (req as IntegrationAuthenticatedRequest).integrationPrincipal;
  if (principal) await bindIntegrationJob(principal.keyId, jobType, jobId);
}
