/**
 * TOTVS Ficha de Faturamento — Backend module (v3 - DB persistence + progress)
 * 
 * Architecture: The Chrome extension makes TOTVS API calls directly (using
 * credentials:include which sends HttpOnly cookies automatically), parses the
 * SpreadsheetML response, and sends the parsed results here for storage/display.
 * 
 * This module handles:
 * - Client list CRUD (which TOTVS customer codes to generate for)
 * - Receiving and storing parsed billing results from the extension into DB
 * - Job progress tracking (current/total/estimated time)
 * - Serving stored results from the database
 */
import { protectedProcedure, router } from "./_core/trpc";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { getDb } from "./db";
import { totvsClientes, totvsFaturamento, totvsJobs } from "../drizzle/schema";
import { eq, and, sql, desc } from "drizzle-orm";

// Allowed user email for this module
const ALLOWED_EMAIL = "breno.pinheiro@totvs.com.br";

// Procedure that restricts access to specific user
const totvsProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user?.email !== ALLOWED_EMAIL) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Acesso restrito" });
  }
  return next({ ctx });
});

// ========== Helper: Clean customer code (remove .00 suffix) ==========
function cleanCustomerCode(code: string): string {
  if (!code) return code;
  // Remove trailing .00, .0, etc. (e.g., "TDCL01.00" -> "TDCL01")
  return code.replace(/\.0+$/, "");
}

// ========== Job management (called from REST endpoints) ==========

export async function createJob(userId: number, jobId: string, totalClients: number, dateFrom: string, dateTo: string) {
  const db = await getDb();
  if (!db) return;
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
  dateTo: string
) {
  const db = await getDb();
  if (!db) return;

  const cleanCode = cleanCustomerCode(clientCode);

  if (error) {
    // Update job progress with error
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
  } else {
    // Upsert records into totvs_faturamento
    // Key: (cliente_fatu, compet, contrato, produto)
    // On duplicate: update all other fields
    if (records.length > 0) {
      const BATCH_SIZE = 100;
      for (let i = 0; i < records.length; i += BATCH_SIZE) {
        const batch = records.slice(i, i + BATCH_SIZE);
        const values = batch.map((r) => ({
          userId,
          jobId,
          clienteFatu: cleanCustomerCode(r.CLIEN_FATU || r.clienteFatu || clientCode),
          nomeClien: r.NOME_CLIEN || r.nomeClien || null,
          contrato: r.CONTRATO || r.contrato || null,
          proposta: r.PROPOSTA || r.proposta || null,
          condPagto: r.COND_PAGTO || r.condPagto || null,
          produto: r.PRODUTO || r.produto || null,
          descpro: r.DESCPRO || r.descpro || null,
          quant: r.QUANT || r.quant || null,
          un: r.UN || r.un || null,
          valUnit: r.VAL_UNIT || r.valUnit || null,
          valTotal: r.VAL_TOTAL || r.valTotal || null,
          perRateio: r.PER_RATEIO || r.perRateio || null,
          qtdRateio: r.QTD_RATEIO || r.qtdRateio || null,
          compet: r.COMPET || r.compet || null,
          rps: r.RPS || r.rps || null,
          nfEletr: r.NF_ELETR || r.nfEletr || null,
          emissao: r.EMISSAO || r.emissao || null,
          vencto: r.VENCTO || r.vencto || null,
          parcela: r.PARCELA || r.parcela || null,
          valLiqd: r.VAL_LIQD || r.valLiqd || null,
          mennota: r.MENNOTA || r.mennota || null,
          dateFrom,
          dateTo,
        }));

        await db.insert(totvsFaturamento).values(values).onDuplicateKeyUpdate({
          set: {
            jobId: sql`VALUES(job_id)`,
            userId: sql`VALUES(user_id)`,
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
            nfEletr: sql`VALUES(nf_eletr)`,
            emissao: sql`VALUES(emissao)`,
            vencto: sql`VALUES(vencto)`,
            parcela: sql`VALUES(parcela)`,
            valLiqd: sql`VALUES(val_liqd)`,
            mennota: sql`VALUES(mennota)`,
            dateFrom: sql`VALUES(date_from)`,
            dateTo: sql`VALUES(date_to)`,
          },
        });
      }
    }

    // Update job progress with success
    await db.execute(sql`
      UPDATE totvs_jobs 
      SET processed_clients = processed_clients + 1,
          success_count = success_count + 1,
          total_records = total_records + ${records.length}
      WHERE id = ${jobId} AND user_id = ${userId}
    `);
  }
}

