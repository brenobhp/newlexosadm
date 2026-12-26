import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, protectedProcedure, router } from "./_core/trpc";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  getClientesList,
  getClienteDetail,
  upsertClientes,
  upsertPlanos,
  upsertContratos,
  upsertReceitaContabil,
  upsertOrganizacoes,
  getAllAgrupadores,
  createAgrupador,
  updateAgrupador,
  deleteAgrupador,
  getAllOrganizacoes,
  createOrganizacao,
  updateOrganizacao,
  deleteOrganizacao,
  getAllUsers,
  updateUserRole,
  createUser,
  deleteUser,
  getAllPlanos,
  updatePlano,
  deletePlano,
  getInconsistencyCounts,
  getClientesWithInconsistency,
  getDistinctProdutos,
  getDistinctTiposContrato,
  getDistinctAgrupadores,
  getMRRByProduto,
  getMRRByAgrupador,
  getUnregisteredProducts,
  getReceitaMensal,
  getMRRMensal,
  getMRRMovements,
  getMRRMovementDetail,
  getDistinctPlanos,
  createPlano,
  getMRRByPlano,
  getClientesExport,
  upsertGmvHub,
  getGmvHubData,
  upsertPedidosHub,
  getPedidosHubData,
  getOrganizacoesHub,
  getOrganizacoesHubInconsistencies,
  getOrganizacaoHubDetail,
  getGmvDistribution,
  upsertErpIntegracoes,
  getDistinctErps,
  getErpsByTenantMap,
  getDistinctFatMonths,
  getFaturamentoPorProdutoMensal,
  getReceitaContabilList,
  getImpostos,
  getImpostosAtivos,
  getSomaAliquotas,
  createImposto,
  updateImposto,
  deleteImposto,
  getExcecoesCompetencia,
  createExcecaoCompetencia,
  deleteExcecaoCompetencia,
  getTestTenants,
  addTestTenant,
  removeTestTenant,
  registerFaturamentoFromReceita,
  upsertTenantUsage,
  getTenantUsageHistory,
  getTenantUsageHistoryByTenant,
  getHubDecilAnalytics,
  getPedidosByPlataforma,
  getGmvByPlataforma,
  getGmvTotalByCanal,
  getGmvByCanalTimeline,
  getClientesAtivosByCanal,
  getClientesAtivosHubPorMes,
  getVariacaoAtivosHubMensal,
  getStatusAtualizacaoCounts,
  getTenantsSemOrganizacao,
  getUltimasImportacoes,
  getClientesHubSemOrganizacao,
  getClientesErpSemOrganizacao,
  getProdutosNaoCadastradosLexosMkpt,
  upsertCategoriasOrganizacao,
  getDistribuicaoCategoriasPrincipais,
  getCategoriasTopByTenant,
  upsertVendasDiarias,
  getVendasDiariasStats,
  deleteVendasDiariasMes,
  getGmvTotalByCanalVendas,
  getGmvByCanalTimelineVendas,
  getClientesAtivosByCanalVendas,
  getPedidosByPlataformaVendas,
  getGmvByPlataformaVendas,
  getUltimoMesVendas,
  getGmvMensalSegmentado,
  getGmvOrganizacoesMensal,
  getGmvByMarketplace,
  getPedidosPorMesHub,
  createImportJob,
  getImportJob,
  getActiveImportJob,
  getLatestImportJob,
  getContatosByCodigoT,
  getContatosByOrganizacao,
  createContato,
  updateContato,
  deleteContato,
  upsertContatosBatch,
  getEmailsByOrganizacao,
  getAllEmailsByOrganizacaoMap,
  getAllEmailsByCodigoTMap,
  getAllExternalContactsByOrganizacaoMap,
  getUnidadesVenda,
  getContatosInternosByCodigoT,
  getContatosInternosByUnidade,
  getAllContatosInternos,
  getCompetenciasPublicacaoStatus,
  setCompetenciaPublicacao,
  isRequestedCompetenceReleased,
} from "./db";
import {
  getErpsAtivosPorMesAligned,
  getMrrWaterfallDataAligned,
  getMrrWaterfallDrillDownAligned,
  getOrgsAtivasPorMesReceitaFatAligned,
  getMonthlyMrrChurnAligned,
  invalidateAnalyticsMatricesCache,
} from "./analyticsActivity";
import { getMonthlyHubCancellationRequests } from "./hubCancellationRequests";
import { getHubGmvRangeRevenueChurn, getHubPlanChurn } from "./hubPlanChurn";
import { startImportJob, abortImportJob, isJobActive, initJobChunks, addJobChunk, finalizeJobChunks } from "./importWorker";
import { totvsRouter } from "./totvs";
import { contratosRouter } from "./contratos";
import { integrationKeysRouter } from "./integrationKeysRouter";
import { orderPackagesRouter } from "./orderPackagesRouter";
import { excessOrdersRouter } from "./excessOrdersRouter";
import { orderConsumptionSettingsRouter } from "./orderConsumptionSettings";

// Admin-only procedure
const adminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user.role !== "admin") {
    throw new TRPCError({ code: "FORBIDDEN", message: "Acesso restrito a administradores" });
  }
  return next({ ctx });
});

const exportProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user.role === "viewer") {
    throw new TRPCError({ code: "FORBIDDEN", message: "Seu perfil não permite copiar ou exportar dados" });
  }
  return next({ ctx });
});

