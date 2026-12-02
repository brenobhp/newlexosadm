/**
 * TOTVS Faturamento — Backend module (v4 - Admin access, all-records listing, smart client selection)
 * 
 * Architecture: The Chrome extension makes TOTVS API calls directly (using
 * credentials:include which sends HttpOnly cookies automatically), parses the
 * SpreadsheetML response, and sends the parsed results here for storage/display.
 */
import { protectedProcedure, router } from "./_core/trpc";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { getDb, buildIsDuplicateSQL } from "./db";
import { totvsFaturamento, totvsJobs, contratos, planos, clientes } from "../drizzle/schema";
import { eq, and, sql, desc, gte, lte, like, or, inArray } from "drizzle-orm";
import { getFaturamentoActivityMatrix } from "./faturamentoMatrix";
import { getMrrActivityMatrix } from "./mrrMatrix";
import { getCancelledClientsReport } from "./cancelledClientsReport";
import { appendBillingLedgerResults, createResumableBillingJob, finishBillingJob, getBillingImportOverview, getBillingJob, prepareBillingResume, stopBillingJobManually } from "./billingImportLedger";
import { totvsJobClients } from "../drizzle/schema";
import type { BillingResultMetadata } from "../shared/billingImport";
import type { BillingFinishOptions } from "./billingTelemetry";
import { readBillingTelemetry } from "./billingTelemetry";

// Admin-only procedure (replaces single-email restriction)
const adminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user?.role !== "admin") {
    throw new TRPCError({ code: "FORBIDDEN", message: "Acesso restrito a administradores" });
  }
  return next({ ctx });
});

// ========== Helper: Clean customer code (remove .00 suffix) ==========
function cleanCustomerCode(code: string): string {
  if (!code) return code;
  return code.replace(/\.0+$/, "");
}

// ========== Job management (called from REST endpoints) ==========

export async function createJob(userId: number, jobId: string, totalClients: number, dateFrom: string, dateTo: string,
  clientCodes?: string[], useFallback = true, runId?: string) {
  if (Array.isArray(clientCodes)) return createResumableBillingJob(userId, jobId, clientCodes, dateFrom, dateTo, useFallback, runId);
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Banco indisponível" });
  await db.insert(totvsJobs).values({
    id: jobId,
    userId,
    status: "running",
    totalClients,
    processedClients: 0,
    successCount: 0,
    errorCount: 0,
    totalRecords: 0,
    dateFrom,
    dateTo,
  });
}

