import { z } from "zod";
import { normalizeClientCode, sanitizeClientCodes } from "../shared/clientCode";
import { adminProcedure, protectedProcedure, router } from "./_core/trpc";
import { getDb } from "./db";
import { contratos } from "../drizzle/schema";
import { sql } from "drizzle-orm";
import { upsertContratos, upsertCategoriasOrganizacao, getCategoriasTopByTenant, getDistribuicaoCategoriasPrincipais } from "./db";

// ─── Job table for contratos import ───
// We reuse a simple pattern: create job → receive results in batches → complete job
// Jobs are stored in a dedicated table `contratos_jobs`

export const contratosRouter = router({
  // ─── List contratos with pagination and filters ───
  listContratos: protectedProcedure
    .input(
      z.object({
        page: z.number().default(1),
        pageSize: z.number().default(50),
        search: z.string().optional(),
        produto: z.string().optional(),
        tipoContrato: z.string().optional(),
        statusContrato: z.string().optional(),
        updatedAfter: z.string().optional(),
        updatedBefore: z.string().optional(),
      })
    )
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database not available");

      const { page, pageSize, search, produto, tipoContrato, statusContrato, updatedAfter, updatedBefore } = input;
      const offset = (page - 1) * pageSize;

      const conditions: any[] = [];

      if (search) {
        const s = `%${search}%`;
        conditions.push(sql`(c.codigo_t LIKE ${s} OR c.numero_contrato LIKE ${s} OR c.descricao_produto LIKE ${s} OR cl.nome LIKE ${s} OR o.organizacao LIKE ${s})`);
      }

      if (produto) {
        conditions.push(sql`p.produto = ${produto}`);
      }

      if (tipoContrato) {
        conditions.push(sql`p.tipo_contrato = ${tipoContrato}`);
      }

      if (statusContrato) {
        conditions.push(sql`c.status_contrato = ${statusContrato}`);
      }

      if (updatedAfter) {
        conditions.push(sql`c.updated_at >= ${updatedAfter}`);
      }

      if (updatedBefore) {
        conditions.push(sql`c.updated_at <= ${updatedBefore}`);
      }

      const whereClause = conditions.length > 0
        ? sql`WHERE ${sql.join(conditions, sql` AND `)}`
        : sql``;

      const countResult = await db.execute(sql`
        SELECT COUNT(*) as total
        FROM contratos c
        LEFT JOIN clientes cl ON cl.codigo_t = c.codigo_t
        LEFT JOIN organizacoes o ON o.codigo_t = c.codigo_t
        LEFT JOIN planos p ON p.codigo_produto = c.codigo_produto
        ${whereClause}
      `);
      const total = (countResult as any)[0]?.[0]?.total || 0;

      const recordsResult = await db.execute(sql`
        SELECT 
          c.id, c.codigo_t, c.numero_contrato, c.codigo_agrupador, c.agrupador,
          c.data_assinatura_item, c.centro_custo, c.codigo_produto, c.descricao_produto,
          c.descricao_grupo_produto, c.numero_proposta, c.quantidade_item, c.valor_unitario,
          c.valor_total_bruto, c.valor_total_contrato, c.status_contrato, c.data_situacao, c.data_cancelamento,
          c.periodo_aviso_previo, c.inicio_aviso_previo, c.fim_aviso_previo,
          c.item, c.updated_at,
          cl.nome AS cliente_nome,
          o.organizacao AS org_nome,
          p.tipo_contrato AS plano_tipo_contrato,
          p.produto AS plano_produto
        FROM contratos c
        LEFT JOIN clientes cl ON cl.codigo_t = c.codigo_t
        LEFT JOIN organizacoes o ON o.codigo_t = c.codigo_t
        LEFT JOIN planos p ON p.codigo_produto = c.codigo_produto
        ${whereClause}
        ORDER BY c.updated_at DESC
        LIMIT ${pageSize} OFFSET ${offset}
      `);

      return { rows: (recordsResult as any)[0] as any[], total, page, pageSize };
    }),

  // ─── Export all contratos (no pagination) ───
  exportAllContratos: protectedProcedure
    .input(
      z.object({
        search: z.string().optional(),
        produto: z.string().optional(),
        tipoContrato: z.string().optional(),
        statusContrato: z.string().optional(),
        updatedAfter: z.string().optional(),
        updatedBefore: z.string().optional(),
      })
    )
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database not available");

      const { search, produto, tipoContrato, statusContrato, updatedAfter, updatedBefore } = input;

      const conditions: any[] = [];

      if (search) {
        const s = `%${search}%`;
        conditions.push(sql`(c.codigo_t LIKE ${s} OR c.numero_contrato LIKE ${s} OR c.descricao_produto LIKE ${s} OR cl.nome LIKE ${s} OR o.organizacao LIKE ${s})`);
      }

      if (produto) {
        conditions.push(sql`p.produto = ${produto}`);
      }

      if (tipoContrato) {
        conditions.push(sql`p.tipo_contrato = ${tipoContrato}`);
      }

      if (statusContrato) {
        conditions.push(sql`c.status_contrato = ${statusContrato}`);
      }

      if (updatedAfter) {
        conditions.push(sql`c.updated_at >= ${updatedAfter}`);
      }

      if (updatedBefore) {
        conditions.push(sql`c.updated_at <= ${updatedBefore}`);
      }

      const whereClause = conditions.length > 0
        ? sql`WHERE ${sql.join(conditions, sql` AND `)}`
        : sql``;

      const result = await db.execute(sql`
        SELECT 
          c.codigo_t, c.numero_contrato, c.codigo_agrupador, c.agrupador,
          c.data_assinatura_item, c.centro_custo, c.codigo_produto, c.descricao_produto,
          c.descricao_grupo_produto, c.numero_proposta, c.quantidade_item, c.valor_unitario,
          c.valor_total_bruto, c.valor_total_contrato, c.status_contrato, c.data_situacao, c.data_cancelamento,
          c.periodo_aviso_previo, c.inicio_aviso_previo, c.fim_aviso_previo,
          c.item, c.updated_at,
          cl.nome AS cliente_nome,
          o.organizacao AS org_nome,
          p.tipo_contrato AS plano_tipo_contrato,
          p.produto AS plano_produto
        FROM contratos c
        LEFT JOIN clientes cl ON cl.codigo_t = c.codigo_t
        LEFT JOIN organizacoes o ON o.codigo_t = c.codigo_t
        LEFT JOIN planos p ON p.codigo_produto = c.codigo_produto
        ${whereClause}
        ORDER BY c.updated_at DESC
      `);

      return { rows: (result as any)[0] as any[] };
    }),

  // ─── Distinct values for filters ───
  distinctProdutos: protectedProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];
    const result = await db.execute(sql`SELECT DISTINCT p.produto FROM planos p WHERE p.produto IS NOT NULL AND p.produto != '' ORDER BY p.produto`);
    return ((result as any)[0] as any[]).map((r: any) => r.produto);
  }),

  distinctTipoContrato: protectedProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];
    const result = await db.execute(sql`SELECT DISTINCT p.tipo_contrato FROM planos p WHERE p.tipo_contrato IS NOT NULL AND p.tipo_contrato != '' ORDER BY p.tipo_contrato`);
    return ((result as any)[0] as any[]).map((r: any) => r.tipo_contrato);
  }),

  distinctStatus: protectedProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];
    const result = await db.execute(sql`SELECT DISTINCT status_contrato FROM contratos WHERE status_contrato IS NOT NULL AND status_contrato != '' ORDER BY status_contrato`);
    return ((result as any)[0] as any[]).map((r: any) => r.status_contrato);
  }),

  // ─── Client selection for import tab ───
  getAllClientCodes: adminProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];
    const result = await db.execute(sql`SELECT codigo_t FROM clientes ORDER BY codigo_t`);
    return sanitizeClientCodes(((result as any)[0] as any[]).map((r: any) => r.codigo_t));
  }),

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
    return sanitizeClientCodes(((result as any)[0] as any[]).map((r: any) => r.codigo_t));
  }),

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
      return sanitizeClientCodes(((result as any)[0] as any[]).map((r: any) => r.codigo_t));
    }),

  getClientsOlderThan: adminProcedure
    .input(z.object({ datetime: z.string() }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) return [];
      const result = await db.execute(sql`
        SELECT codigo_t 
        FROM contratos 
        GROUP BY codigo_t
        HAVING MAX(updated_at) < ${input.datetime}
        ORDER BY codigo_t
      `);
      return sanitizeClientCodes(((result as any)[0] as any[]).map((r: any) => r.codigo_t));
    }),

  getAvailableProducts: adminProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];
    const result = await db.execute(sql`SELECT DISTINCT produto FROM planos WHERE produto IS NOT NULL AND produto != '' ORDER BY produto`);
    return ((result as any)[0] as any[]).map((r: any) => r.produto as string);
  }),

  // ─── Import job lifecycle ───
  createContratosJob: adminProcedure
    .input(
      z.object({
        totalClients: z.number(),
        clientCodes: z.array(z.string()).transform(sanitizeClientCodes).refine(codes => codes.length > 0, "Nenhum Código T válido selecionado"),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new Error("Database not available");

      const jobId = `cjob_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      await db.execute(sql`
        INSERT INTO contratos_jobs (job_id, status, total_clients, client_codes_json, started_at, user_id)
        VALUES (${jobId}, 'running', ${input.clientCodes.length}, ${JSON.stringify(input.clientCodes)}, NOW(), ${ctx.user.id})
      `);

      return { jobId };
    }),

  appendContratosResults: adminProcedure
    .input(
      z.object({
        jobId: z.string(),
        clientCode: z.string().transform(normalizeClientCode).refine(code => !!code, "Código T inválido"),
        records: z.array(z.any()).optional(),
        error: z.string().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database not available");

      const { jobId, clientCode, records, error } = input;

      if (error) {
        await db.execute(sql`
          UPDATE contratos_jobs 
          SET error_count = error_count + 1,
              processed_clients = processed_clients + 1,
              errors_json = JSON_ARRAY_APPEND(COALESCE(errors_json, '[]'), '$', JSON_OBJECT('code', ${clientCode}, 'error', ${error}))
          WHERE job_id = ${jobId}
        `);
        return { success: true, saved: 0 };
      }

      if (records && records.length > 0) {
        const mapped = records.map((r: any) => ({
          codigo_t: normalizeClientCode(r.codigoCadastroCliente) || clientCode,
          numero_contrato: r.numeroContrato || "",
          codigo_agrupador: r.codigoAgrupador || null,
          agrupador: r.agrupador || null,
          data_assinatura_item: r.dataAssinaturaItem || null,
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
          item: r.item || null,
        }));

        const result = await upsertContratos(mapped);

        // Update ultima_sync_contratos for the client on successful import
        await db.execute(sql`
          UPDATE clientes SET ultima_sync_contratos = NOW()
          WHERE codigo_t = ${clientCode}
        `);

        await db.execute(sql`
          UPDATE contratos_jobs 
          SET success_count = success_count + 1,
              processed_clients = processed_clients + 1,
              total_records = total_records + ${result.inserted + result.updated}
          WHERE job_id = ${jobId}
        `);

        return { success: true, saved: result.inserted + result.updated };
      }

      // No records, no error — client had no contracts. Still update sync date.
      await db.execute(sql`
        UPDATE clientes SET ultima_sync_contratos = NOW()
        WHERE codigo_t = ${clientCode}
      `);

      await db.execute(sql`
        UPDATE contratos_jobs 
        SET success_count = success_count + 1,
            processed_clients = processed_clients + 1
        WHERE job_id = ${jobId}
      `);

      return { success: true, saved: 0 };
    }),

  completeContratosJob: adminProcedure
    .input(z.object({ jobId: z.string() }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database not available");

      await db.execute(sql`
        UPDATE contratos_jobs SET status = 'completed', completed_at = NOW() WHERE job_id = ${input.jobId}
      `);

      return { success: true };
    }),

  stopContratosJob: adminProcedure
    .input(z.object({ jobId: z.string() }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database not available");

      await db.execute(sql`
        UPDATE contratos_jobs SET status = 'stopped', completed_at = NOW() WHERE job_id = ${input.jobId}
      `);

      return { success: true };
    }),

  // ─── Job progress and history ───
  contratosJobProgress: adminProcedure
    .input(z.object({ jobId: z.string() }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database not available");

      const result = await db.execute(sql`
        SELECT job_id, status, total_clients, processed_clients, success_count, error_count, total_records, errors_json, started_at, completed_at
        FROM contratos_jobs WHERE job_id = ${input.jobId}
      `);

      const row = ((result as any)[0] as any[])[0] || null;
      if (row && row.errors_json && typeof row.errors_json === 'string') {
        try { row.errors_json = JSON.parse(row.errors_json); } catch { /* keep as-is */ }
      }
      return row;
    }),

  listContratosJobs: adminProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];

    const result = await db.execute(sql`
      SELECT job_id, status, total_clients, processed_clients, success_count, error_count, total_records, started_at, completed_at
      FROM contratos_jobs ORDER BY started_at DESC LIMIT 20
    `);

    return (result as any)[0] as any[];
  }),

  getActiveContratosJob: adminProcedure.query(async () => {
    const db = await getDb();
    if (!db) return null;

    const result = await db.execute(sql`
      SELECT job_id, status, total_clients, processed_clients, success_count, error_count, total_records, started_at
      FROM contratos_jobs WHERE status = 'running' ORDER BY started_at DESC LIMIT 1
    `);

    return (((result as any)[0] as any[])[0]) || null;
  }),

  deleteContratosJob: adminProcedure
    .input(z.object({ jobId: z.string() }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database not available");

      await db.execute(sql`DELETE FROM contratos_jobs WHERE job_id = ${input.jobId}`);
      return { success: true };
    }),

  // ─── Clientes Jobs (import clientes from Empodera) ───
  clientesJobProgress: adminProcedure
    .input(z.object({ jobId: z.string() }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database not available");

      const result = await db.execute(sql`
        SELECT job_id, status, total_clients, processed_clients, success_count, error_count, total_records, errors_json, started_at, completed_at
        FROM clientes_jobs WHERE job_id = ${input.jobId}
      `);

      const row = ((result as any)[0] as any[])[0] || null;
      if (row && row.errors_json && typeof row.errors_json === 'string') {
        try { row.errors_json = JSON.parse(row.errors_json); } catch { /* keep as-is */ }
      }
      return row;
    }),

  listClientesJobs: adminProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];

    const result = await db.execute(sql`
      SELECT job_id, status, total_clients, processed_clients, success_count, error_count, total_records, started_at, completed_at
      FROM clientes_jobs ORDER BY started_at DESC LIMIT 20
    `);

    return (result as any)[0] as any[];
  }),

  getActiveClientesJob: adminProcedure.query(async () => {
    const db = await getDb();
    if (!db) return null;

    const result = await db.execute(sql`
      SELECT job_id, status, total_clients, processed_clients, success_count, error_count, total_records, started_at
      FROM clientes_jobs WHERE status = 'running' ORDER BY started_at DESC LIMIT 1
    `);

    return (((result as any)[0] as any[])[0]) || null;
  }),

  stopClientesJob: adminProcedure
    .input(z.object({ jobId: z.string() }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database not available");

      await db.execute(sql`
        UPDATE clientes_jobs SET status = 'stopped', completed_at = NOW() WHERE job_id = ${input.jobId}
      `);

      return { success: true };
    }),

  deleteClientesJob: adminProcedure
    .input(z.object({ jobId: z.string() }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database not available");

      await db.execute(sql`DELETE FROM clientes_jobs WHERE job_id = ${input.jobId}`);
      return { success: true };
    }),

  // ─── Importação de Categorias ───
  importCategorias: adminProcedure
    .input(z.object({
      rows: z.array(z.object({
        tenantId: z.number(),
        categoriaRaiz: z.string(),
        vendas: z.number(),
        percentualVendas: z.number(),
      })),
    }))
    .mutation(async ({ input }) => {
      return await upsertCategoriasOrganizacao(input.rows);
    }),

  getCategoriasTop: protectedProcedure
    .input(z.object({ tenantId: z.number(), limit: z.number().optional() }))
    .query(async ({ input }) => {
      return await getCategoriasTopByTenant(input.tenantId, input.limit || 3);
    }),

  distribuicaoCategorias: protectedProcedure.query(async () => {
    return await getDistribuicaoCategoriasPrincipais();
  }),
});
