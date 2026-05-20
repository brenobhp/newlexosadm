/**
 * TOTVS Ficha de Faturamento — Backend module (Redesigned)
 * 
 * Architecture: The Chrome extension makes TOTVS API calls directly (using
 * credentials:include which sends HttpOnly cookies automatically), parses the
 * SpreadsheetML response, and sends the parsed results to this backend via REST.
 * 
 * This module handles:
 * - Client list CRUD (which TOTVS customer codes to generate for)
 * - Receiving and storing parsed billing results from the extension
 * - Serving stored results to the frontend
 */
import { protectedProcedure, router } from "./_core/trpc";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { getDb } from "./db";
import { totvsClientes } from "../drizzle/schema";
import { eq, and, sql } from "drizzle-orm";

// Allowed user email for this module
const ALLOWED_EMAIL = "breno.pinheiro@totvs.com.br";

// Procedure that restricts access to specific user
const totvsProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user?.email !== ALLOWED_EMAIL) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Acesso restrito" });
  }
  return next({ ctx });
});

// ========== In-memory results store ==========
// Results are stored in memory per user session (they're transient — generated on demand)
interface StoredResults {
  records: Record<string, any>[];
  errors: { code: string; error: string }[];
  dateFrom: string;
  dateTo: string;
  generatedAt: number;
}

const resultsStore = new Map<number, StoredResults>();

// Public function to store results from the REST endpoint
export function storeExtensionResults(userId: number, data: StoredResults) {
  resultsStore.set(userId, data);
}

// Public function to append results incrementally (extension sends per-client)
export function appendExtensionResults(
  userId: number,
  clientCode: string,
  records: Record<string, any>[],
  error: string | null,
  dateFrom: string,
  dateTo: string
) {
  let existing = resultsStore.get(userId);
  if (!existing) {
    existing = { records: [], errors: [], dateFrom, dateTo, generatedAt: Date.now() };
    resultsStore.set(userId, existing);
  }
  if (error) {
    existing.errors.push({ code: clientCode, error });
  } else {
    existing.records.push(...records);
  }
  existing.generatedAt = Date.now();
}

// Clear results for a user
export function clearExtensionResults(userId: number) {
  resultsStore.delete(userId);
}

// ========== Router ==========

export const totvsRouter = router({
  // Check if current user has access to TOTVS module
  hasAccess: protectedProcedure.query(({ ctx }) => {
    return { hasAccess: ctx.user?.email === ALLOWED_EMAIL };
  }),

  // Get extension connection status (checks if extension has been configured)
  extensionStatus: totvsProcedure.query(({ ctx }) => {
    // The extension is considered "connected" if it has a valid token
    // This is checked client-side via postMessage to the extension
    // Here we just confirm the module is accessible
    return { moduleEnabled: true };
  }),

  // Get stored results from the last extension generation
  getResults: totvsProcedure.query(({ ctx }) => {
    const stored = resultsStore.get(ctx.user!.id);
    if (!stored) {
      return { hasResults: false, records: [], errors: [], dateFrom: "", dateTo: "", generatedAt: 0 };
    }
    return { hasResults: true, ...stored };
  }),

  // Clear stored results
  clearResults: totvsProcedure.mutation(({ ctx }) => {
    clearExtensionResults(ctx.user!.id);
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