export async function appendJobResults(
  userId: number,
  jobId: string,
  clientCode: string,
  records: Record<string, any>[],
  error: string | null,
  dateFrom: string,
  dateTo: string,
  isRetry: boolean = false,
  runId?: string,
  metadata?: BillingResultMetadata
) {
  const job = await getBillingJob(jobId, userId);
  if (job.resumable) return appendBillingLedgerResults(userId, jobId, clientCode, records, error, runId, metadata);
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Banco indisponível" });

  const cleanCode = cleanCustomerCode(clientCode);

  if (error) {
    if (isRetry) {
      // On retry, don't increment processed_clients (already counted on first attempt)
      // Just update error info
      await db.execute(sql`
        UPDATE totvs_jobs 
        SET errors_json = CASE 
              WHEN errors_json IS NULL THEN ${JSON.stringify([{ code: cleanCode, error }])}
              ELSE JSON_ARRAY_APPEND(errors_json, '$', JSON_OBJECT('code', ${cleanCode}, 'error', ${error}))
            END
        WHERE id = ${jobId} AND user_id = ${userId}
      `);
    } else {
      await db.execute(sql`
        UPDATE totvs_jobs 
        SET processed_clients = processed_clients + 1,
            error_count = error_count + 1,
            errors_json = CASE 
              WHEN errors_json IS NULL THEN ${JSON.stringify([{ code: cleanCode, error }])}
              ELSE JSON_ARRAY_APPEND(errors_json, '$', JSON_OBJECT('code', ${cleanCode}, 'error', ${error}))
            END
        WHERE id = ${jobId} AND user_id = ${userId}
      `);
    }
  } else {
    if (records.length > 0) {
      const trunc = (val: any, maxLen: number): string | null => {
        if (val == null || val === '') return null;
        const s = String(val).trim();
        return s.length > maxLen ? s.substring(0, maxLen) : s;
      };

      const parseDate = (val: any): any => {
        if (val == null || val === '') return null;
        const s = String(val).trim();
        if (s.includes('T')) return s.split('T')[0];
        const parts = s.match(/(\d{2})\/(\d{2})\/(\d{4})/);
        if (parts) return `${parts[3]}-${parts[2]}-${parts[1]}`;
        if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
        return null;
      };

      console.log(`[TOTVS] appendJobResults: ${records.length} records for ${clientCode}`);

      const BATCH_SIZE = 50;
      for (let i = 0; i < records.length; i += BATCH_SIZE) {
        const batch = records.slice(i, i + BATCH_SIZE);
        const values = batch.map((r) => ({
          userId,
          jobId,
          clienteFatu: trunc(cleanCustomerCode(r.CLIEN_FATU || r.clienteFatu || r.cliente_fatu || clientCode), 50) || clientCode,
          nomeClien: trunc(r.NOME_CLIEN || r.nomeClien || r.nome_clien, 500),
          contrato: trunc(r.CONTRATO || r.contrato, 50) || '',
          proposta: trunc(r.PROPOSTA || r.proposta, 50) || '',
          condPagto: trunc(r.COND_PAGTO || r.condPagto || r.cond_pagto, 50),
          produto: trunc(r.PRODUTO || r.produto, 100) || '',
          descpro: trunc(r.DESCPRO || r.descpro, 500),
          quant: trunc(r.QUANT || r.quant, 30),
          un: trunc(r.UN || r.un, 10),
          valUnit: trunc(r.VAL_UNIT || r.valUnit || r.val_unit, 30),
          valTotal: trunc(r.VAL_TOTAL || r.valTotal || r.val_total, 30),
          perRateio: trunc(r.PER_RATEIO || r.perRateio || r.per_rateio, 30),
          qtdRateio: trunc(r.QTD_RATEIO || r.qtdRateio || r.qtd_rateio, 30),
          compet: trunc(r.COMPET || r.compet, 20) || '',
          rps: trunc(r.RPS || r.rps, 30),
          nfEletr: trunc(r.NF_ELETR || r.nfEletr || r.nf_eletr, 30) || '',
          emissao: parseDate(r.EMISSAO || r.emissao),
          vencto: parseDate(r.VENCTO || r.vencto),
          parcela: trunc(r.PARCELA || r.parcela, 30) || '',
          valLiqd: trunc(r.VAL_LIQD || r.valLiqd || r.val_liqd, 30),
          mennota: trunc(r.MENNOTA || r.mennota, 30),
          dateFrom,
          dateTo,
          source: (r.SOURCE || r.source || 'ficha') as string,
        }));

        try {
          // Use INSERT ... ON DUPLICATE KEY UPDATE to prevent duplicates
          // Unique key: (cliente_fatu, compet, contrato, proposta, produto, nf_eletr, parcela)
          await db.insert(totvsFaturamento).values(values)
            .onDuplicateKeyUpdate({
              set: {
                userId: sql`VALUES(user_id)`,
                jobId: sql`VALUES(job_id)`,
                nomeClien: sql`VALUES(nome_clien)`,
                proposta: sql`VALUES(proposta)`,
                condPagto: sql`VALUES(cond_pagto)`,
                descpro: sql`VALUES(descpro)`,
                quant: sql`VALUES(quant)`,
                un: sql`VALUES(un)`,
                valUnit: sql`VALUES(val_unit)`,
                valTotal: sql`VALUES(val_total)`,
                perRateio: sql`VALUES(per_rateio)`,
                qtdRateio: sql`VALUES(qtd_rateio)`,
                rps: sql`VALUES(rps)`,
                emissao: sql`VALUES(emissao)`,
                vencto: sql`VALUES(vencto)`,
                valLiqd: sql`VALUES(val_liqd)`,
                mennota: sql`VALUES(mennota)`,
                dateFrom: sql`VALUES(date_from)`,
                dateTo: sql`VALUES(date_to)`,
                source: sql`VALUES(source)`,
              },
            });
        } catch (batchErr: any) {
          console.error(`[TOTVS] Batch insert failed for ${clientCode}, batch ${i}/${records.length}:`, batchErr?.message);
          throw batchErr;
        }
      }
    }

    // Update ultima_sync_faturamento for the client on successful import
    await db.execute(sql`
      UPDATE clientes SET ultima_sync_faturamento = NOW()
      WHERE codigo_t = ${cleanCode}
    `);

    if (isRetry) {
      // On retry success: don't increment processed_clients, but fix counts
      // (error_count was already incremented on first attempt, now we convert to success)
      await db.execute(sql`
        UPDATE totvs_jobs 
        SET success_count = success_count + 1,
            error_count = GREATEST(error_count - 1, 0),
            total_records = total_records + ${records.length}
        WHERE id = ${jobId} AND user_id = ${userId}
      `);
    } else {
      await db.execute(sql`
        UPDATE totvs_jobs 
        SET processed_clients = processed_clients + 1,
            success_count = success_count + 1,
            total_records = total_records + ${records.length}
        WHERE id = ${jobId} AND user_id = ${userId}
      `);
    }
  }
}

