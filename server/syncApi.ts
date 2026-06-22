/**
 * API de Sincronização — endpoint público protegido por API Key.
 * Retorna todos os clientes ativos com dados completos para integração externa.
 * Inclui dados da organização vinculada.
 * 
 * Regra de faturamento: mesma lógica da tela Organizações Hub:
 * - JOIN com tabela planos (só produtos cadastrados)
 * - Competência efetiva (exceções de competência)
 * - Exclusão de duplicatas (registros sem compet que têm duplicata com compet)
 */
import type { Express, Request, Response } from "express";
import { ENV } from "./_core/env";
import { getDb, getExcecoesCompetenciaSet, buildCompetenciaEfetivaSQL, buildDuplicateExclusionSQL } from "./db";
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

      // Build competência efetiva and duplicate exclusion (same rules as Organizações Hub)
      const excecoesSet = await getExcecoesCompetenciaSet();
      const competEfetiva = buildCompetenciaEfetivaSQL(excecoesSet);
      const dupExcl = buildDuplicateExclusionSQL('tf');

      // Find latest available competência
      const latestCompetResult = await db.execute(sql.raw(`
        SELECT DISTINCT (${competEfetiva}) as compet_efetiva 
        FROM totvs_faturamento tf
        JOIN planos p ON p.codigo_produto = tf.produto
        WHERE (${competEfetiva}) IS NOT NULL AND (${competEfetiva}) != ''
        ORDER BY SUBSTRING(compet_efetiva, 4, 4) DESC, SUBSTRING(compet_efetiva, 1, 2) DESC
        LIMIT 1
      `));
      const latestCompet = (latestCompetResult as any)[0]?.[0]?.compet_efetiva || null;

      if (!latestCompet) {
        return res.json({ total: 0, exportedAt: new Date().toISOString(), competencia: null, clientes: [] });
      }

      // Query principal: clientes ativos + organização + último faturamento (regra Org Hub) + contratos
      const rows = await db.execute(sql.raw(`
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
          '${latestCompet}' AS competencia_faturamento,
          (
            SELECT COALESCE(SUM(CAST(tf.val_total AS DECIMAL(14,2))), 0)
            FROM totvs_faturamento tf
            JOIN planos p ON p.codigo_produto = tf.produto
            WHERE tf.cliente_fatu = c.codigo_t
            AND (${competEfetiva}) = '${latestCompet}'
            AND ${dupExcl}
          ) AS ultimo_faturamento_valor,
          (
            SELECT COUNT(*) FROM contratos ct 
            WHERE ct.codigo_t = c.codigo_t AND ct.status_contrato = 'ATIVO'
          ) AS contratos_ativos,
          (
            SELECT COALESCE(SUM(CAST(ct2.valor_total_contrato AS DECIMAL(14,2))), 0)
            FROM contratos ct2 
            WHERE ct2.codigo_t = c.codigo_t AND ct2.status_contrato = 'ATIVO'
          ) AS valor_total_contratos_ativos
        FROM clientes c
        LEFT JOIN organizacoes o ON c.codigo_t = o.codigo_t
        WHERE c.ativo = 'Sim'
        ORDER BY c.nome ASC
      `));

      const data = (rows as unknown as any[][])[0] || [];

      return res.json({
        total: data.length,
        exportedAt: new Date().toISOString(),
        competencia: latestCompet,
        clientes: data,
      });
    } catch (err: any) {
      console.error("[Sync API] Error:", err);
      return res.status(500).json({ error: "Erro interno ao buscar clientes" });
    }
  });
}