export const appRouter = router({
  system: systemRouter,
  integrationKeys: integrationKeysRouter,
  orderPackages: orderPackagesRouter,
  excessOrders: excessOrdersRouter,
  orderConsumptionSettings: orderConsumptionSettingsRouter,

  auth: router({
    me: publicProcedure.query((opts) => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),

  // ========== CLIENTES ==========
  clientes: router({
    list: protectedProcedure
      .input(
        z.object({
          page: z.number().optional().default(1),
          pageSize: z.number().optional().default(50),
          search: z.string().optional(),
          status: z.string().optional(),
          produto: z.string().optional(),
          sortBy: z.string().optional(),
          sortDir: z.enum(["asc", "desc"]).optional(),
          filter: z.enum(["lexos", "todos"]).optional(),
          statusFilter: z.enum(["ativos", "todos"]).optional(),
          organizacaoId: z.string().optional(),
          inconsistencia: z.string().optional(),
          produtoFilter: z.string().optional(),
          tipoPlanoFilter: z.array(z.string()).optional(),
          agrupadorFilter: z.array(z.string()).optional(),
          planoFilter: z.array(z.string()).optional(),
          dataContratacaoDe: z.string().optional(),
          dataContratacaoAte: z.string().optional(),
          tipoFaturamento: z.enum(['liquido', 'bruto']).optional().default('bruto'),
          fatCompet: z.string().optional(),
        })
      )
      .query(async ({ input }) => {
        return getClientesList(input);
      }),

    detail: protectedProcedure
      .input(z.object({ codigoT: z.string(), tipoFaturamento: z.enum(['liquido', 'bruto']).optional().default('bruto') }))
      .query(async ({ input }) => {
        return getClienteDetail(input.codigoT, input.tipoFaturamento);
      }),

    inconsistencias: protectedProcedure
      .input(z.object({
        filter: z.enum(["lexos", "todos"]).optional(),
        statusFilter: z.enum(["ativos", "todos"]).optional(),
        produtoFilter: z.string().optional(),
        tipoPlanoFilter: z.array(z.string()).optional(),
        agrupadorFilter: z.array(z.string()).optional(),
        planoFilter: z.array(z.string()).optional(),
        fatCompet: z.string().optional(),
        tipoFaturamento: z.enum(['liquido', 'bruto']).optional(),
      }))
      .query(async ({ input }) => {
        return getInconsistencyCounts(input);
      }),

    inconsistenciaClientes: protectedProcedure
      .input(z.object({
        type: z.string(),
        produtoFilter: z.string().optional(),
        tipoPlanoFilter: z.array(z.string()).optional(),
        agrupadorFilter: z.array(z.string()).optional(),
        planoFilter: z.array(z.string()).optional(),
      }))
      .query(async ({ input }) => {
        return getClientesWithInconsistency(input.type, input.produtoFilter, input.tipoPlanoFilter, input.agrupadorFilter, input.planoFilter);
      }),

    produtos: protectedProcedure
      .query(async () => {
        return getDistinctProdutos();
      }),

    tiposContrato: protectedProcedure
      .query(async () => {
        return getDistinctTiposContrato();
      }),

    agrupadores: protectedProcedure
      .query(async () => {
        return getDistinctAgrupadores();
      }),

    planos: protectedProcedure
      .query(async () => {
        return getDistinctPlanos();
      }),

    export: protectedProcedure
      .input(
        z.object({
          search: z.string().optional(),
          filter: z.enum(["lexos", "todos"]).optional(),
          statusFilter: z.enum(["ativos", "todos"]).optional(),
          organizacaoId: z.string().optional(),
          inconsistencia: z.string().optional(),
          produtoFilter: z.string().optional(),
          tipoPlanoFilter: z.array(z.string()).optional(),
          agrupadorFilter: z.array(z.string()).optional(),
          planoFilter: z.array(z.string()).optional(),
          dataContratacaoDe: z.string().optional(),
          dataContratacaoAte: z.string().optional(),
          tipoFaturamento: z.enum(['liquido', 'bruto']).optional().default('bruto'),
        })
      )
      .query(async ({ input }) => {
        return getClientesExport(input);
      }),
  }),

  // ========== IMPORTAÇÃO ==========
  importacao: router({
    clientes: adminProcedure
      .input(z.object({ rows: z.array(z.any()) }))
      .mutation(async ({ input }) => {
        return upsertClientes(input.rows);
      }),

    planos: adminProcedure
      .input(z.object({ rows: z.array(z.any()) }))
      .mutation(async ({ input }) => {
        return upsertPlanos(input.rows);
      }),

    contratos: adminProcedure
      .input(z.object({ rows: z.array(z.any()) }))
      .mutation(async ({ input }) => {
        return upsertContratos(input.rows);
      }),

    receitaContabil: adminProcedure
      .input(z.object({ rows: z.array(z.any()) }))
      .mutation(async ({ input }) => {
        return upsertReceitaContabil(input.rows);
      }),

    organizacoes: adminProcedure
      .input(z.object({ rows: z.array(z.any()) }))
      .mutation(async ({ input }) => {
        return upsertOrganizacoes(input.rows);
      }),

    gmvHub: adminProcedure
      .input(z.object({
        rows: z.array(z.object({
          tenantId: z.number(),
          ano: z.number(),
          mes: z.number(),
          plataforma: z.string(),
          isFulfillment: z.boolean(),
          plataformaLabel: z.string(),
          valor: z.number(),
        })),
        mode: z.enum(['overwrite', 'addNew']),
      }))
      .mutation(async ({ input }) => {
        return upsertGmvHub(input);
      }),

    pedidosHub: adminProcedure
      .input(z.object({
        rows: z.array(z.object({
          tenantId: z.number(),
          ano: z.number(),
          mes: z.number(),
          plataforma: z.string(),
          isFulfillment: z.boolean(),
          plataformaLabel: z.string(),
          quantidade: z.number(),
        })),
        mode: z.enum(['overwrite', 'addNew']),
      }))
      .mutation(async ({ input }) => {
        return upsertPedidosHub(input);
      }),

    erpIntegracoes: adminProcedure
      .input(z.object({
        rows: z.array(z.object({
          tenantId: z.number(),
          nome: z.string(),
        })),
      }))
      .mutation(async ({ input }) => {
        return upsertErpIntegracoes(input.rows);
      }),

    tenantUsage: adminProcedure
      .input(z.object({
        rows: z.array(z.object({
          tenantId: z.number(),
          ultimaAtividade: z.string(),
          anuncios: z.number(),
          produtos: z.number(),
        })),
      }))
      .mutation(async ({ input }) => {
        return upsertTenantUsage(input.rows);
      }),

    tenantUsageHistory: adminProcedure
      .query(async () => {
        return getTenantUsageHistory();
      }),

    categoriasOrganizacao: adminProcedure
      .input(z.object({
        rows: z.array(z.object({
          tenantId: z.number(),
          categoriaRaiz: z.string(),
          vendas: z.number(),
          percentualVendas: z.number(),
        })),
      }))
      .mutation(async ({ input }) => {
        return upsertCategoriasOrganizacao(input.rows);
      }),

    vendasDiarias: adminProcedure
      .input(z.object({
        rows: z.array(z.object({
          tenantId: z.number(),
          dia: z.string(),
          categoriaRaiz: z.string().nullable(),
          plataforma: z.string(),
          isFulfillment: z.number(),
          plataformaLabel: z.string(),
          itens: z.number(),
          pedidos: z.number(),
          unidades: z.number(),
          gmvTotalRateado: z.number(),
        })),
      }))
      .mutation(async ({ input }) => {
        return upsertVendasDiarias(input.rows);
      }),

    // Create a job and upload data in chunks
    vendasDiariasJobCreate: adminProcedure
      .input(z.object({
        totalRows: z.number(),
      }))
      .mutation(async ({ input, ctx }) => {
        // Check if there's already an active job
        const active = await getActiveImportJob('vendas_diarias');
        if (active && isJobActive(active.id)) {
          throw new TRPCError({ code: 'CONFLICT', message: 'J\u00e1 existe uma importa\u00e7\u00e3o em andamento' });
        }

        // Create job record in 'pending' state (waiting for chunks)
        const jobId = await createImportJob('vendas_diarias', input.totalRows, ctx.user.id);
        if (!jobId) {
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Erro ao criar job de importa\u00e7\u00e3o' });
        }

        // Initialize chunk accumulator
        initJobChunks(jobId);

        return { jobId };
      }),

    // Upload a chunk of rows for a pending job
    vendasDiariasJobChunk: adminProcedure
      .input(z.object({
        jobId: z.number(),
        rows: z.array(z.object({
          tenantId: z.number(),
          dia: z.string(),
          categoriaRaiz: z.string().nullable(),
          plataforma: z.string(),
          isFulfillment: z.number(),
          plataformaLabel: z.string(),
          itens: z.number(),
          pedidos: z.number(),
          unidades: z.number(),
          gmvTotalRateado: z.number(),
        })),
        isLast: z.boolean().optional(),
      }))
      .mutation(async ({ input }) => {
        const added = addJobChunk(input.jobId, input.rows);
        if (!added) {
          throw new TRPCError({ code: 'NOT_FOUND', message: 'Job n\u00e3o encontrado ou j\u00e1 iniciado' });
        }

        // If this is the last chunk, start processing
        if (input.isLast) {
          const allRows = finalizeJobChunks(input.jobId);
          if (allRows) {
            startImportJob(input.jobId, allRows);
          }
        }

        return { ok: true };
      }),

    // Legacy: Start a background import job (small payloads)
    vendasDiariasJob: adminProcedure
      .input(z.object({
        rows: z.array(z.object({
          tenantId: z.number(),
          dia: z.string(),
          categoriaRaiz: z.string().nullable(),
          plataforma: z.string(),
          isFulfillment: z.number(),
          plataformaLabel: z.string(),
          itens: z.number(),
          pedidos: z.number(),
          unidades: z.number(),
          gmvTotalRateado: z.number(),
        })),
      }))
      .mutation(async ({ input, ctx }) => {
        // Check if there's already an active job
        const active = await getActiveImportJob('vendas_diarias');
        if (active && isJobActive(active.id)) {
          throw new TRPCError({ code: 'CONFLICT', message: 'J\u00e1 existe uma importa\u00e7\u00e3o em andamento' });
        }

        // Create job record
        const jobId = await createImportJob('vendas_diarias', input.rows.length, ctx.user.id);
        if (!jobId) {
          throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Erro ao criar job de importa\u00e7\u00e3o' });
        }

        // Start processing in background
        startImportJob(jobId, input.rows);

        return { jobId };
      }),

    deleteVendasMes: adminProcedure
      .input(z.object({ mesAno: z.string() }))
      .mutation(async ({ input }) => {
        return deleteVendasDiariasMes(input.mesAno);
      }),
  }),

  // ========== Import Jobs ==========
  importJobs: router({
    status: protectedProcedure
      .input(z.object({ jobId: z.number() }))
      .query(async ({ input }) => {
        const job = await getImportJob(input.jobId);
        if (!job) return null;
        return {
          id: job.id,
          type: job.type,
          status: job.status as string,
          totalRows: job.total_rows,
          processedRows: job.processed_rows,
          errorCount: job.error_count,
          errors: job.errors ? JSON.parse(job.errors) : [],
          startedAt: job.started_at,
          completedAt: job.completed_at,
          isActive: isJobActive(job.id),
        };
      }),

    active: protectedProcedure
      .input(z.object({ type: z.string() }))
      .query(async ({ input }) => {
        const job = await getActiveImportJob(input.type);
        if (!job) {
          // Check latest completed/failed job
          const latest = await getLatestImportJob(input.type);
          if (!latest) return null;
          return {
            id: latest.id,
            type: latest.type,
            status: latest.status as string,
            totalRows: latest.total_rows,
            processedRows: latest.processed_rows,
            errorCount: latest.error_count,
            errors: latest.errors ? JSON.parse(latest.errors) : [],
            startedAt: latest.started_at,
            completedAt: latest.completed_at,
            isActive: false,
          };
        }
        return {
          id: job.id,
          type: job.type,
          status: job.status as string,
          totalRows: job.total_rows,
          processedRows: job.processed_rows,
          errorCount: job.error_count,
          errors: job.errors ? JSON.parse(job.errors) : [],
          startedAt: job.started_at,
          completedAt: job.completed_at,
          isActive: isJobActive(job.id),
        };
      }),

    abort: adminProcedure
      .input(z.object({ jobId: z.number() }))
      .mutation(async ({ input }) => {
        const aborted = abortImportJob(input.jobId);
        return { success: aborted };
      }),
  }),

  // ========== Vendas Diárias Data ==========
  vendasDiarias: router({
    stats: protectedProcedure.query(async () => {
      return getVendasDiariasStats();
    }),
    ultimoMes: protectedProcedure.query(async () => {
      return getUltimoMesVendas();
    }),
    gmvByCanal: protectedProcedure.query(async () => {
      return getGmvTotalByCanalVendas();
    }),
    gmvByCanalTimeline: protectedProcedure.query(async () => {
      return getGmvByCanalTimelineVendas();
    }),
    clientesByCanal: protectedProcedure.query(async () => {
      return getClientesAtivosByCanalVendas();
    }),
    pedidosByPlataforma: protectedProcedure
      .input(z.object({ tenantId: z.number(), mesAno: z.string() }))
      .query(async ({ input }) => {
        return getPedidosByPlataformaVendas(input.tenantId, input.mesAno);
      }),
    gmvByPlataforma: protectedProcedure
      .input(z.object({ tenantId: z.number(), mesAno: z.string() }))
      .query(async ({ input }) => {
        return getGmvByPlataformaVendas(input.tenantId, input.mesAno);
      }),
  }),

  // ========== GMV Hub Data ==========
  gmvHub: router({
    data: protectedProcedure.query(async () => {
      return getGmvHubData();
    }),
  }),

  // ========== Pedidos Hub Data ==========
  pedidosHub: router({
    data: protectedProcedure.query(async () => {
      return getPedidosHubData();
    }),
  }),

  // ========== AGRUPADORES ==========
  agrupadores: router({
    list: protectedProcedure.query(async () => {
      return getAllAgrupadores();
    }),

    create: adminProcedure
      .input(z.object({ nome: z.string().min(1) }))
      .mutation(async ({ input }) => {
        await createAgrupador(input.nome);
        return { success: true };
      }),

    update: adminProcedure
      .input(z.object({ id: z.number(), nome: z.string().min(1) }))
      .mutation(async ({ input }) => {
        await updateAgrupador(input.id, input.nome);
        return { success: true };
      }),

    delete: adminProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        await deleteAgrupador(input.id);
        return { success: true };
      }),
  }),

  // ========== ORGANIZAÇÕES ==========
  organizacoes: router({
    list: adminProcedure.query(async () => {
      return getAllOrganizacoes();
    }),

    create: adminProcedure
      .input(
        z.object({
          organizacaoId: z.string().min(1),
          organizacao: z.string().min(1),
          tenantId: z.number().optional(),
          codigoT: z.string().optional(),
          canal: z.enum(["INBOUND", "AR"]).optional(),
        })
      )
      .mutation(async ({ input }) => {
        await createOrganizacao(input);
        return { success: true };
      }),

    update: adminProcedure
      .input(
        z.object({
          id: z.number(),
          organizacaoId: z.string().optional(),
          organizacao: z.string().optional(),
          tenantId: z.number().optional(),
          codigoT: z.string().optional(),
          canal: z.enum(["INBOUND", "AR"]).optional(),
        })
      )
      .mutation(async ({ input }) => {
        const { id, ...data } = input;
        await updateOrganizacao(id, data);
        return { success: true };
      }),

    delete: adminProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        await deleteOrganizacao(input.id);
        return { success: true };
      }),
  }),

  // ========== PLANOS ==========
  planos: router({
    list: adminProcedure.query(async () => {
      return getAllPlanos();
    }),

    update: adminProcedure
      .input(
        z.object({
          codigoProduto: z.string(),
          descricaoProduto: z.string().optional(),
          tipoContrato: z.string().optional(),
          agrupador: z.string().optional(),
          produto: z.string().optional(),
          plano: z.string().optional(),
          tipoReceita: z.string().optional(),
        })
      )
      .mutation(async ({ input }) => {
        const { codigoProduto, ...data } = input;
        await updatePlano(codigoProduto, data);
        return { success: true };
      }),

    create: adminProcedure
      .input(
        z.object({
          codigoProduto: z.string(),
          descricaoProduto: z.string().optional(),
          tipoContrato: z.string().optional(),
          agrupador: z.string().optional(),
          produto: z.string().optional(),
          plano: z.string().optional(),
          tipoReceita: z.string().optional(),
        })
      )
      .mutation(async ({ input }) => {
        await createPlano(input);
        return { success: true };
      }),

    delete: adminProcedure
      .input(z.object({ codigoProduto: z.string() }))
      .mutation(async ({ input }) => {
        await deletePlano(input.codigoProduto);
        return { success: true };
      }),

    unregistered: adminProcedure.query(async () => {
      return getUnregisteredProducts();
    }),
  }),

  // ========== ANALYTICS ==========
  analytics: router({
    mrrByProduto: protectedProcedure.query(async () => {
      return getMRRByProduto();
    }),
    mrrByAgrupador: protectedProcedure.query(async () => {
      return getMRRByAgrupador();
    }),
    receitaMensal: protectedProcedure
      .input(z.object({ tipo: z.enum(['total', 'liquido']).optional().default('total') }).optional())
      .query(async ({ input }) => {
        return getReceitaMensal(input?.tipo || 'total');
      }),
    mrrMensal: protectedProcedure.query(async () => {
      return getMRRMensal();
    }),
    mrrMovements: protectedProcedure.query(async () => {
      return getMRRMovements();
    }),
    mrrByPlano: protectedProcedure.query(async () => {
      return getMRRByPlano();
    }),
    mrrMovementDetail: protectedProcedure
      .input(z.object({
        tipo: z.enum(['newMRR', 'churn', 'expansion']),
        mes: z.string().regex(/^\d{4}-\d{2}$/),
      }))
      .query(async ({ input }) => {
        return getMRRMovementDetail(input.tipo, input.mes);
      }),
    faturamentoPorProdutoMensal: protectedProcedure
      .input(z.object({ tipo: z.enum(['total', 'liquido']).optional().default('total') }).optional())
      .query(async ({ input }) => {
        return getFaturamentoPorProdutoMensal(input?.tipo || 'total');
      }),
    gmvDistribution: protectedProcedure
      .input(z.object({ erps: z.array(z.string()).optional() }).optional())
      .query(async ({ input }) => {
        return getGmvDistribution(input?.erps);
      }),
    distinctErps: protectedProcedure.query(async () => {
      return getDistinctErps();
    }),
    fatMonths: protectedProcedure.query(async () => {
      return getDistinctFatMonths();
    }),
    mrrWaterfall: protectedProcedure
      .input(z.object({
        mesInicial: z.string().regex(/^\d{4}-\d{2}$/),
        mesFinal: z.string().regex(/^\d{4}-\d{2}$/),
        tipoFaturamento: z.enum(['liquido', 'bruto']).default('liquido'),
      }))
      .query(async ({ input }) => {
        return getMrrWaterfallDataAligned(input.mesInicial, input.mesFinal, input.tipoFaturamento);
      }),
    mrrWaterfallDrillDown: protectedProcedure
      .input(z.object({
        mesInicial: z.string().regex(/^\d{4}-\d{2}$/),
        mesFinal: z.string().regex(/^\d{4}-\d{2}$/),
        componente: z.enum(['churn', 'novasVendas', 'retracao', 'expansao', 'mrrInicial', 'mrrFinal']),
        tipoFaturamento: z.enum(['liquido', 'bruto']).default('liquido'),
      }))
      .query(async ({ input }) => {
        return getMrrWaterfallDrillDownAligned(input.mesInicial, input.mesFinal, input.componente, input.tipoFaturamento);
      }),
    hubDecil: protectedProcedure
      .input(z.object({
        dataContratoInicio: z.string().optional(),
        dataContratoFim: z.string().optional(),
      }).optional())
      .query(async ({ input }) => {
        return getHubDecilAnalytics(input || {});
      }),
    hubGmvByCanal: protectedProcedure
      .query(async () => {
        // Prefer vendas_diarias, fallback to gmv_hub
        const vendas = await getGmvTotalByCanalVendas();
        if (vendas.data.length > 0) return vendas;
        return getGmvTotalByCanal();
      }),
    hubGmvByCanalTimeline: protectedProcedure
      .query(async () => {
        const vendas = await getGmvByCanalTimelineVendas();
        if (vendas.length > 0) return vendas;
        return getGmvByCanalTimeline();
      }),
    hubClientesByCanal: protectedProcedure
      .query(async () => {
        const vendas = await getClientesAtivosByCanalVendas();
        if (vendas.data.length > 0) return vendas;
        return getClientesAtivosByCanal();
      }),
    hubClientesAtivosPorMes: protectedProcedure
      .query(async () => {
        return getClientesAtivosHubPorMes();
      }),
    hubVariacaoAtivosMensal: protectedProcedure
      .input(z.object({ mes: z.string(), ano: z.number() }))
      .query(async ({ input }) => {
        const meses: Record<string, string> = { Jan: "01", Fev: "02", Mar: "03", Abr: "04", Mai: "05", Jun: "06", Jul: "07", Ago: "08", Set: "09", Out: "10", Nov: "11", Dez: "12" };
        if (!await isRequestedCompetenceReleased(`${String(meses[input.mes] || input.mes).padStart(2, "0")}/${input.ano}`)) {
          return { mesAtual: `${input.mes}/${input.ano}`, mesAnterior: "", entraram: [], sairam: [] };
        }
        return getVariacaoAtivosHubMensal(input.mes, input.ano);
      }),
    hubDistribuicaoCategorias: protectedProcedure.query(async () => {
      return getDistribuicaoCategoriasPrincipais();
    }),
    hubCategoriasTop: protectedProcedure
      .input(z.object({ tenantId: z.number(), limit: z.number().optional() }))
      .query(async ({ input }) => {
        return getCategoriasTopByTenant(input.tenantId, input.limit || 3);
      }),
    hubGmvMensalSegmentado: protectedProcedure.query(async () => {
      return getGmvMensalSegmentado();
    }),
    gmvOrganizacoesMensal: protectedProcedure.query(async () => {
      return getGmvOrganizacoesMensal();
    }),
    gmvByMarketplace: protectedProcedure
      .input(z.object({ mes: z.string() }))
      .query(async ({ input }) => {
        return getGmvByMarketplace(input.mes);
      }),
    hubOrgsAtivasPorMesReceitaFat: protectedProcedure
      .input(z.object({ includeGmv: z.boolean().default(true) }).optional())
      .query(async ({ input }) => {
        return getOrgsAtivasPorMesReceitaFatAligned(input?.includeGmv ?? true);
      }),
    erpsAtivosPorMes: protectedProcedure.query(async () => {
      return getErpsAtivosPorMesAligned();
    }),
    monthlyMrrChurn: protectedProcedure
      .input(z.object({
        segment: z.enum(["HUB", "ERP"]),
        channel: z.enum(["ALL", "INBOUND", "AR"]).default("ALL"),
        tipoFaturamento: z.enum(["liquido", "bruto"]).default("bruto"),
      }))
      .query(async ({ input }) => getMonthlyMrrChurnAligned(input.segment, input.channel, input.tipoFaturamento)),
    hubCancellationRequests: protectedProcedure
      .use(({ ctx, next }) => {
        if (ctx.user.role === "viewer") {
          throw new TRPCError({ code: "FORBIDDEN", message: "Seu perfil não permite acessar Analytics" });
        }
        return next({ ctx });
      })
      .input(z.object({
        channel: z.enum(["ALL", "INBOUND", "AR"]).default("ALL"),
        tipoFaturamento: z.enum(["liquido", "bruto"]).default("bruto"),
      }).optional())
      .query(async ({ input }) => getMonthlyHubCancellationRequests(input?.channel ?? "ALL", input?.tipoFaturamento ?? "bruto")),
    hubPlanChurn: protectedProcedure
      .input(z.object({
        tipoFaturamento: z.enum(["liquido", "bruto"]).default("bruto"),
        channel: z.enum(["ALL", "INBOUND", "AR"]).default("ALL"),
      }))
      .query(async ({ input }) => getHubPlanChurn(input.tipoFaturamento, input.channel)),
    hubGmvRangeRevenueChurn: protectedProcedure
      .input(z.object({
        erps: z.array(z.string()).optional(),
        plans: z.array(z.string()).optional(),
        channel: z.enum(["ALL", "INBOUND", "AR"]).default("ALL"),
        startMonth: z.string().optional(),
        endMonth: z.string().optional(),
        tipoFaturamento: z.enum(["liquido", "bruto"]).default("bruto"),
      }).optional())
      .query(async ({ input }) => getHubGmvRangeRevenueChurn({
        erpFilter: input?.erps,
        plans: input?.plans,
        channel: input?.channel || "ALL",
        startMonth: input?.startMonth,
        endMonth: input?.endMonth,
        tipoFaturamento: input?.tipoFaturamento || "bruto",
      })),
    hubPedidosPorMes: protectedProcedure.query(async () => {
      return getPedidosPorMesHub();
    }),
  }),

  // ========== ADMIN - USERS ==========
  admin: router({
    users: router({
      list: adminProcedure.query(async () => {
        return getAllUsers();
      }),

      create: adminProcedure
        .input(z.object({
          name: z.string().min(1),
          email: z.string().email(),
          role: z.enum(["admin", "user", "viewer", "contract_admin"]),
        }))
        .mutation(async ({ input }) => {
          await createUser(input);
          return { success: true };
        }),

      updateRole: adminProcedure
        .input(z.object({ userId: z.number(), role: z.enum(["admin", "user", "viewer", "contract_admin"]) }))
        .mutation(async ({ input }) => {
          await updateUserRole(input.userId, input.role);
          return { success: true };
        }),

      delete: adminProcedure
        .input(z.object({ userId: z.number() }))
        .mutation(async ({ input }) => {
          await deleteUser(input.userId);
          return { success: true };
        }),
    }),

    impostos: router({
      list: adminProcedure.query(async () => {
        return getImpostos();
      }),

      create: adminProcedure
        .input(z.object({ nome: z.string().min(1), aliquota: z.number().min(0).max(100) }))
        .mutation(async ({ input }) => {
          await createImposto(input.nome, input.aliquota);
          return { success: true };
        }),

      update: adminProcedure
        .input(z.object({
          id: z.number(),
          nome: z.string().min(1).optional(),
          aliquota: z.number().min(0).max(100).optional(),
          ativo: z.boolean().optional(),
        }))
        .mutation(async ({ input }) => {
          const { id, ...data } = input;
          await updateImposto(id, data);
          return { success: true };
        }),

      delete: adminProcedure
        .input(z.object({ id: z.number() }))
        .mutation(async ({ input }) => {
          await deleteImposto(input.id);
          return { success: true };
        }),
    }),

    somaAliquotas: adminProcedure.query(async () => {
      return getSomaAliquotas();
    }),

    excecoesCompetencia: router({
      list: adminProcedure.query(async () => {
        return getExcecoesCompetencia();
      }),

      create: adminProcedure
        .input(z.object({ mes: z.string().min(2).max(2), ano: z.number().min(2000).max(2100), descricao: z.string().optional() }))
        .mutation(async ({ input }) => {
          await createExcecaoCompetencia(input.mes, input.ano, input.descricao);
          return { success: true };
        }),

      delete: adminProcedure
        .input(z.object({ id: z.number() }))
        .mutation(async ({ input }) => {
          await deleteExcecaoCompetencia(input.id);
          return { success: true };
        }),
    }),

    statusAtualizacao: router({
      counts: adminProcedure.query(async () => {
        return getStatusAtualizacaoCounts();
      }),
      tenantsSemOrganizacao: adminProcedure.query(async () => {
        return getTenantsSemOrganizacao();
      }),
      ultimasImportacoes: adminProcedure.query(async () => {
        return getUltimasImportacoes();
      }),
      clientesHubSemOrganizacao: adminProcedure.query(async () => {
        return getClientesHubSemOrganizacao();
      }),
      clientesErpSemOrganizacao: adminProcedure.query(async () => {
        return getClientesErpSemOrganizacao();
      }),
      produtosNaoCadastradosLexosMkpt: adminProcedure.query(async () => {
        return getProdutosNaoCadastradosLexosMkpt();
      }),
      competencias: adminProcedure.query(async () => {
        return getCompetenciasPublicacaoStatus();
      }),
      setCompetenciaLiberada: adminProcedure
        .input(z.object({
          ano: z.number().int().min(2026).max(2100),
          mes: z.number().int().min(1).max(12),
          liberado: z.boolean(),
        }))
        .mutation(async ({ input, ctx }) => {
          const result = await setCompetenciaPublicacao({ ...input, atualizadoPor: ctx.user.id });
          invalidateAnalyticsMatricesCache();
          return result;
        }),
    }),
  }),

  // ========== ORGANIZAÇÕES HUB ==========
  organizacoesHub: router({
    list: protectedProcedure
      .input(z.object({ search: z.string().optional(), tipoFaturamento: z.enum(['liquido', 'bruto']).optional().default('bruto'), fatCompet: z.string().optional(), unidadeCode: z.string().optional() }).optional())
      .query(async ({ input }) => {
        return getOrganizacoesHub(input?.search || undefined, input?.tipoFaturamento || 'bruto', input?.fatCompet || undefined, input?.unidadeCode || undefined);
      }),

    inconsistencias: protectedProcedure
      .query(async () => {
        return getOrganizacoesHubInconsistencies();
      }),

    erpsByTenantMap: exportProcedure
      .query(async () => {
        return getErpsByTenantMap();
      }),

    detail: protectedProcedure
      .input(z.object({ organizacaoId: z.string(), tipoFaturamento: z.enum(['liquido', 'bruto']).optional().default('bruto') }))
      .query(async ({ input }) => {
        return getOrganizacaoHubDetail(input.organizacaoId, input.tipoFaturamento);
      }),

    usageHistory: protectedProcedure
      .input(z.object({ tenantId: z.number() }))
      .query(async ({ input }) => {
        return getTenantUsageHistoryByTenant(input.tenantId);
      }),

    pedidosBreakdown: protectedProcedure
      .input(z.object({ tenantId: z.number(), mes: z.string(), ano: z.number() }))
      .query(async ({ input }) => {
        const meses: Record<string, string> = { Jan: "01", Fev: "02", Mar: "03", Abr: "04", Mai: "05", Jun: "06", Jul: "07", Ago: "08", Set: "09", Out: "10", Nov: "11", Dez: "12" };
        if (!await isRequestedCompetenceReleased(`${String(meses[input.mes] || input.mes).padStart(2, "0")}/${input.ano}`)) return [];
        return getPedidosByPlataforma(input.tenantId, input.mes, input.ano);
      }),
    gmvBreakdown: protectedProcedure
      .input(z.object({ tenantId: z.number(), mes: z.string(), ano: z.number() }))
      .query(async ({ input }) => {
        const meses: Record<string, string> = { Jan: "01", Fev: "02", Mar: "03", Abr: "04", Mai: "05", Jun: "06", Jul: "07", Ago: "08", Set: "09", Out: "10", Nov: "11", Dez: "12" };
        if (!await isRequestedCompetenceReleased(`${String(meses[input.mes] || input.mes).padStart(2, "0")}/${input.ano}`)) return [];
        return getGmvByPlataforma(input.tenantId, input.mes, input.ano);
      }),
  }),

  // ========== RECEITA CONTÁBIL ==========
  receitaContabil: protectedProcedure
    .input(z.object({ filter: z.string().optional(), mesComparacao: z.string().optional(), inconsistencia: z.enum(['receitaSemFaturamento', 'divergencia']).optional() }).optional())
    .query(async ({ input }) => {
      return getReceitaContabilList({ filter: input?.filter, mesComparacao: input?.mesComparacao, inconsistencia: input?.inconsistencia });
    }),

  // ========== REGISTRAR FATURAMENTO A PARTIR DA RECEITA CONTÁBIL ==========
  registerFatFromReceita: adminProcedure
    .input(z.object({
      codigoT: z.string().min(1),
      mesComparacao: z.string().min(1), // formato "MES/ANO" ex: "JAN/2026"
    }))
    .mutation(async ({ input, ctx }) => {
      return registerFaturamentoFromReceita({
        codigoT: input.codigoT,
        mesComparacao: input.mesComparacao,
        userId: ctx.user.id,
      });
    }),

  // ========== TENANTS DE TESTE/HOMOLOGAÇÃO ==========
  testTenants: router({
    list: adminProcedure.query(async () => {
      return getTestTenants();
    }),

    add: adminProcedure
      .input(z.object({ tenantId: z.string().min(1), nota: z.string().optional() }))
      .mutation(async ({ input }) => {
        await addTestTenant(input.tenantId, input.nota);
        return { success: true };
      }),

    remove: adminProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        await removeTestTenant(input.id);
        return { success: true };
      }),
  }),

  // ========== CONTATOS ==========
  contatos_crud: router({
    byCodigoT: protectedProcedure
      .input(z.object({ codigoT: z.string() }))
      .query(async ({ input }) => {
        return getContatosByCodigoT(input.codigoT);
      }),
    byOrganizacao: protectedProcedure
      .input(z.object({ organizacaoId: z.string() }))
      .query(async ({ input }) => {
        return getContatosByOrganizacao(input.organizacaoId);
      }),
    emailsByOrganizacao: protectedProcedure
      .input(z.object({ organizacaoId: z.string() }))
      .query(async ({ input }) => {
        return getEmailsByOrganizacao(input.organizacaoId);
      }),
    emailsMap: exportProcedure
      .query(async () => {
        return getAllEmailsByOrganizacaoMap();
      }),
    emailsByCodigoTMap: exportProcedure
      .query(async () => {
        return getAllEmailsByCodigoTMap();
      }),
    externalContactsMap: exportProcedure
      .query(async () => {
        return getAllExternalContactsByOrganizacaoMap();
      }),
    create: adminProcedure
      .input(z.object({
        codigoT: z.string().min(1),
        nome: z.string().optional(),
        email: z.string().optional(),
        telefone: z.string().optional(),
      }))
      .mutation(async ({ input }) => {
        return createContato(input);
      }),
    update: adminProcedure
      .input(z.object({
        id: z.number(),
        nome: z.string().optional(),
        email: z.string().optional(),
        telefone: z.string().optional(),
      }))
      .mutation(async ({ input }) => {
        const { id, ...data } = input;
        return updateContato(id, data);
      }),
    delete: adminProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        return deleteContato(input.id);
      }),
    importBatch: adminProcedure
      .input(z.object({
        rows: z.array(z.object({
          codigoT: z.string(),
          nome: z.string().optional(),
          email: z.string().optional(),
          telefone: z.string().optional(),
        })),
      }))
      .mutation(async ({ input }) => {
        return upsertContatosBatch(input.rows);
      }),
  }),
  // ========== CONTATOS INTERNOS & UNIDADES DE VENDA ==========
  contatosInternos: router({
    list: protectedProcedure.query(async () => {
      return getAllContatosInternos();
    }),
    byCodigoT: protectedProcedure
      .input(z.object({ codigoT: z.string() }))
      .query(async ({ input }) => {
        return getContatosInternosByCodigoT(input.codigoT);
      }),
    byCodigosT: protectedProcedure
      .input(z.object({ codigosT: z.array(z.string()) }))
      .query(async ({ input }) => {
        const { getContatosInternosByCodigosT } = await import("./db");
        return getContatosInternosByCodigosT(input.codigosT);
      }),
    byUnidade: protectedProcedure
      .input(z.object({ unidadeCode: z.string() }))
      .query(async ({ input }) => {
        return getContatosInternosByUnidade(input.unidadeCode);
      }),
  }),
  unidadesVenda: router({
    list: protectedProcedure.query(async () => {
      return getUnidadesVenda();
    }),
    // Lista com contagem de clientes e faturamento do último mês
    listWithStats: protectedProcedure.query(async () => {
      const { getUnidadesVendaWithStats } = await import("./db");
      return getUnidadesVendaWithStats();
    }),
    // Organizações ativas por mês para uma unidade
    orgsAtivasPorMes: protectedProcedure
      .input(z.object({ unidadeCode: z.string() }))
      .query(async ({ input }) => {
        const { getOrgsAtivasPorMesByUnidade } = await import("./db");
        return getOrgsAtivasPorMesByUnidade(input.unidadeCode);
      }),
    // Lista de organizações de uma unidade em um mês específico
    orgsByMonth: protectedProcedure
      .input(z.object({ unidadeCode: z.string(), ano: z.number(), mes: z.string() }))
      .query(async ({ input }) => {
        const { getOrgsByUnidadeAndMonth } = await import("./db");
        return getOrgsByUnidadeAndMonth(input.unidadeCode, input.ano, input.mes);
      }),
    // Contatos internos da unidade com contagem de clientes/orgs ativas
    contatosComClientes: protectedProcedure
      .input(z.object({ unidadeCode: z.string() }))
      .query(async ({ input }) => {
        const { getContatosInternosComClientesByUnidade } = await import("./db");
        return getContatosInternosComClientesByUnidade(input.unidadeCode);
      }),
    // Busca unidades por nome/email de contato
    search: protectedProcedure
      .input(z.object({ query: z.string() }))
      .query(async ({ input }) => {
        const { searchUnidadesByContatoOrName } = await import("./db");
        return searchUnidadesByContatoOrName(input.query);
      }),
  }),
  // ========== TOTVS FICHA DE FATURAMENTO ==========
  totvs: totvsRouter,
  // ========== CONTRATOS TOTVS ==========
  contratos: contratosRouter,
});

export type AppRouter = typeof appRouter;
