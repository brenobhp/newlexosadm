/**
 * API de Sincronização — endpoint público protegido por API Key.
 * Retorna dados agrupados por ORGANIZAÇÃO (mesma visão da tela Organizações Hub).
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
   * Returns: JSON array of organizations with consolidated data (same view as Organizações Hub)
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
        return res.json({ total: 0, exportedAt: new Date().toISOString(), competencia: null, organizacoes: [] });
      }

      // Query agrupada por organização (mesma lógica da tela Organizações Hub)
      const rows = await db.execute(sql.raw(`
        SELECT 
          base.organizacao_id,
          base.organizacao_nome,
          base.tenant_id,
          base.total_clientes,
          base.clientes_vinculados,
          COALESCE(plano_agg.plano, '') as plano,
          COALESCE(contrato_agg.contrato_lexos, 0) as contrato_lexos,
          COALESCE(fat_agg.faturamento, 0) as faturamento,
          '${latestCompet}' as competencia_faturamento,
          COALESCE(contrato_agg.tem_contrato_ativo, 0) as tem_contrato_ativo
        FROM (
          SELECT 
            o.organizacao_id,
            MAX(o.organizacao) as organizacao_nome,
            MAX(o.tenant_id) as tenant_id,
            COUNT(DISTINCT o.codigo_t) as total_clientes,
            GROUP_CONCAT(DISTINCT CONCAT(o.codigo_t, ' — ', COALESCE(c.nome, '')) ORDER BY o.codigo_t SEPARATOR ' | ') as clientes_vinculados
          FROM organizacoes o
          LEFT JOIN clientes c ON c.codigo_t = o.codigo_t
          WHERE o.tenant_id IS NOT NULL
          AND o.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
          AND EXISTS (SELECT 1 FROM clientes c2 WHERE c2.codigo_t = o.codigo_t AND c2.ativo = 'Sim')
          GROUP BY o.organizacao_id
        ) base
        LEFT JOIN (
          SELECT organizacao_id, plano FROM (
            SELECT 
              o.organizacao_id,
              p.plano,
              ROW_NUMBER() OVER (PARTITION BY o.organizacao_id ORDER BY FIELD(ct.status_contrato, 'ATIVO', 'TROCADO', 'SUSPENSO', 'CANCELADO'), ct.data_assinatura_item DESC) as rn
            FROM organizacoes o
            JOIN contratos ct ON ct.codigo_t = o.codigo_t
            JOIN planos p ON p.codigo_produto = ct.codigo_produto
            WHERE o.tenant_id IS NOT NULL AND p.plano IS NOT NULL AND p.plano != ''
          ) ranked WHERE rn = 1
        ) plano_agg ON plano_agg.organizacao_id = base.organizacao_id
        LEFT JOIN (
          SELECT 
            o.organizacao_id,
            SUM(ct.valor_total_contrato) as contrato_lexos,
            1 as tem_contrato_ativo
          FROM organizacoes o
          JOIN contratos ct ON ct.codigo_t = o.codigo_t AND ct.status_contrato = 'ATIVO'
          JOIN planos p ON p.codigo_produto = ct.codigo_produto AND p.agrupador NOT IN ('Pedido Coleta', 'Pedido Full')
          WHERE o.tenant_id IS NOT NULL
          GROUP BY o.organizacao_id
        ) contrato_agg ON contrato_agg.organizacao_id = base.organizacao_id
        LEFT JOIN (
          SELECT 
            o.organizacao_id,
            SUM(CAST(tf.val_total AS DECIMAL(14,2))) as faturamento
          FROM organizacoes o
          JOIN totvs_faturamento tf ON tf.cliente_fatu = o.codigo_t
          JOIN planos p ON p.codigo_produto = tf.produto
          WHERE o.tenant_id IS NOT NULL
          AND (${competEfetiva}) = '${latestCompet}'
          AND ${dupExcl}
          GROUP BY o.organizacao_id
        ) fat_agg ON fat_agg.organizacao_id = base.organizacao_id
        ORDER BY base.organizacao_nome ASC
      `));

      const data = (rows as unknown as any[][])[0] || [];

      return res.json({
        total: data.length,
        exportedAt: new Date().toISOString(),
        competencia: latestCompet,
        organizacoes: data,
      });
    } catch (err: any) {
      console.error("[Sync API] Error:", err);
      return res.status(500).json({ error: "Erro interno ao buscar dados" });
    }
  });
}
