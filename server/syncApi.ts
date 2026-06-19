/**
 * API de Sincronização — endpoint público protegido por API Key.
 * Retorna todos os clientes ativos com dados completos para integração externa.
 */
import type { Express, Request, Response } from "express";
import { ENV } from "./_core/env";
import { getDb } from "./db";
import { sql } from "drizzle-orm";

function validateApiKey(req: Request): boolean {
  const key = req.headers["x-api-key"] || req.query.api_key;
  if (!key || !ENV.syncApiKey) return false;
  return key === ENV.syncApiKey;
}

export function registerSyncRoutes(app: Express) {
  /**
   * GET /api/sync/clientes
   * Headers: x-api-key: <SYNC_API_KEY>
   * Returns: JSON array of all active clients with org/tenant data
   */
  app.get("/api/sync/clientes", async (req: Request, res: Response) => {
    if (!validateApiKey(req)) {
      return res.status(401).json({ error: "API Key inválida ou ausente. Envie no header x-api-key." });
    }

    try {
      const db = await getDb();
      if (!db) return res.status(500).json({ error: "Database indisponível" });

      // Query principal: clientes ativos + organização + último faturamento + contratos ativos + MRR
      const rows = await db.execute(sql`
        SELECT 
          c.codigo_t,
          c.nome,
          c.nome_fantasia,
          c.unidade,
          c.cnpj,
          c.ativo,
          c.mrr_real,
          c.ultima_sync_faturamento,
          c.ultima_sync_contratos,
          c.created_at,
          c.updated_at,
          o.organizacao_id,
          o.organizacao AS organizacao_nome,
          o.tenant_id,
          (
            SELECT MAX(
              CASE 
                WHEN tf.compet != '' THEN STR_TO_DATE(CONCAT('01/', tf.compet), '%d/%m/%Y')
                ELSE tf.emissao
              END
            )
            FROM totvs_faturamento tf 
            WHERE tf.cliente_fatu = c.codigo_t
          ) AS ultimo_faturamento_data,
          (
            SELECT SUM(CAST(REPLACE(REPLACE(tf2.val_total, '.', ''), ',', '.') AS DECIMAL(14,2)))
            FROM totvs_faturamento tf2 
            WHERE tf2.cliente_fatu = c.codigo_t
              AND tf2.compet = (
                SELECT MAX(tf3.compet) FROM totvs_faturamento tf3 WHERE tf3.cliente_fatu = c.codigo_t AND tf3.compet != ''
              )
          ) AS ultimo_faturamento_valor,
          (
            SELECT COUNT(*) FROM contratos ct 
            WHERE ct.codigo_t = c.codigo_t AND ct.status_contrato = 'Ativo'
          ) AS contratos_ativos,
          (
            SELECT SUM(CAST(ct2.valor_total_contrato AS DECIMAL(14,2)))
            FROM contratos ct2 
            WHERE ct2.codigo_t = c.codigo_t AND ct2.status_contrato = 'Ativo'
          ) AS valor_total_contratos_ativos
        FROM clientes c
        LEFT JOIN organizacoes o ON c.codigo_t = o.codigo_t
        WHERE c.ativo = 'Sim'
        ORDER BY c.nome ASC
      `);

      const data = (rows as unknown as any[][])[0] || [];

      return res.json({
        total: data.length,
        exportedAt: new Date().toISOString(),
        clientes: data,
      });
    } catch (err: any) {
      console.error("[Sync API] Error:", err);
      return res.status(500).json({ error: "Erro interno ao buscar clientes" });
    }
  });
}