export async function completeJob(userId: number, jobId: string, options?: BillingFinishOptions) {
  const job = await getBillingJob(jobId, userId);
  if (job.resumable || options?.paused || options?.aborted) return finishBillingJob(userId, jobId, options);
  const db = await getDb();
  if (!db) return;
  await db.execute(sql`
    UPDATE totvs_jobs 
    SET status = 'completed', completed_at = NOW()
    WHERE id = ${jobId} AND user_id = ${userId}
  `);
}

// ========== Router ==========

export const totvsRouter = router({
  // Check if current user has access (admin only)
  hasAccess: protectedProcedure.query(({ ctx }) => {
    return { hasAccess: ctx.user?.role === "admin" };
  }),

  monthlyActivityMatrix: protectedProcedure
    .input(z.object({ segment: z.enum(["HUB", "ERP"]) }))
    .query(({ input }) => getFaturamentoActivityMatrix(input.segment)),

  monthlyMrrMatrix: protectedProcedure
    .input(z.object({ segment: z.enum(["HUB", "ERP"]) }))
    .query(({ input }) => getMrrActivityMatrix(input.segment)),

  cancelledClientsReport: protectedProcedure.query(() => getCancelledClientsReport()),

  // ========== Faturamento Tab (main) - All records with filters ==========
  listRecords: protectedProcedure
    .input(z.object({
      page: z.number().default(1),
      pageSize: z.number().default(50),
      search: z.string().optional(),
      produtoFilter: z.string().optional(), // produto from planos table (HUB, ERP, Gobots)
      tipoContratoFilter: z.string().optional(), // tipo_contrato from planos
      descricaoFilter: z.string().optional(), // descricao_produto from planos
      lexosFilter: z.enum(["lexos", "todos"]).default("todos"), // lexos = only records with matching planos entry
      sourceFilter: z.string().optional(), // 'ficha', 'rps', or 'rec_contabil'
      emissaoFrom: z.string().optional(),
      emissaoTo: z.string().optional(),
      vencimentoFrom: z.string().optional(),
      vencimentoTo: z.string().optional(),
      updatedFrom: z.string().optional(),
      updatedTo: z.string().optional(),
      competFrom: z.string().optional(),
      competTo: z.string().optional(),
      inconsistencia: z.enum(['none', 'semCompetencia', 'competAnterior2025']).optional(),
      sortBy: z.enum(['cliente_fatu', 'nome_clien', 'contrato', 'produto', 'descpro', 'quant', 'val_total', 'compet', 'nf_eletr', 'emissao', 'vencto', 'val_liqd', 'updated_at']).default('updated_at'),
      sortDir: z.enum(['asc', 'desc']).default('desc'),
    }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) return { records: [], total: 0, page: 1, pageSize: 50 };

      const conditions: any[] = [];
      // Determine if we need a JOIN with planos
      const needsPlanoJoin = input.lexosFilter === "lexos" || input.produtoFilter || input.tipoContratoFilter || input.descricaoFilter;
      const joinClause = needsPlanoJoin
        ? sql`INNER JOIN planos p ON tf.produto = p.codigo_produto`
        : sql``;

      if (input.produtoFilter) {
        conditions.push(sql`p.produto = ${input.produtoFilter}`);
      }
      if (input.tipoContratoFilter) {
        conditions.push(sql`p.tipo_contrato = ${input.tipoContratoFilter}`);
      }
      if (input.descricaoFilter) {
        conditions.push(sql`p.descricao_produto = ${input.descricaoFilter}`);
      }
      if (input.search) {
        const s = `%${input.search}%`;
        conditions.push(sql`(
          tf.cliente_fatu LIKE ${s} OR 
          tf.nome_clien LIKE ${s} OR 
          tf.nf_eletr LIKE ${s} OR
          EXISTS (SELECT 1 FROM organizacoes o WHERE o.codigo_t = tf.cliente_fatu AND o.organizacao LIKE ${s})
        )`);
      }
      if (input.emissaoFrom) {
        conditions.push(sql`tf.emissao >= ${input.emissaoFrom}`);
      }
      if (input.emissaoTo) {
        conditions.push(sql`tf.emissao <= ${input.emissaoTo}`);
      }
      if (input.vencimentoFrom) {
        conditions.push(sql`tf.vencto >= ${input.vencimentoFrom}`);
      }
      if (input.vencimentoTo) {
        conditions.push(sql`tf.vencto <= ${input.vencimentoTo}`);
      }
      if (input.updatedFrom) {
        conditions.push(sql`tf.updated_at >= ${input.updatedFrom}`);
      }
      if (input.updatedTo) {
        conditions.push(sql`tf.updated_at <= ${input.updatedTo}`);
      }
      if (input.competFrom) {
        // competFrom is YYYY-MM format from input[type=month], compet in DB is MM/YYYY
        const [y, m] = input.competFrom.split('-');
        conditions.push(sql`(SUBSTRING(tf.compet, 4, 4) > ${y} OR (SUBSTRING(tf.compet, 4, 4) = ${y} AND SUBSTRING(tf.compet, 1, 2) >= ${m}))`);
      }
      if (input.competTo) {
        const [y, m] = input.competTo.split('-');
        conditions.push(sql`(SUBSTRING(tf.compet, 4, 4) < ${y} OR (SUBSTRING(tf.compet, 4, 4) = ${y} AND SUBSTRING(tf.compet, 1, 2) <= ${m}))`);
      }
      if (input.sourceFilter) {
        conditions.push(sql`tf.source = ${input.sourceFilter}`);
      }
      if (input.inconsistencia === 'semCompetencia') {
        conditions.push(sql`(tf.compet IS NULL OR tf.compet = '')`);
      } else if (input.inconsistencia === 'competAnterior2025') {
        conditions.push(sql`tf.compet IS NOT NULL AND tf.compet != '' AND CAST(SUBSTRING(tf.compet, 4, 4) AS UNSIGNED) < 2025`);
      }

      const whereClause = conditions.length > 0
        ? sql`WHERE ${sql.join(conditions, sql` AND `)}`
        : sql``;

      // Count
      const countResult = await db.execute(sql`
        SELECT COUNT(*) as total FROM totvs_faturamento tf ${joinClause} ${whereClause}
      `);
      const total = (countResult as any)[0]?.[0]?.total || 0;

      // Totals
      const totalsResult = await db.execute(sql`
        SELECT 
          COALESCE(SUM(CAST(tf.val_total AS DECIMAL(14,2))), 0) as sum_val_total,
          COALESCE(SUM(CAST(tf.val_liqd AS DECIMAL(14,2))), 0) as sum_val_liqd
        FROM totvs_faturamento tf ${joinClause} ${whereClause}
      `);
      const sumValTotal = Number((totalsResult as any)[0]?.[0]?.sum_val_total || 0);
      const sumValLiqd = Number((totalsResult as any)[0]?.[0]?.sum_val_liqd || 0);

      // Records with pagination
      const offset = (input.page - 1) * input.pageSize;
      const paginatedJoin = needsPlanoJoin
        ? sql`INNER JOIN planos p ON tf.produto = p.codigo_produto`
        : sql`LEFT JOIN planos p ON tf.produto = p.codigo_produto`;
      const isDuplicateExpr = buildIsDuplicateSQL('tf');
      const recordsResult = await db.execute(sql`
        SELECT tf.*, p.produto as plano_produto, p.tipo_contrato as plano_tipo_contrato, p.descricao_produto as plano_descricao,
          ${sql.raw(isDuplicateExpr)} as is_duplicate
        FROM totvs_faturamento tf 
        ${paginatedJoin}
        ${conditions.length > 0 ? sql`WHERE ${sql.join(conditions, sql` AND `)}` : sql``}
        ORDER BY ${sql.raw(input.sortBy === 'compet' ? `SUBSTRING(tf.compet, 4, 4) ${input.sortDir}, SUBSTRING(tf.compet, 1, 2) ${input.sortDir}` : `tf.${input.sortBy} ${input.sortDir}`)}, tf.id DESC
        LIMIT ${input.pageSize} OFFSET ${offset}
      `);

      return {
        records: (recordsResult as any)[0] as any[],
        total,
        page: input.page,
        pageSize: input.pageSize,
        sumValTotal,
        sumValLiqd,
      };
    }),

  // Export all filtered records (no pagination limit)
  exportAllRecords: protectedProcedure
    .input(z.object({
      search: z.string().optional(),
      produtoFilter: z.string().optional(),
      tipoContratoFilter: z.string().optional(),
      descricaoFilter: z.string().optional(),
      lexosFilter: z.enum(["lexos", "todos"]).default("todos"),
      emissaoFrom: z.string().optional(),
      emissaoTo: z.string().optional(),
      vencimentoFrom: z.string().optional(),
      vencimentoTo: z.string().optional(),
      updatedFrom: z.string().optional(),
      updatedTo: z.string().optional(),
    }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) return [];

      const conditions: any[] = [];
      const needsPlanoJoin = input.lexosFilter === "lexos" || input.produtoFilter || input.tipoContratoFilter || input.descricaoFilter;
      const joinClause = needsPlanoJoin
        ? sql`INNER JOIN planos p ON tf.produto = p.codigo_produto`
        : sql`LEFT JOIN planos p ON tf.produto = p.codigo_produto`;

      if (input.produtoFilter) {
        conditions.push(sql`p.produto = ${input.produtoFilter}`);
      }
      if (input.tipoContratoFilter) {
        conditions.push(sql`p.tipo_contrato = ${input.tipoContratoFilter}`);
      }
      if (input.descricaoFilter) {
        conditions.push(sql`p.descricao_produto = ${input.descricaoFilter}`);
      }
      if (input.search) {
        const s = `%${input.search}%`;
        conditions.push(sql`(
          tf.cliente_fatu LIKE ${s} OR 
          tf.nome_clien LIKE ${s} OR 
          tf.nf_eletr LIKE ${s} OR
          EXISTS (SELECT 1 FROM organizacoes o WHERE o.codigo_t = tf.cliente_fatu AND o.organizacao LIKE ${s})
        )`);
      }
      if (input.emissaoFrom) {
        conditions.push(sql`tf.emissao >= ${input.emissaoFrom}`);
      }
      if (input.emissaoTo) {
        conditions.push(sql`tf.emissao <= ${input.emissaoTo}`);
      }
      if (input.vencimentoFrom) {
        conditions.push(sql`tf.vencto >= ${input.vencimentoFrom}`);
      }
      if (input.vencimentoTo) {
        conditions.push(sql`tf.vencto <= ${input.vencimentoTo}`);
      }
      if (input.updatedFrom) {
        conditions.push(sql`tf.updated_at >= ${input.updatedFrom}`);
      }
      if (input.updatedTo) {
        conditions.push(sql`tf.updated_at <= ${input.updatedTo}`);
      }

      const whereClause = conditions.length > 0
        ? sql`WHERE ${sql.join(conditions, sql` AND `)}`
        : sql``;

      const result = await db.execute(sql`
        SELECT tf.cliente_fatu, tf.nome_clien, tf.contrato, tf.produto, tf.descpro,
               tf.compet, tf.emissao, tf.vencto, tf.val_total, tf.val_liqd, 
               tf.nf_eletr, tf.updated_at, p.produto as plano_produto, p.tipo_contrato as plano_tipo_contrato
        FROM totvs_faturamento tf 
        ${joinClause}
        ${whereClause}
        ORDER BY tf.updated_at DESC, tf.id DESC
      `);

      return (result as any)[0] as any[];
    }),

  // Get distinct products from planos table for filter dropdown
  distinctProdutos: protectedProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];
    const result = await db.execute(sql`
      SELECT DISTINCT produto FROM planos WHERE produto IS NOT NULL AND produto != '' ORDER BY produto
    `);
    return ((result as any)[0] as any[]).map(r => r.produto as string);
  }),

  // Get distinct tipo_contrato from planos table
  distinctTipoContrato: protectedProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];
    const result = await db.execute(sql`
      SELECT DISTINCT tipo_contrato FROM planos WHERE tipo_contrato IS NOT NULL AND tipo_contrato != '' ORDER BY tipo_contrato
    `);
    return ((result as any)[0] as any[]).map(r => r.tipo_contrato as string);
  }),

  // Get distinct descricao_produto from planos table
  distinctDescricao: protectedProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];
    const result = await db.execute(sql`
      SELECT DISTINCT descricao_produto FROM planos WHERE descricao_produto IS NOT NULL AND descricao_produto != '' ORDER BY descricao_produto
    `);
    return ((result as any)[0] as any[]).map(r => r.descricao_produto as string);
  }),

  // Get distinct competencias from totvs_faturamento
  distinctCompet: protectedProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];
    const result = await db.execute(sql`
      SELECT DISTINCT compet FROM totvs_faturamento WHERE compet IS NOT NULL AND compet != '' ORDER BY SUBSTRING(compet, 4, 4) DESC, SUBSTRING(compet, 1, 2) DESC
    `);
    return ((result as any)[0] as any[]).map(r => r.compet as string);
  }),

  // ========== Client Selection for Import ==========
  
  // Get all client codes from the clientes table
  getAllClientCodes: adminProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];
    const result = await db.execute(sql`
      SELECT codigo_t FROM clientes ORDER BY codigo_t
    `);
    return ((result as any)[0] as any[]).map(r => r.codigo_t as string);
  }),

  // Get clients with contracts signed in the last 30 days
  getRecentContractClients: adminProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];
    const result = await db.execute(sql`
      SELECT DISTINCT c.codigo_t 
      FROM contratos c
      INNER JOIN planos p ON c.codigo_produto = p.codigo_produto
      WHERE c.data_assinatura_item >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
        AND c.status_contrato = 'Ativo'
      ORDER BY c.codigo_t
    `);
    return ((result as any)[0] as any[]).map(r => r.codigo_t as string);
  }),

  // Get clients by product (from planos/contratos)
  getClientsByProduct: adminProcedure
    .input(z.object({ produto: z.string() }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) return [];
      const result = await db.execute(sql`
        SELECT DISTINCT c.codigo_t 
        FROM contratos c
        INNER JOIN planos p ON c.codigo_produto = p.codigo_produto
        WHERE p.produto = ${input.produto}
          AND c.status_contrato = 'Ativo'
        ORDER BY c.codigo_t
      `);
      return ((result as any)[0] as any[]).map(r => r.codigo_t as string);
    }),

  // Get clients whose last faturamento record is older than a given datetime
  getClientsOlderThan: adminProcedure
    .input(z.object({ datetime: z.string() }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) return [];
      // Get all clients that have records, but their most recent updated_at is before the given datetime
      const result = await db.execute(sql`
        SELECT cliente_fatu 
        FROM totvs_faturamento 
        GROUP BY cliente_fatu
        HAVING MAX(updated_at) < ${input.datetime}
        ORDER BY cliente_fatu
      `);
      return ((result as any)[0] as any[]).map(r => r.cliente_fatu as string);
    }),

  // Get available products for the product selector
  getAvailableProducts: adminProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];
    const result = await db.execute(sql`
      SELECT DISTINCT produto FROM planos WHERE produto IS NOT NULL AND produto != '' ORDER BY produto
    `);
    return ((result as any)[0] as any[]).map(r => r.produto as string);
  }),

  // ========== Import Tab - Job Management ==========

  importOverview: adminProcedure.input(z.object({ jobId: z.string() }))
    .query(({ ctx, input }) => getBillingImportOverview(input.jobId, ctx.user.id)),

  prepareResume: adminProcedure.input(z.object({ jobId: z.string(), mode: z.enum(["unfinished", "errors"]).default("unfinished") }))
    .mutation(({ ctx, input }) => prepareBillingResume(ctx.user.id, input.jobId, input.mode)),
  
  // Get job progress (for polling during generation)
  jobProgress: adminProcedure
    .input(z.object({ jobId: z.string() }))
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) return null;

      const [job] = await db
        .select()
        .from(totvsJobs)
        .where(eq(totvsJobs.id, input.jobId));

      if (!job) return null;

      const elapsed = Date.now() - new Date(job.startedAt).getTime();
      const processed = job.processedClients;
      const total = job.totalClients;
      let estimatedRemaining = 0;

      if (processed > 0 && processed < total) {
        const avgTimePerClient = elapsed / processed;
        estimatedRemaining = Math.round(avgTimePerClient * (total - processed));
      }

      const telemetry = await readBillingTelemetry(db, job.id, false);
      const activity = telemetry.activity?.runId === (job.runId || "") ? telemetry.activity : null;
      const latestPause = telemetry.pauseHistory.at(-1);
      return {
        jobId: job.id,
        status: job.status,
        reason: job.pausedReason,
        autoResume: job.status === "paused" && job.pausedReason === "totvs_download_network"
          && latestPause?.source === "totvs_download_network" && latestPause?.autoResume === true,
        lastActivityAt: activity?.updatedAt ?? null,
        lastHeartbeatAt: job.lastHeartbeatAt,
        totalClients: job.totalClients,
        processedClients: job.processedClients,
        successCount: job.successCount,
        errorCount: job.errorCount,
        totalRecords: job.totalRecords,
        estimatedRemainingMs: estimatedRemaining,
        errors: job.errorsJson ? JSON.parse(job.errorsJson) : [],
      };
    }),

  // List all jobs (history) - now shows all admin jobs
  listJobs: adminProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];

    return db
      .select()
      .from(totvsJobs)
      .orderBy(desc(totvsJobs.startedAt))
      .limit(20);
  }),

  // Delete a job and its records
  deleteJob: adminProcedure
    .input(z.object({ jobId: z.string() }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });

      await db.delete(totvsFaturamento).where(eq(totvsFaturamento.jobId, input.jobId));
      await db.delete(totvsJobClients).where(eq(totvsJobClients.jobId, input.jobId));
      await db.delete(totvsJobs).where(eq(totvsJobs.id, input.jobId));

      return { success: true };
    }),

  // Stop a running job
  stopJob: adminProcedure
    .input(z.object({ jobId: z.string() }))
    .mutation(({ input }) => stopBillingJobManually(input.jobId)),

  // Get the latest active (running) job so the frontend can reattach after navigation
  getActiveJob: adminProcedure.query(async () => {
    const db = await getDb();
    if (!db) return null;

    const [job] = await db
      .select()
      .from(totvsJobs)
      .where(eq(totvsJobs.status, "running"))
      .orderBy(desc(totvsJobs.startedAt))
      .limit(1);

    if (!job) return null;

    const elapsed = Date.now() - new Date(job.startedAt).getTime();
    const processed = job.processedClients;
    const total = job.totalClients;
    let estimatedRemaining = 0;

    if (processed > 0 && processed < total) {
      const avgTimePerClient = elapsed / processed;
      estimatedRemaining = Math.round(avgTimePerClient * (total - processed));
    }

    return {
      jobId: job.id,
      status: job.status,
      totalClients: job.totalClients,
      processedClients: job.processedClients,
      successCount: job.successCount,
      errorCount: job.errorCount,
      totalRecords: job.totalRecords,
      estimatedRemainingMs: estimatedRemaining,
      errors: job.errorsJson ? JSON.parse(job.errorsJson) : [],
      dateFrom: job.dateFrom,
      dateTo: job.dateTo,
    };
  }),

  // Get results from a specific job (for viewing after import)
  getResults: adminProcedure
    .input(z.object({ jobId: z.string() }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) return { records: [], total: 0 };

      const records = await db
        .select()
        .from(totvsFaturamento)
        .where(eq(totvsFaturamento.jobId, input.jobId));

      return { records, total: records.length };
    }),
});