export async function completeJob(userId: number, jobId: string) {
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
  // Check if current user has access to TOTVS module
  hasAccess: protectedProcedure.query(({ ctx }) => {
    return { hasAccess: ctx.user?.email === ALLOWED_EMAIL };
  }),

  // Get extension connection status
  extensionStatus: totvsProcedure.query(({ ctx }) => {
    return { moduleEnabled: true };
  }),

  // Get job progress (for polling during generation)
  jobProgress: totvsProcedure
    .input(z.object({ jobId: z.string() }))
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) return null;

      const [job] = await db
        .select()
        .from(totvsJobs)
        .where(and(eq(totvsJobs.id, input.jobId), eq(totvsJobs.userId, ctx.user!.id)));

      if (!job) return null;

      // Calculate estimated time remaining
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
      };
    }),

  // Get the latest job for the user
  latestJob: totvsProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) return null;

    const [job] = await db
      .select()
      .from(totvsJobs)
      .where(eq(totvsJobs.userId, ctx.user!.id))
      .orderBy(desc(totvsJobs.startedAt))
      .limit(1);

    return job || null;
  }),

  // Get results from a specific job
  getResults: totvsProcedure
    .input(z.object({ jobId: z.string() }))
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) return { records: [], total: 0 };

      const records = await db
        .select()
        .from(totvsFaturamento)
        .where(and(
          eq(totvsFaturamento.userId, ctx.user!.id),
          eq(totvsFaturamento.jobId, input.jobId)
        ));

      return { records, total: records.length };
    }),

  // List all jobs for the user (history)
  listJobs: totvsProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) return [];

    return db
      .select()
      .from(totvsJobs)
      .where(eq(totvsJobs.userId, ctx.user!.id))
      .orderBy(desc(totvsJobs.startedAt))
      .limit(20);
  }),

  // Delete a job and its records
  deleteJob: totvsProcedure
    .input(z.object({ jobId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });

      await db.delete(totvsFaturamento).where(and(
        eq(totvsFaturamento.userId, ctx.user!.id),
        eq(totvsFaturamento.jobId, input.jobId)
      ));
      await db.delete(totvsJobs).where(and(
        eq(totvsJobs.id, input.jobId),
        eq(totvsJobs.userId, ctx.user!.id)
      ));

      return { success: true };
    }),

  // ========== Client Management ==========
  clientes: router({
    list: totvsProcedure.query(async ({ ctx }) => {
      const db = await getDb();
      if (!db) return [];

      return db
        .select()
        .from(totvsClientes)
        .where(eq(totvsClientes.userId, ctx.user!.id))
        .orderBy(totvsClientes.customerCode);
    }),

    add: totvsProcedure
      .input(z.object({ codes: z.array(z.string().min(1)) }))
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });

        const uniqueCodes = Array.from(new Set(input.codes.map((c) => c.trim().toUpperCase()).filter(Boolean)));
        let inserted = 0;

        // Batch insert with IGNORE for duplicates
        const BATCH_SIZE = 100;
        for (let i = 0; i < uniqueCodes.length; i += BATCH_SIZE) {
          const batch = uniqueCodes.slice(i, i + BATCH_SIZE);
          const values = batch.map((code) => ({
            userId: ctx.user!.id,
            customerCode: code,
          }));

          try {
            const valuesSql = values.map(
              (v) => sql`(${v.userId}, ${v.customerCode}, NOW())`
            );
            const result = await db.execute(sql`
              INSERT IGNORE INTO totvs_clientes (user_id, customer_code, created_at)
              VALUES ${sql.join(valuesSql, sql`, `)}
            `);
            inserted += (result as any)[0]?.affectedRows || 0;
          } catch (e) {
            // ignore duplicate errors
          }
        }

        return { inserted, total: uniqueCodes.length };
      }),

    remove: totvsProcedure
      .input(z.object({ ids: z.array(z.number()) }))
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });

        if (input.ids.length === 0) return { removed: 0 };

        await db.execute(sql`
          DELETE FROM totvs_clientes
          WHERE user_id = ${ctx.user!.id}
          AND id IN (${sql.join(input.ids.map((id) => sql`${id}`), sql`, `)})
        `);

        return { removed: input.ids.length };
      }),

    removeAll: totvsProcedure.mutation(async ({ ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });

      await db.delete(totvsClientes).where(eq(totvsClientes.userId, ctx.user!.id));
      return { success: true };
    }),
  }),
});
