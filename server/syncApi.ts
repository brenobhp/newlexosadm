/**
 * API de Sincronização — endpoint público protegido por API Key.
 * Retorna dados agrupados por ORGANIZAÇÃO, mantendo os mesmos campos.
 * - codigo_t, nome, nome_fantasia, cnpj, unidade → top 1 cliente da organização
 * - mrr_real, ultimo_faturamento_valor, valor_total_contratos_ativos, contratos_ativos → soma de todos os clientes
 * 
 * Regra de faturamento: mesma lógica da tela Organizações Hub:
 * - JOIN com tabela planos (só produtos cadastrados)
 * - Competência efetiva (exceções de competência)
 * - Exclusão de duplicatas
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
   * Returns: JSON array of organizations (grouped) with same field names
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

      // Query agrupada por organização, mesmos campos de saída
      const rows = await db.execute(sql.raw(`
        SELECT 
          grouped.codigo_t,
          grouped.nome,
          grouped.nome_fantasia,
          grouped.unidade,
          grouped.cnpj,
          grouped.ativo,
          grouped.mrr_real,
          grouped.ultima_sync_faturamento,
          grouped.ultima_sync_contratos,
          grouped.created_at,
          grouped.updated_at,
          grouped.organizacao_id,
          grouped.organizacao_nome,
          grouped.tenant_id,
          '${latestCompet}' AS competencia_faturamento,
          COALESCE(fat_agg.ultimo_faturamento_valor, 0) AS ultimo_faturamento_valor,
          grouped.contratos_ativos,
          grouped.valor_total_contratos_ativos,
          COALESCE(emails_agg.emails, '') AS emails
        FROM (
          SELECT
            -- Top 1 client fields (first alphabetically by codigo_t)
            SUBSTRING_INDEX(GROUP_CONCAT(c.codigo_t ORDER BY c.codigo_t ASC SEPARATOR '|||'), '|||', 1) AS codigo_t,
            SUBSTRING_INDEX(GROUP_CONCAT(c.nome ORDER BY c.codigo_t ASC SEPARATOR '|||'), '|||', 1) AS nome,
            SUBSTRING_INDEX(GROUP_CONCAT(COALESCE(c.nome_fantasia,'') ORDER BY c.codigo_t ASC SEPARATOR '|||'), '|||', 1) AS nome_fantasia,
            SUBSTRING_INDEX(GROUP_CONCAT(COALESCE(c.unidade,'') ORDER BY c.codigo_t ASC SEPARATOR '|||'), '|||', 1) AS unidade,
            SUBSTRING_INDEX(GROUP_CONCAT(COALESCE(c.cnpj,'') ORDER BY c.codigo_t ASC SEPARATOR '|||'), '|||', 1) AS cnpj,
            'Sim' AS ativo,
            -- MRR real = soma dos mrr_real dos clientes da organização
            CAST(SUM(CAST(COALESCE(c.mrr_real, '0') AS DECIMAL(14,2))) AS CHAR) AS mrr_real,
            MAX(c.ultima_sync_faturamento) AS ultima_sync_faturamento,
            MAX(c.ultima_sync_contratos) AS ultima_sync_contratos,
            MIN(c.created_at) AS created_at,
            MAX(c.updated_at) AS updated_at,
            -- Org fields
            o.organizacao_id,
            MAX(o.organizacao) AS organizacao_nome,
            MAX(o.tenant_id) AS tenant_id,
            -- Contratos sum
            (
              SELECT COUNT(*) FROM contratos ct 
              JOIN organizacoes o2 ON o2.codigo_t = ct.codigo_t AND o2.organizacao_id = o.organizacao_id
              WHERE ct.status_contrato = 'ATIVO'
            ) AS contratos_ativos,
            (
              SELECT COALESCE(SUM(CAST(ct2.valor_total_contrato AS DECIMAL(14,2))), 0)
              FROM contratos ct2 
              JOIN organizacoes o3 ON o3.codigo_t = ct2.codigo_t AND o3.organizacao_id = o.organizacao_id
              WHERE ct2.status_contrato = 'ATIVO'
            ) AS valor_total_contratos_ativos
          FROM clientes c
          JOIN organizacoes o ON c.codigo_t = o.codigo_t
          WHERE c.ativo = 'Sim'
            AND o.organizacao_id IS NOT NULL
            AND o.tenant_id IS NOT NULL
            AND o.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
          GROUP BY o.organizacao_id
        ) grouped
        LEFT JOIN (
          SELECT 
            o.organizacao_id,
            SUM(CAST(tf.val_total AS DECIMAL(14,2))) AS ultimo_faturamento_valor
          FROM totvs_faturamento tf
          JOIN planos p ON p.codigo_produto = tf.produto
          JOIN organizacoes o ON o.codigo_t = tf.cliente_fatu
          WHERE (${competEfetiva}) = '${latestCompet}'
          AND ${dupExcl}
          GROUP BY o.organizacao_id
        ) fat_agg ON fat_agg.organizacao_id = grouped.organizacao_id
        LEFT JOIN (
          SELECT o.organizacao_id, GROUP_CONCAT(DISTINCT ct.email ORDER BY ct.email SEPARATOR ';') AS emails
          FROM contatos ct
          JOIN organizacoes o ON o.codigo_t = ct.codigo_t
          WHERE ct.email IS NOT NULL AND ct.email != ''
          GROUP BY o.organizacao_id
        ) emails_agg ON emails_agg.organizacao_id = grouped.organizacao_id
        ORDER BY grouped.nome ASC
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
