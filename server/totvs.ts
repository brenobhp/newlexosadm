/**
 * TOTVS Ficha de Faturamento — Backend module
 * Handles: session/cookie management, proxy requests, SpreadsheetML parsing, client CRUD
 */
import { protectedProcedure, router } from "./_core/trpc";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { getDb } from "./db";
import { totvsClientes, totvsSessions } from "../drizzle/schema";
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

// ========== SpreadsheetML Parser ==========

interface BillingRecord {
  CLIEN_FATU: string;
  NOME_CLIEN: string;
  CONTRATO: string;
  PROPOSTA: string;
  COND_PAGTO: string;
  PRODUTO: string;
  DESCPRO: string;
  QUANT: string;
  UN: string;
  VAL_UNIT: string;
  VAL_TOTAL: string;
  PER_RATEIO: string;
  QTD_RATEIO: string;
  COMPET: string;
  RPS: string;
  NF_ELETR: string;
  EMISSAO: string;
  VENCTO: string;
  PARCELA: string;
  VAL_LIQD: string;
  MENNOTA: string;
}

function parseSpreadsheetML(xml: string): BillingRecord[] {
  const records: BillingRecord[] = [];

  // Extract all rows
  const rowRegex = /<Row[^>]*>([\s\S]*?)<\/Row>/g;
  const rows: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = rowRegex.exec(xml)) !== null) {
    rows.push(match[1]);
  }

  if (rows.length < 3) return records; // Need at least: title row, header row, 1 data row

  // Parse header row (index 1)
  const headers = parseCells(rows[1]);

  // Parse data rows (index 2+)
  for (let i = 2; i < rows.length; i++) {
    const cells = parseCells(rows[i]);
    if (cells.length === 0) continue;

    const record: any = {};
    for (let j = 0; j < headers.length; j++) {
      record[headers[j]] = cells[j] || "";
    }
    records.push(record as BillingRecord);
  }

  return records;
}

function parseCells(rowContent: string): string[] {
  const cells: string[] = [];
  const cellRegex = /<Cell(?:\s+ss:Index="(\d+)")?[^>]*>(?:<Data[^>]*>([\s\S]*?)<\/Data>)?<\/Cell>/g;
  let cellMatch: RegExpExecArray | null;
  let currentIndex = 0;

  while ((cellMatch = cellRegex.exec(rowContent)) !== null) {
    const explicitIndex = cellMatch[1] ? parseInt(cellMatch[1]) - 1 : currentIndex;
    // Fill gaps with empty strings
    while (cells.length < explicitIndex) {
      cells.push("");
    }
    cells.push(cellMatch[2] || "");
    currentIndex = cells.length;
  }

  return cells;
}

// ========== TOTVS API Proxy Helpers ==========

/**
 * Merge new Set-Cookie values into existing cookie string.
 * Existing cookies with same name are overwritten.
 */
