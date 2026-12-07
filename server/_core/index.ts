
import express from "express";
import { normalizeClientCode, sanitizeClientCodes } from "../../shared/clientCode";
import { createServer } from "http";
import net from "net";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { registerStorageProxy } from "./storageProxy";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";
import { storageGetSignedUrl } from "../storage";
import { bindRequestIntegrationJob, createIntegrationAuthMiddleware, type IntegrationAuthenticatedRequest } from "../integrationApiAuth";
import { sanitizeBillingFinishOptions, sanitizeBillingHeartbeatOptions, sanitizeBillingId, sanitizeBillingResultMetadata } from "../billingTelemetry";

const EXTENSION_STORAGE_KEY = "adm-lexos-extension-v5.9.14_c05c0ce3.zip";
const EXTENSION_DOWNLOAD_NAME = "adm-lexos-extension-v5.9.14.zip";

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

async function startServer() {
  const app = express();
  const server = createServer(app);
  // Configure body parser with larger size limit for file uploads
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  app.use("/api", createIntegrationAuthMiddleware());
  registerStorageProxy(app);
  registerOAuthRoutes(app);

  // TOTVS Extension - download the extension zip
  app.get("/api/totvs-extension/download", async (_req, res) => {
    try {
      const signedUrl = await storageGetSignedUrl(EXTENSION_STORAGE_KEY);
      const upstream = await fetch(signedUrl);
      if (!upstream.ok) {
        throw new Error(`Storage returned HTTP ${upstream.status}`);
      }

      const file = Buffer.from(await upstream.arrayBuffer());
      res.status(200);
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="${EXTENSION_DOWNLOAD_NAME}"`);
      res.setHeader("Content-Length", String(file.length));
      res.setHeader("Cache-Control", "private, no-store");
      res.end(file);
    } catch (error) {
      console.error("[TOTVS Extension] Download failed:", error);
      res.status(502).json({ error: "Não foi possível baixar a extensão. Tente novamente." });
    }
  });

  // TOTVS Extension - generate a short-lived JWT token for the extension
  app.get("/api/totvs-extension/token", async (req, res) => {
    try {
      const { sdk } = await import("./sdk");
      const { SignJWT } = await import("jose");
      const { ENV } = await import("./env");
      const user = await sdk.authenticateRequest(req);
      if (!user || user.role !== "admin") {
        return res.status(403).json({ error: "Acesso restrito a administradores" });
      }
      // Create a short-lived JWT (24h) for the extension to use
      const secret = new TextEncoder().encode(ENV.cookieSecret);
      const token = await new SignJWT({ userId: user.id, email: user.email, purpose: "totvs-extension" })
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt()
        .setExpirationTime("24h")
        .sign(secret);
      return res.json({ token, userId: user.id, email: user.email });
    } catch (err: any) {
      return res.status(401).json({ error: "Não autenticado" });
    }
  });

  // Helper: validate extension JWT token
  async function validateExtensionToken(req: express.Request): Promise<{ userId: number; email: string } | null> {
    const integration = (req as IntegrationAuthenticatedRequest).integrationPrincipal;
    if (integration) return { userId: integration.userId, email: integration.email };
    const { jwtVerify } = await import("jose");
    const { ENV } = await import("./env");
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
    const token = authHeader.slice(7);
    const secret = new TextEncoder().encode(ENV.cookieSecret);
    try {
      const result = await jwtVerify(token, secret);
      const payload = result.payload as any;
      if (payload.purpose !== "totvs-extension") return null;
      return { userId: payload.userId, email: payload.email };
    } catch {
      return null;
    }
  }

  // TOTVS Extension - create a new generation job
  app.post("/api/totvs-extension/create-job", async (req, res) => {
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido" });

      const { jobId, totalClients, dateFrom, dateTo, clientCodes, useFallback, runId } = req.body;
      if (!jobId || !totalClients) {
        return res.status(400).json({ error: "jobId e totalClients são obrigatórios" });
      }
      if (clientCodes !== undefined && !Array.isArray(clientCodes)) return res.status(400).json({ error: "clientCodes deve ser uma lista" });
      if ((dateFrom && (typeof dateFrom !== "string" || dateFrom.length > 10)) || (dateTo && (typeof dateTo !== "string" || dateTo.length > 10))) {
        return res.status(400).json({ error: "Período inválido" });
      }

      const { createJob } = await import("../totvs");
      const result = await createJob(user.userId, jobId, totalClients, dateFrom || "", dateTo || "", clientCodes, useFallback !== false, runId);
      await bindRequestIntegrationJob(req, "faturamento", jobId);
      return res.json(result || { success: true, jobId });
    } catch (err: any) {
      console.error("[TOTVS Extension create-job]", err);
      return res.status(err?.code === "BAD_REQUEST" ? 400 : err?.code === "CONFLICT" ? 409 : 500).json({ error: err?.code ? err.message : "Erro interno" });
    }
  });

  // TOTVS Extension - receive parsed billing results (per client)
  app.post("/api/totvs-extension/receive-results", async (req, res) => {
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido" });

      const { jobId, clientCode, records, error, dateFrom, dateTo, isRetry, runId } = req.body;
      if (!clientCode || typeof clientCode !== "string") {
        return res.status(400).json({ error: "clientCode é obrigatório" });
      }
      if (!jobId) {
        return res.status(400).json({ error: "jobId é obrigatório" });
      }
      if (typeof jobId !== "string" || !/^[A-Za-z0-9_-]{1,50}$/.test(jobId) || (runId !== undefined && !sanitizeBillingId(runId))) {
        return res.status(400).json({ error: "jobId ou runId inválido" });
      }
      if (records !== undefined && (!Array.isArray(records) || records.some((row: unknown) => !row || typeof row !== "object" || Array.isArray(row)))) {
        return res.status(400).json({ error: "records deve conter somente objetos de faturamento" });
      }
      if (error !== undefined && error !== null && typeof error !== "string") return res.status(400).json({ error: "error deve ser texto" });

      const { appendJobResults } = await import("../totvs");
      console.log(`[TOTVS Extension] receive-results for ${clientCode}, records: ${(records || []).length}, jobId: ${jobId}${isRetry ? ' (RETRY)' : ''}`);
      const metadata = sanitizeBillingResultMetadata(req.body);
      const result = await appendJobResults(user.userId, jobId, clientCode, records || [], error || null, dateFrom || "", dateTo || "", !!isRetry, runId,
        Object.keys(metadata).length ? metadata : undefined);
      return res.json(result || { success: true, confirmed: true, status: error ? "error" : "success", message: `Resultados recebidos para ${clientCode}` });
    } catch (err: any) {
      console.error("[TOTVS Extension receive-results] ERROR:", err?.message || err, "\nStack:", err?.stack);
      const status = err?.code === "BAD_REQUEST" ? 400 : err?.code === "FORBIDDEN" ? 403 : err?.code === "NOT_FOUND" ? 404 : err?.code === "CONFLICT" ? 409 : 500;
      return res.status(status).json({ error: err?.code ? err.message : "Falha temporária ao gravar. Registros não confirmados permanecem pendentes." });
    }
  });

  // TOTVS Extension - mark job as completed
  app.post("/api/totvs-extension/complete-job", async (req, res) => {
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido" });

      const { jobId, paused, aborted, reason, runId } = req.body;
      if (!jobId) return res.status(400).json({ error: "jobId é obrigatório" });

      if (typeof jobId !== "string" || !/^[A-Za-z0-9_-]{1,50}$/.test(jobId) || (runId !== undefined && !sanitizeBillingId(runId))) {
        return res.status(400).json({ error: "jobId ou runId inválido" });
      }
      const { completeJob } = await import("../totvs");
      const result = await completeJob(user.userId, jobId, sanitizeBillingFinishOptions(req.body));
      return res.json(result || { success: true, status: "completed" });
    } catch (err: any) {
      console.error("[TOTVS Extension complete-job]", err);
      const status = err?.code === "BAD_REQUEST" ? 400 : err?.code === "FORBIDDEN" ? 403 : err?.code === "NOT_FOUND" ? 404 : err?.code === "CONFLICT" ? 409 : 500;
      return res.status(status).json({ error: err?.code ? err.message : "Erro interno" });
    }
  });

  // Durable billing state: all endpoints retain Bearer authentication and integration job ownership.
  app.get("/api/totvs-extension/job-state", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido ou expirado" });
      if (typeof req.query.jobId !== "string") return res.status(400).json({ error: "jobId é obrigatório" });
      const { getBillingJobState } = await import("../billingImportLedger");
      return res.json(await getBillingJobState(user.userId, req.query.jobId));
    } catch (err: any) {
      return res.status(err?.code === "FORBIDDEN" ? 403 : err?.code === "NOT_FOUND" ? 404 : 500).json({ error: err?.code ? err.message : "Falha ao consultar progresso" });
    }
  });
  app.post("/api/totvs-extension/resume-job", async (req, res) => {
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido ou expirado" });
      const { jobId, mode = "unfinished" } = req.body;
      if (typeof jobId !== "string" || !["unfinished", "errors"].includes(mode)) return res.status(400).json({ error: "jobId ou modo inválido" });
      const { prepareBillingResume } = await import("../billingImportLedger");
      return res.json(await prepareBillingResume(user.userId, jobId, mode));
    } catch (err: any) {
      const status = err?.code === "BAD_REQUEST" ? 400 : err?.code === "FORBIDDEN" ? 403 : err?.code === "NOT_FOUND" ? 404 : err?.code === "CONFLICT" ? 409 : 500;
      return res.status(status).json({ error: err?.code ? err.message : "Falha ao preparar retomada" });
    }
  });
  app.post("/api/totvs-extension/heartbeat", async (req, res) => {
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido ou expirado" });
      const { jobId, runId } = req.body;
      if (typeof jobId !== "string") return res.status(400).json({ error: "jobId é obrigatório" });
      if (!/^[A-Za-z0-9_-]{1,50}$/.test(jobId) || (runId !== undefined && !sanitizeBillingId(runId))) return res.status(400).json({ error: "jobId ou runId inválido" });
      const { heartbeatBillingJob } = await import("../billingImportLedger");
      return res.json(await heartbeatBillingJob(user.userId, jobId, runId, sanitizeBillingHeartbeatOptions(req.body)));
    } catch (err: any) {
      const status = err?.code === "BAD_REQUEST" ? 400 : err?.code === "FORBIDDEN" ? 403 : err?.code === "NOT_FOUND" ? 404 : err?.code === "CONFLICT" ? 409 : 500;
      return res.status(status).json({ error: err?.code ? err.message : "Falha ao confirmar conexão" });
    }
  });

  // TOTVS Extension - get failed clients for retry pass
  app.get("/api/totvs-extension/failed-clients", async (req, res) => {
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido" });

      const { jobId } = req.query;
      if (!jobId || typeof jobId !== "string") {
        return res.status(400).json({ error: "jobId é obrigatório" });
      }

      const { getBillingJobState } = await import("../billingImportLedger");
      const overview = await getBillingJobState(user.userId, jobId);
      const failedClients = overview.clients.filter(c => c.status === "error").map(c => c.code);
      return res.json({ failedClients });
    } catch (err: any) {
      console.error("[TOTVS Extension failed-clients]", err);
      return res.status(500).json({ error: "Erro interno" });
    }
  });

  // TOTVS Extension - check session status (extension pings this to confirm token is valid)
  app.get("/api/totvs-extension/session-status", async (req, res) => {
    try {
      const integration = (req as IntegrationAuthenticatedRequest).integrationPrincipal;
      if (integration) return res.json({ valid: true, authType: "integration", name: integration.name, scopes: integration.scopes, expiresAt: null });
      const { jwtVerify } = await import("jose");
      const { ENV } = await import("./env");
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ valid: false });
      }
      const token = authHeader.slice(7);
      const secret = new TextEncoder().encode(ENV.cookieSecret);
      try {
        const result = await jwtVerify(token, secret);
        const payload = result.payload as any;
        if (payload.purpose !== "totvs-extension") {
          return res.status(403).json({ valid: false });
        }
        return res.json({ valid: true, email: payload.email, userId: payload.userId });
      } catch {
        return res.status(401).json({ valid: false });
      }
    } catch {
      return res.status(500).json({ valid: false });
    }
  });

  // TOTVS Extension - match product descriptions from Guia de Atendimento to planos table
  app.post("/api/totvs-extension/match-planos", async (req, res) => {
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido" });

      const { descriptions } = req.body;
      if (!descriptions || !Array.isArray(descriptions) || descriptions.length === 0) {
        return res.status(400).json({ error: "descriptions array é obrigatório" });
      }

      const { matchPlanosByDescricao } = await import("../db");
      const matches = await matchPlanosByDescricao(descriptions);
      return res.json({ matches });
    } catch (err: any) {
      console.error("[TOTVS Extension match-planos]", err);
      return res.status(500).json({ error: "Erro interno" });
    }
  });

  // TOTVS Extension - register client inconsistency (e.g. client_not_found)
  app.post("/api/totvs-extension/report-inconsistency", async (req, res) => {
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido" });

      const { clientCode, type, message, jobId } = req.body;
      if (!clientCode || !type) {
        return res.status(400).json({ error: "clientCode e type são obrigatórios" });
      }

      const { getDb } = await import("../db");
      const { sql } = await import("drizzle-orm");
      const db = await getDb();
      if (!db) return res.status(500).json({ error: "Database not available" });

      // Upsert: if already exists, update detected_at and message
      await db.execute(sql`
        INSERT INTO client_inconsistencies (codigo_t, type, message, job_id)
        VALUES (${clientCode}, ${type}, ${message || null}, ${jobId || null})
        ON DUPLICATE KEY UPDATE
          message = VALUES(message),
          job_id = VALUES(job_id),
          detected_at = NOW(),
          resolved_at = NULL
      `);

      console.log(`[TOTVS Extension] Inconsistency reported: ${type} for ${clientCode}`);
      return res.json({ success: true });
    } catch (err: any) {
      console.error("[TOTVS Extension report-inconsistency]", err);
      return res.status(500).json({ error: "Erro interno" });
    }
  });

  // TOTVS Extension - resolve client inconsistency (when client is found again)
  app.post("/api/totvs-extension/resolve-inconsistency", async (req, res) => {
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido" });

      const { clientCode, type } = req.body;
      if (!clientCode || !type) {
        return res.status(400).json({ error: "clientCode e type são obrigatórios" });
      }

      const { getDb } = await import("../db");
      const { sql } = await import("drizzle-orm");
      const db = await getDb();
      if (!db) return res.status(500).json({ error: "Database not available" });

      await db.execute(sql`
        UPDATE client_inconsistencies
        SET resolved_at = NOW()
        WHERE codigo_t = ${clientCode} AND type = ${type} AND resolved_at IS NULL
      `);

      return res.json({ success: true });
    } catch (err: any) {
      console.error("[TOTVS Extension resolve-inconsistency]", err);
      return res.status(500).json({ error: "Erro interno" });
    }
  });

  // ─── Contratos Extension REST endpoints ───
  app.post("/api/contratos-extension/create-job", async (req, res) => {
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido" });

      const { jobId, totalClients, clientCodes } = req.body;
      const validCodes = sanitizeClientCodes(clientCodes);
      if (!jobId || !validCodes.length) {
        return res.status(400).json({ error: "jobId e Códigos T válidos são obrigatórios" });
      }

      const { getDb } = await import("../db");
      const { sql } = await import("drizzle-orm");
      const db = await getDb();
      if (!db) return res.status(500).json({ error: "Database not available" });

      await db.execute(sql`
        INSERT INTO contratos_jobs (job_id, status, total_clients, client_codes_json, started_at, user_id)
        VALUES (${jobId}, 'running', ${validCodes.length}, ${JSON.stringify(validCodes)}, NOW(), ${user.userId})
      `);
      await bindRequestIntegrationJob(req, "contratos", jobId);
      return res.json({ success: true, jobId });
    } catch (err: any) {
      console.error("[Contratos Extension create-job]", err);
      return res.status(500).json({ error: "Erro interno" });
    }
  });

  app.post("/api/contratos-extension/receive-results", async (req, res) => {
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido" });

      const { jobId, records, error } = req.body;
      const clientCode = normalizeClientCode(req.body.clientCode);
      if (!clientCode) return res.status(400).json({ error: "Código T inválido" });
      if (!jobId) return res.status(400).json({ error: "jobId é obrigatório" });

      const { upsertContratos, getDb } = await import("../db");
      const { sql } = await import("drizzle-orm");
      const db = await getDb();
      if (!db) return res.status(500).json({ error: "Database not available" });

      if (error) {
        await db.execute(sql`
          UPDATE contratos_jobs 
          SET error_count = error_count + 1,
              processed_clients = processed_clients + 1,
              errors_json = JSON_ARRAY_APPEND(COALESCE(errors_json, '[]'), '$', JSON_OBJECT('code', ${clientCode}, 'error', ${error}))
          WHERE job_id = ${jobId}
        `);
        return res.json({ success: true, saved: 0 });
      }

      if (records && records.length > 0) {
        const mapped = records.map((r: any) => ({
          codigo_t: normalizeClientCode(r.codigoCadastroCliente) || clientCode,
          numero_contrato: r.numeroContrato || "",
          codigo_agrupador: r.codigoAgrupador || null,
          agrupador: r.agrupador || null,
          data_assinatura_item: r.dataAssinaturaItem || "1900-01-01",
          centro_custo: r.centroCusto || null,
          codigo_produto: r.codigoProduto || "",
          descricao_produto: r.descricaoProduto || null,
          descricao_grupo_produto: r.descricaoGrupoProduto || null,
          numero_proposta: r.numeroProposta || null,
          quantidade_item: r.quantidadeItem || null,
          valor_unitario: r.valorUnitario || null,
          valor_total_bruto: r.valorTotalBrutoContrato || null,
          valor_total_contrato: r.valorTotalContrato || null,
          status_contrato: r.statusContrato || null,
          data_situacao: r.dataSituacao || null,
          data_cancelamento: r.dataCancelamento || null,
          status_cancelamento: r.statusCancelamento || null,
          periodo_aviso_previo: r.periodoAvisoPrevio || null,
          inicio_aviso_previo: r.inicioAvisoPrevio || null,
          fim_aviso_previo: r.fimAvisoPrevio || null,
          tipo_bonificacao: r.tipoBonificacao || null,
          inicio_bonificacao: r.inicioBonificacao || null,
          fim_bonificacao: r.fimBonificacao || null,
          valor_bonificacao: r.valorBonificacao || null,
          tipo_faturamento: r.tipoFaturamento || null,
          data_vencimento_item: r.dataVencimentoItem || null,
          item: r.item || "",
        }));

        const result = await upsertContratos(mapped);
        console.log(`[Contratos Extension] receive-results for ${clientCode}, records: ${records.length}, saved: ${result.inserted + result.updated}`);

        await db.execute(sql`
          UPDATE contratos_jobs 
          SET success_count = success_count + 1,
              processed_clients = processed_clients + 1,
              total_records = total_records + ${result.inserted + result.updated}
          WHERE job_id = ${jobId}
        `);
        return res.json({ success: true, saved: result.inserted + result.updated });
      }

      // No records, no error
      await db.execute(sql`
        UPDATE contratos_jobs 
        SET success_count = success_count + 1,
            processed_clients = processed_clients + 1
        WHERE job_id = ${jobId}
      `);
      return res.json({ success: true, saved: 0 });
    } catch (err: any) {
      console.error("[Contratos Extension receive-results] ERROR:", err?.message || err);
      return res.status(500).json({ error: err?.message || "Erro interno" });
    }
  });

  app.post("/api/contratos-extension/complete-job", async (req, res) => {
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido" });

      const { jobId, aborted } = req.body;
      if (!jobId) return res.status(400).json({ error: "jobId é obrigatório" });

      const { getDb } = await import("../db");
      const { sql } = await import("drizzle-orm");
      const db = await getDb();
      if (!db) return res.status(500).json({ error: "Database not available" });

      const status = aborted ? 'stopped' : 'completed';
      await db.execute(sql`
        UPDATE contratos_jobs SET status = ${status}, completed_at = NOW() WHERE job_id = ${jobId}
      `);
      return res.json({ success: true });
    } catch (err: any) {
      console.error("[Contratos Extension complete-job]", err);
      return res.status(500).json({ error: "Erro interno" });
    }
  });

  // ─── Clientes Extension endpoints (import clientes from Empodera) ───
  app.post("/api/clientes-extension/create-job", async (req, res) => {
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido" });

      const { jobId, totalClients, clientCodes } = req.body;
      if (!jobId || !totalClients) {
        return res.status(400).json({ error: "jobId e totalClients são obrigatórios" });
      }

      const { getDb } = await import("../db");
      const { sql } = await import("drizzle-orm");
      const db = await getDb();
      if (!db) return res.status(500).json({ error: "Database not available" });

      await db.execute(sql`
        INSERT INTO clientes_jobs (job_id, status, total_clients, client_codes_json, started_at, user_id)
        VALUES (${jobId}, 'running', ${totalClients}, ${JSON.stringify(clientCodes || [])}, NOW(), ${user.userId})
      `);
      await bindRequestIntegrationJob(req, "clientes", jobId);
      return res.json({ success: true, jobId });
    } catch (err: any) {
      console.error("[Clientes Extension create-job]", err);
      return res.status(500).json({ error: "Erro interno" });
    }
  });

  app.post("/api/clientes-extension/receive-results", async (req, res) => {
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido" });

      const { jobId, pageNumber, clients, error, isLastPage } = req.body;
      if (!jobId) return res.status(400).json({ error: "jobId é obrigatório" });

      const { upsertClientes, getDb } = await import("../db");
      const { sql } = await import("drizzle-orm");
      const db = await getDb();
      if (!db) return res.status(500).json({ error: "Database not available" });

      if (error) {
        await db.execute(sql`
          UPDATE clientes_jobs 
          SET error_count = error_count + 1,
              processed_clients = processed_clients + 1,
              errors_json = JSON_ARRAY_APPEND(COALESCE(errors_json, '[]'), '$', JSON_OBJECT('page', ${String(pageNumber || 0)}, 'error', ${error}))
          WHERE job_id = ${jobId}
        `);
        return res.json({ success: true, saved: 0 });
      }

      if (clients && clients.length > 0) {
        // Map Empodera client format to our upsert format
        const mapped = clients.map((c: any) => ({
          codigo_t: normalizeClientCode(c.codT) || normalizeClientCode(c.code),
          nome: c.name || '',
          nome_fantasia: c.tradeName || c.trade_name || '',
          cnpj: c.cnpj || c.cpf_cnpj || '',
          ativo: c.active === true ? 'Sim' : c.active === false ? 'Não' : '',
          mrr_real: String(c.mrrReal ?? c.mrr ?? ''),
        })).filter((c: any) => c.codigo_t);

        const result = await upsertClientes(mapped);
        console.log(`[Clientes Extension] receive-results page ${pageNumber}, clients: ${mapped.length}, saved: ${result.inserted + result.updated}`);

        await db.execute(sql`
          UPDATE clientes_jobs 
          SET success_count = success_count + ${mapped.length},
              processed_clients = processed_clients + 1,
              total_records = total_records + ${result.inserted + result.updated}
          WHERE job_id = ${jobId}
        `);
        return res.json({ success: true, saved: result.inserted + result.updated, skipped: clients.length - mapped.length });
      }

      // No clients, no error - empty page
      await db.execute(sql`
        UPDATE clientes_jobs 
        SET processed_clients = processed_clients + 1
        WHERE job_id = ${jobId}
      `);
      return res.json({ success: true, saved: 0 });
    } catch (err: any) {
      console.error("[Clientes Extension receive-results] ERROR:", err?.message || err);
      return res.status(500).json({ error: err?.message || "Erro interno" });
    }
  });

  app.post("/api/clientes-extension/complete-job", async (req, res) => {
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido" });

      const { jobId, aborted } = req.body;
      if (!jobId) return res.status(400).json({ error: "jobId é obrigatório" });

      const { getDb } = await import("../db");
      const { sql } = await import("drizzle-orm");
      const db = await getDb();
      if (!db) return res.status(500).json({ error: "Database not available" });

      const status = aborted ? 'stopped' : 'completed';
      await db.execute(sql`
        UPDATE clientes_jobs SET status = ${status}, completed_at = NOW() WHERE job_id = ${jobId}
      `);
      return res.json({ success: true });
    } catch (err: any) {
      console.error("[Clientes Extension complete-job]", err);
      return res.status(500).json({ error: "Erro interno" });
    }
  });

  // ─── Contatos Extension endpoints (import contacts + sales units from Empodera) ───
  app.post("/api/contatos-extension/create-job", async (req, res) => {
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido" });

      const { jobId, totalClients } = req.body;
      if (!jobId || !totalClients) {
        return res.status(400).json({ error: "jobId e totalClients são obrigatórios" });
      }

      const { getDb } = await import("../db");
      const { sql } = await import("drizzle-orm");
      const db = await getDb();
      if (!db) return res.status(500).json({ error: "Database not available" });

      await db.execute(sql`
        INSERT INTO clientes_jobs (job_id, status, total_clients, client_codes_json, started_at, user_id)
        VALUES (${jobId}, 'running', ${totalClients}, '[]', NOW(), ${user.userId})
      `);
      await bindRequestIntegrationJob(req, "contatos", jobId);
      return res.json({ success: true, jobId });
    } catch (err: any) {
      console.error("[Contatos Extension create-job]", err);
      return res.status(500).json({ error: "Erro interno" });
    }
  });

  app.post("/api/contatos-extension/receive-batch", async (req, res) => {
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido" });

      const { customers } = req.body;
      if (!customers || !Array.isArray(customers)) {
        return res.status(400).json({ error: "customers array é obrigatório" });
      }

      const { upsertContatosFromEmpodera } = await import("../db");
      const result = await upsertContatosFromEmpodera(customers);
      console.log(`[Contatos Extension] receive-batch: ${customers.length} customers processed, ${result.contatosExternos} ext, ${result.contatosInternos} int, ${result.unidadesVenda} uv`);

      // Update job progress
      const { jobId } = req.body;
      if (jobId) {
        const { getDb: getDb2 } = await import("../db");
        const { sql: sql2 } = await import("drizzle-orm");
        const db2 = await getDb2();
        if (db2) {
          await db2.execute(sql2`
            UPDATE clientes_jobs 
            SET success_count = success_count + ${customers.length},
                processed_clients = processed_clients + ${customers.length},
                total_records = total_records + ${result.contatosExternos + result.contatosInternos}
            WHERE job_id = ${jobId}
          `);
        }
      }

      return res.json({ success: true, ...result });
    } catch (err: any) {
      console.error("[Contatos Extension receive-batch] ERROR:", err?.message || err);
      return res.status(500).json({ error: err?.message || "Erro interno" });
    }
  });

  app.post("/api/contatos-extension/complete-job", async (req, res) => {
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido" });

      const { jobId, aborted } = req.body;
      if (!jobId) return res.status(400).json({ error: "jobId é obrigatório" });

      const { getDb } = await import("../db");
      const { sql } = await import("drizzle-orm");
      const db = await getDb();
      if (!db) return res.status(500).json({ error: "Database not available" });

      const status = aborted ? 'stopped' : 'completed';
      await db.execute(sql`
        UPDATE clientes_jobs SET status = ${status}, completed_at = NOW() WHERE job_id = ${jobId}
      `);
      return res.json({ success: true });
    } catch (err: any) {
      console.error("[Contatos Extension complete-job]", err);
      return res.status(500).json({ error: "Erro interno" });
    }
  });

  app.post("/api/contatos-extension/report-error", async (req, res) => {
    try {
      const user = await validateExtensionToken(req);
      if (!user) return res.status(401).json({ error: "Token inválido" });

      const { jobId, clientCode, error } = req.body;
      if (!jobId) return res.status(400).json({ error: "jobId é obrigatório" });

      const { getDb } = await import("../db");
      const { sql } = await import("drizzle-orm");
      const db = await getDb();
      if (!db) return res.status(500).json({ error: "Database not available" });

      await db.execute(sql`
        UPDATE clientes_jobs 
        SET error_count = error_count + 1,
            processed_clients = processed_clients + 1,
            errors_json = JSON_ARRAY_APPEND(COALESCE(errors_json, '[]'), '$', JSON_OBJECT('code', ${clientCode || 'unknown'}, 'error', ${error || 'unknown'}))
        WHERE job_id = ${jobId}
      `);
      return res.json({ success: true });
    } catch (err: any) {
      console.error("[Contatos Extension report-error]", err);
      return res.status(500).json({ error: "Erro interno" });
    }
  });

  // Sync API (API Key protected)
  const { registerSyncRoutes } = await import("../syncApi");
  registerSyncRoutes(app);

  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const preferredPort = parseInt(process.env.PORT || "3000");
  const port = await findAvailablePort(preferredPort);

  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });
}

startServer().catch(console.error);