function mergeCookies(existing: string, newParts: string[]): string {
  const cookieMap = new Map<string, string>();
  // Parse existing
  existing.split(/;\s*/).forEach((part) => {
    const eqIdx = part.indexOf("=");
    if (eqIdx > 0) {
      cookieMap.set(part.substring(0, eqIdx).trim(), part.substring(eqIdx + 1));
    }
  });
  // Merge new
  newParts.forEach((part) => {
    const eqIdx = part.indexOf("=");
    if (eqIdx > 0) {
      cookieMap.set(part.substring(0, eqIdx).trim(), part.substring(eqIdx + 1));
    }
  });
  return Array.from(cookieMap.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

async function getTotvsSession(userId: number): Promise<string | null> {
  const db = await getDb();
  if (!db) return null;

  const sessions = await db
    .select()
    .from(totvsSessions)
    .where(and(eq(totvsSessions.userId, userId), eq(totvsSessions.status, "active")))
    .orderBy(sql`${totvsSessions.updatedAt} DESC`)
    .limit(1);

  return sessions[0]?.cookiesJson || null;
}

async function makeTotvsRequest(
  url: string,
  options: {
    method?: "GET" | "POST";
    body?: string;
    contentType?: string;
    cookies: string;
    referer?: string;
  }
): Promise<{ status: number; body: string; setCookies?: string[] }> {
  const headers: Record<string, string> = {
    Cookie: options.cookies,
    "X-Requested-With": "XMLHttpRequest",
    Referer: options.referer || "https://suporte.totvs.com/portal/p/10098/autoatendimento-interno",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    Accept: "*/*",
    "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7",
    Origin: "https://suporte.totvs.com",
  };

  if (options.contentType) {
    headers["Content-Type"] = options.contentType;
  }

  const fetchOptions: RequestInit = {
    method: options.method || "GET",
    headers,
    redirect: "follow",
  };

  if (options.body) {
    fetchOptions.body = options.body;
  }

  const response = await fetch(url, fetchOptions);
  const body = await response.text();
  const setCookies = response.headers.getSetCookie?.() || [];

  return { status: response.status, body, setCookies };
}

// ========== Router ==========

export const totvsRouter = router({
  // Check if current user has access to TOTVS module
  hasAccess: protectedProcedure.query(({ ctx }) => {
    return { hasAccess: ctx.user?.email === ALLOWED_EMAIL };
  }),

  // Get session status
  sessionStatus: totvsProcedure.query(async ({ ctx }) => {
    const cookiesJson = await getTotvsSession(ctx.user!.id);
    if (!cookiesJson) {
      return { connected: false, email: null };
    }
    // If we have cookies stored, consider connected (we'll validate on actual use)
    return { connected: true, email: ctx.user!.email };
  }),

  // Save cookies after login
  saveCookies: totvsProcedure
    .input(z.object({ cookies: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });

      // Deactivate existing sessions
      await db
        .update(totvsSessions)
        .set({ status: "expired" })
        .where(and(eq(totvsSessions.userId, ctx.user!.id), eq(totvsSessions.status, "active")));

      // Insert new session
      await db.insert(totvsSessions).values({
        userId: ctx.user!.id,
        cookiesJson: input.cookies,
        status: "active",
      });

      return { success: true };
    }),

  // Test connection with stored cookies
  testConnection: totvsProcedure.mutation(async ({ ctx }) => {
    const cookiesJson = await getTotvsSession(ctx.user!.id);
    if (!cookiesJson) {
      return { valid: false, message: "Nenhuma sessão salva" };
    }

    try {
      // Try creating a session with a known test code
      const result = await makeTotvsRequest(
        "https://suporte.totvs.com/customer-portal-wdgt-self-service-business/api/rest/cstmenu/createCustomerSession",
        {
          method: "POST",
          body: "customerCode=TDCL01",
          contentType: "application/x-www-form-urlencoded",
          cookies: cookiesJson,
        }
      );

      // If we get "Cliente não localizado" it means the API is responding but cookies may not have proper auth
      // If we get 200 with content:OK, cookies are valid
      // If we get 401/403, session expired
      if (result.status === 401 || result.status === 403) {
        return { valid: false, message: "Sessão expirada (HTTP " + result.status + ")" };
      }

      // Check response body
      try {
        const json = JSON.parse(result.body);
        if (json.content === "OK") {
          return { valid: true, message: "Conexão válida!" };
        }
        if (json.content === "ERROR" && json.message?.message === "Cliente não localizado") {
          // This means the API responded but the user doesn't have access to this specific client
          // However, the session IS valid because the API processed the request
          return { valid: true, message: "Conexão válida! (sessão autenticada)" };
        }
        return { valid: false, message: `Resposta inesperada: ${json.content} - ${json.message?.message || ''}` };
      } catch {
        // Non-JSON response
        if (result.status === 200) {
          return { valid: true, message: "Conexão válida!" };
        }
        return { valid: false, message: `HTTP ${result.status}: ${result.body.substring(0, 100)}` };
      }
    } catch (e: any) {
      return { valid: false, message: e.message || "Erro de conexão" };
    }
  }),

  // Disconnect (expire session)
  disconnect: totvsProcedure.mutation(async ({ ctx }) => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });

    await db
      .update(totvsSessions)
      .set({ status: "expired" })
      .where(and(eq(totvsSessions.userId, ctx.user!.id), eq(totvsSessions.status, "active")));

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

  // ========== Billing Report Generation ==========
  generateReport: totvsProcedure
    .input(
      z.object({
        customerCodes: z.array(z.string()),
        dateFrom: z.string(), // YYYYMMDD
        dateTo: z.string(), // YYYYMMDD
      })
    )
    .mutation(async ({ ctx, input }) => {
      const cookiesJson = await getTotvsSession(ctx.user!.id);
      if (!cookiesJson) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Sessão TOTVS expirada. Reconecte-se.",
        });
      }

      const results: {
        records: BillingRecord[];
        errors: { code: string; error: string }[];
        processed: number;
      } = { records: [], errors: [], processed: 0 };

      for (const code of input.customerCodes) {
        try {
          // 1. Create customer session
          const sessionResult = await makeTotvsRequest(
            "https://suporte.totvs.com/customer-portal-wdgt-self-service-business/api/rest/cstmenu/createCustomerSession",
            {
              method: "POST",
              body: `customerCode=${encodeURIComponent(code)}`,
              contentType: "application/x-www-form-urlencoded",
              cookies: cookiesJson,
            }
          );

          if (sessionResult.status === 401 || sessionResult.status === 403) {
            throw new Error("Sessão expirada");
          }

        // Update cookies if server sent new ones
        let activeCookies = cookiesJson;
        if (sessionResult.setCookies && sessionResult.setCookies.length > 0) {
          const newCookieParts = sessionResult.setCookies.map((sc) => sc.split(";")[0]);
          activeCookies = mergeCookies(activeCookies, newCookieParts);
        }

        // 2. Get billing report
        const reportResult = await makeTotvsRequest(
          `https://suporte.totvs.com/customer-portal-wdgt-self-service-business/api/rest/cst/generateBillingReportPlatDig?ini=${input.dateFrom}&end=${input.dateTo}`,
          {
            method: "GET",
            cookies: activeCookies,
            referer: "https://suporte.totvs.com/portal/p/10098/autoatendimento_nf_ficha-fat",
          }
        );

        if (reportResult.status === 200 && reportResult.body.includes("<Workbook")) {
          const records = parseSpreadsheetML(reportResult.body);
          results.records.push(...records);
        } else if (reportResult.status === 401 || reportResult.status === 403) {
          throw new Error("Sessão expirada");
        } else {
          const snippet = reportResult.body.substring(0, 200);
          results.errors.push({ code, error: `HTTP ${reportResult.status}: ${snippet}` });
        }
        } catch (e: any) {
          if (e.message === "Sessão expirada") {
            // Mark session as expired and stop
            const db = await getDb();
            if (db) {
              await db
                .update(totvsSessions)
                .set({ status: "expired" })
                .where(and(eq(totvsSessions.userId, ctx.user!.id), eq(totvsSessions.status, "active")));
            }
            throw new TRPCError({
              code: "UNAUTHORIZED",
              message: "Sessão TOTVS expirada. Reconecte-se.",
            });
          }
          results.errors.push({ code, error: e.message || "Erro desconhecido" });
        }

        results.processed++;

        // Rate limiting: 800ms between requests
        if (results.processed < input.customerCodes.length) {
          await new Promise((resolve) => setTimeout(resolve, 800));
        }
      }

      return results;
    }),

  // Generate report for a single client (used for streaming progress)
  generateSingle: totvsProcedure
    .input(
      z.object({
        customerCode: z.string(),
        dateFrom: z.string(),
        dateTo: z.string(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const cookiesJson = await getTotvsSession(ctx.user!.id);
      if (!cookiesJson) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Sessão TOTVS expirada. Reconecte-se.",
        });
      }

      try {
        // 1. Create customer session
        console.log(`[TOTVS] createCustomerSession for ${input.customerCode}`);
        const sessionResult = await makeTotvsRequest(
          "https://suporte.totvs.com/customer-portal-wdgt-self-service-business/api/rest/cstmenu/createCustomerSession",
          {
            method: "POST",
            body: `customerCode=${encodeURIComponent(input.customerCode)}`,
            contentType: "application/x-www-form-urlencoded",
            cookies: cookiesJson,
          }
        );
        console.log(`[TOTVS] createCustomerSession response: ${sessionResult.status} - ${sessionResult.body.substring(0, 100)}`);

        if (sessionResult.status === 401 || sessionResult.status === 403) {
          // Mark expired
          const db = await getDb();
          if (db) {
            await db
              .update(totvsSessions)
              .set({ status: "expired" })
              .where(and(eq(totvsSessions.userId, ctx.user!.id), eq(totvsSessions.status, "active")));
          }
          return { success: false, error: "Sessão expirada", expired: true, records: [] };
        }

        // Check if createCustomerSession returned an error
        if (sessionResult.status !== 200) {
          // Parse error message if JSON
          let errMsg = `createCustomerSession HTTP ${sessionResult.status}`;
          try {
            const errJson = JSON.parse(sessionResult.body);
            if (errJson.message?.message) errMsg = errJson.message.message;
            else if (errJson.message) errMsg = typeof errJson.message === 'string' ? errJson.message : JSON.stringify(errJson.message);
            else if (errJson.content) errMsg = `${errJson.content}: ${JSON.stringify(errJson)}`;
          } catch {
            // Not JSON - include raw body snippet
            errMsg += ` - ${sessionResult.body.substring(0, 200)}`;
          }
          return { success: false, error: errMsg, expired: false, records: [] };
        }

        // Verify the session was created successfully (200 but content=ERROR)
        try {
          const sessionJson = JSON.parse(sessionResult.body);
          if (sessionJson.content === "ERROR") {
            let errMsg = "Erro ao criar sess\u00e3o do cliente";
            if (sessionJson.message?.message) errMsg = sessionJson.message.message;
            else if (typeof sessionJson.message === 'string') errMsg = sessionJson.message;
            else if (sessionJson.message) errMsg = JSON.stringify(sessionJson.message);
            console.log(`[TOTVS] createCustomerSession ERROR response: ${JSON.stringify(sessionJson)}`);
            return { success: false, error: errMsg, expired: false, records: [] };
          }
          if (sessionJson.content !== "OK") {
            return { success: false, error: `Resposta inesperada: ${sessionResult.body.substring(0, 200)}`, expired: false, records: [] };
          }
        } catch {
          // Not JSON - check if it's an HTML error page
          if (sessionResult.body.includes("<html") || sessionResult.body.includes("<!DOCTYPE")) {
            return { success: false, error: "Sess\u00e3o expirada (redirecionado para login)", expired: true, records: [] };
          }
        }

        // Update cookies if server sent new ones
        let activeCookies2 = cookiesJson;
        if (sessionResult.setCookies && sessionResult.setCookies.length > 0) {
          const newCookieParts = sessionResult.setCookies.map((sc) => sc.split(";")[0]);
          activeCookies2 = mergeCookies(cookiesJson, newCookieParts);
        }

        // 2. Get billing report
        console.log(`[TOTVS] generateBillingReport for ${input.customerCode} (${input.dateFrom} - ${input.dateTo})`);
        const reportResult = await makeTotvsRequest(
          `https://suporte.totvs.com/customer-portal-wdgt-self-service-business/api/rest/cst/generateBillingReportPlatDig?ini=${input.dateFrom}&end=${input.dateTo}`,
          {
            method: "GET",
            cookies: activeCookies2,
            referer: "https://suporte.totvs.com/portal/p/10098/autoatendimento_nf_ficha-fat",
          }
        );
        console.log(`[TOTVS] generateBillingReport response: ${reportResult.status} - ${reportResult.body.substring(0, 150)}`);

        if (reportResult.status === 200 && reportResult.body.includes("<Workbook")) {
          const records = parseSpreadsheetML(reportResult.body);
          return { success: true, records, error: null, expired: false };
        } else if (reportResult.status === 401 || reportResult.status === 403) {
          const db = await getDb();
          if (db) {
            await db
              .update(totvsSessions)
              .set({ status: "expired" })
              .where(and(eq(totvsSessions.userId, ctx.user!.id), eq(totvsSessions.status, "active")));
          }
          return { success: false, error: "Sessão expirada", expired: true, records: [] };
        } else {
          const snippet = reportResult.body.substring(0, 200);
          return { success: false, error: `HTTP ${reportResult.status}: ${snippet}`, expired: false, records: [] };
        }
      } catch (e: any) {
        return { success: false, error: e.message || "Erro desconhecido", expired: false, records: [] };
      }
    }),
});
