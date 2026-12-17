import {
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  varchar,
  decimal,
  boolean,
  date,
  serial,
  uniqueIndex,
  index,
  bigint,
} from "drizzle-orm/mysql-core";

/**
 * Core user table backing Manus OAuth auth flow.
 */
export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin", "viewer", "contract_admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

/**
 * Clientes - importados via planilha. PK: codigo_t
 */
export const clientes = mysqlTable("clientes", {
  codigoT: varchar("codigo_t", { length: 50 }).primaryKey(),
  nome: text("nome"),
  nomeFantasia: text("nome_fantasia"),
  unidade: text("unidade"),
  cnpj: varchar("cnpj", { length: 20 }),
  ativo: varchar("ativo", { length: 10 }),
  mrrReal: decimal("mrr_real", { precision: 14, scale: 2 }),
  ultimaSyncFaturamento: timestamp("ultima_sync_faturamento"),
  unidadeVendaCode: varchar("unidade_venda_code", { length: 50 }),
  ultimaSyncContratos: timestamp("ultima_sync_contratos"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export type Cliente = typeof clientes.$inferSelect;
export type InsertCliente = typeof clientes.$inferInsert;

/**
 * Planos - importados via planilha. PK: codigo_produto
 */
export const planos = mysqlTable("planos", {
  codigoProduto: varchar("codigo_produto", { length: 100 }).primaryKey(),
  descricaoProduto: text("descricao_produto"),
  tipoContrato: text("tipo_contrato"),
  agrupador: text("agrupador"),
  produto: text("produto"),
  plano: text("plano"),
  tipoReceita: varchar("tipo_receita", { length: 50 }),
  contratoPai: boolean("contrato_pai").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export type Plano = typeof planos.$inferSelect;
export type InsertPlano = typeof planos.$inferInsert;

/**
 * Contratos - importados via planilha/extensão. Identidade por cliente + contrato + item + produto.
 */
export const contratos = mysqlTable(
  "contratos",
  {
    id: serial("id").primaryKey(),
    codigoT: varchar("codigo_t", { length: 50 }).notNull(),
    numeroContrato: varchar("numero_contrato", { length: 100 }).notNull().default(""),
    codigoAgrupador: text("codigo_agrupador"),
    agrupador: text("agrupador"),
    dataAssinaturaItem: date("data_assinatura_item"),
    centroCusto: text("centro_custo"),
    codigoProduto: varchar("codigo_produto", { length: 100 }).notNull().default(""),
    descricaoProduto: text("descricao_produto"),
    descricaoGrupoProduto: text("descricao_grupo_produto"),
    numeroProposta: text("numero_proposta"),
    quantidadeItem: decimal("quantidade_item", { precision: 14, scale: 4 }),
    valorUnitario: decimal("valor_unitario", { precision: 14, scale: 2 }),
    valorTotalBruto: decimal("valor_total_bruto", { precision: 14, scale: 2 }),
    valorTotalContrato: decimal("valor_total_contrato", { precision: 14, scale: 2 }),
    statusContrato: varchar("status_contrato", { length: 50 }),
    dataSituacao: date("data_situacao"),
    dataCancelamento: date("data_cancelamento"),
    statusCancelamento: varchar("status_cancelamento", { length: 50 }),
    periodoAvisoPrevio: varchar("periodo_aviso_previo", { length: 50 }),
    inicioAvisoPrevio: varchar("inicio_aviso_previo", { length: 50 }),
    fimAvisoPrevio: varchar("fim_aviso_previo", { length: 50 }),
    tipoBonificacao: varchar("tipo_bonificacao", { length: 50 }),
    inicioBonificacao: date("inicio_bonificacao"),
    fimBonificacao: date("fim_bonificacao"),
    valorBonificacao: decimal("valor_bonificacao", { precision: 14, scale: 2 }),
    tipoFaturamento: varchar("tipo_faturamento", { length: 50 }),
    dataVencimentoItem: date("data_vencimento_item"),
    item: varchar("item", { length: 100 }).notNull().default(""),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    uniqueIndex("uq_contrato_v3").on(table.codigoT, table.codigoProduto, table.numeroContrato, table.item),
    index("idx_contrato_cliente").on(table.codigoT),
    index("idx_contrato_status").on(table.statusContrato),
  ]
);

export type Contrato = typeof contratos.$inferSelect;
export type InsertContrato = typeof contratos.$inferInsert;

/**
 * Receita Contábil - importada via planilha. Upsert por codigo_t + mes + ano
 */
export const receitaContabil = mysqlTable(
  "receita_contabil",
  {
    id: serial("id").primaryKey(),
    codigoT: varchar("codigo_t", { length: 50 }).notNull(),
    clienteNome: text("cliente_nome"),
    mes: varchar("mes", { length: 3 }).notNull(),
    ano: int("ano").notNull(),
    valor: decimal("valor", { precision: 14, scale: 2 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    uniqueIndex("uq_receita").on(table.codigoT, table.mes, table.ano),
    index("idx_receita_cliente").on(table.codigoT),
  ]
);

export type ReceitaContabil = typeof receitaContabil.$inferSelect;
export type InsertReceitaContabil = typeof receitaContabil.$inferInsert;

/**
 * Organizações - gerenciadas manualmente ou via planilha.
 * Uma organização pode ter múltiplos códigos T (relação 1:N).
 * Upsert por (organizacao_id + codigo_t).
 */
export const organizacoes = mysqlTable(
  "organizacoes",
  {
    id: serial("id").primaryKey(),
    organizacaoId: varchar("organizacao_id", { length: 36 }).notNull(),
    organizacao: text("organizacao"),
    tenantId: int("tenant_id"),
    codigoT: varchar("codigo_t", { length: 50 }),
    canal: varchar("canal", { length: 20 }).default("INBOUND").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    uniqueIndex("uq_org_codigo").on(table.organizacaoId, table.codigoT),
    index("idx_org_codigo_t").on(table.codigoT),
    index("idx_org_canal").on(table.canal),
  ]
);

export type Organizacao = typeof organizacoes.$inferSelect;
export type InsertOrganizacao = typeof organizacoes.$inferInsert;

/** Overrides only: no row means the current canonical channel default. */
export const organizationConsumptionSettings = mysqlTable("organization_consumption_settings", {
  organizacaoId: varchar("organizacao_id", { length: 36 }).primaryKey(),
  startDay: int("start_day").notNull(),
  endDay: int("end_day").notNull(),
  // Opaque revision avoids ABA conflicts after a reset deletes an override.
  revision: varchar("revision", { length: 36 }).notNull(),
  userId: int("user_id").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/** Versões append-only por organização. Maior id é o pacote atual. */
export const organizationOrderPackageHistory = mysqlTable(
  "organization_order_package_history",
  {
    id: int("id").autoincrement().primaryKey(),
    organizacaoId: varchar("organizacao_id", { length: 36 }).notNull(),
    // Existing orders/previous_orders remain Coleta; no historical values are rewritten.
    orders: int("orders"),
    previousOrders: int("previous_orders"),
    fullOrders: int("full_orders"),
    previousFullOrders: int("previous_full_orders"),
    actorUserId: int("actor_user_id").notNull(),
    actorName: text("actor_name").notNull(),
    actorEmail: varchar("actor_email", { length: 320 }),
    source: mysqlEnum("source", ["manual", "import"]).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (table) => [index("idx_order_package_org_revision").on(table.organizacaoId, table.id)]
);

/**
 * Agrupadores - gerenciados pelo administrador. Pedido Coleta e Pedido Full são protegidos.
 */
export const agrupadores = mysqlTable("agrupadores", {
  id: serial("id").primaryKey(),
  nome: varchar("nome", { length: 200 }).notNull().unique(),
  protegido: boolean("protegido").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export type Agrupador = typeof agrupadores.$inferSelect;
export type InsertAgrupador = typeof agrupadores.$inferInsert;

/**
 * GMV Hub - GMV mensal por tenant. Upsert por tenant_id + mes + ano.
 */
export const gmvHub = mysqlTable(
  "gmv_hub",
  {
    id: serial("id").primaryKey(),
    tenantId: int("tenant_id").notNull(),
    mes: varchar("mes", { length: 3 }).notNull(),
    ano: int("ano").notNull(),
    plataforma: varchar("plataforma", { length: 100 }).notNull().default(""),
    isFulfillment: boolean("is_fulfillment").notNull().default(false),
    plataformaLabel: varchar("plataforma_label", { length: 150 }).notNull().default(""),
    valor: decimal("valor", { precision: 14, scale: 2 }).default("0"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    uniqueIndex("uq_gmv_tenant_mes_plat").on(table.tenantId, table.mes, table.ano, table.plataforma, table.isFulfillment),
    index("idx_gmv_tenant").on(table.tenantId),
  ]
);

export type GmvHub = typeof gmvHub.$inferSelect;
export type InsertGmvHub = typeof gmvHub.$inferInsert;

/**
 * Pedidos Hub - Quantidade de pedidos mensal por tenant. Upsert por tenant_id + mes + ano.
 */
export const pedidosHub = mysqlTable(
  "pedidos_hub",
  {
    id: serial("id").primaryKey(),
    tenantId: int("tenant_id").notNull(),
    mes: varchar("mes", { length: 3 }).notNull(),
    ano: int("ano").notNull(),
    plataforma: varchar("plataforma", { length: 100 }).notNull().default(""),
    isFulfillment: boolean("is_fulfillment").notNull().default(false),
    plataformaLabel: varchar("plataforma_label", { length: 150 }).notNull().default(""),
    quantidade: int("quantidade").default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    uniqueIndex("uq_pedidos_tenant_mes_plat").on(table.tenantId, table.mes, table.ano, table.plataforma, table.isFulfillment),
    index("idx_pedidos_tenant").on(table.tenantId),
  ]
);

export type PedidosHub = typeof pedidosHub.$inferSelect;
export type InsertPedidosHub = typeof pedidosHub.$inferInsert;

/**
 * ERP Integrações - ERPs integrados por tenant. Um tenant pode ter múltiplos ERPs.
 * Upsert por (tenant_id + nome).
 */
export const erpIntegracoes = mysqlTable(
  "erp_integracoes",
  {
    id: serial("id").primaryKey(),
    tenantId: int("tenant_id").notNull(),
    nome: varchar("nome", { length: 200 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    uniqueIndex("uq_erp_tenant_nome").on(table.tenantId, table.nome),
    index("idx_erp_tenant").on(table.tenantId),
    index("idx_erp_nome").on(table.nome),
  ]
);

export type ErpIntegracao = typeof erpIntegracoes.$inferSelect;
export type InsertErpIntegracao = typeof erpIntegracoes.$inferInsert;

/**
 * TOTVS Ficha de Faturamento — Clientes TOTVS por usuário
 */
export const totvsClientes = mysqlTable(
  "totvs_clientes",
  {
    id: serial("id").primaryKey(),
    userId: int("user_id").notNull(),
    customerCode: varchar("customer_code", { length: 50 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uq_totvs_cliente_user").on(table.userId, table.customerCode),
    index("idx_totvs_cliente_user").on(table.userId),
  ]
);

export type TotvsCliente = typeof totvsClientes.$inferSelect;
export type InsertTotvsCliente = typeof totvsClientes.$inferInsert;

/**
 * TOTVS Ficha de Faturamento — Sessões (cookies) armazenadas no servidor
 */
export const totvsSessions = mysqlTable(
  "totvs_sessions",
  {
    id: serial("id").primaryKey(),
    userId: int("user_id").notNull(),
    cookiesJson: text("cookies_json").notNull(),
    status: varchar("status", { length: 20 }).default("active").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    index("idx_totvs_session_user").on(table.userId),
  ]
);

export type TotvsSession = typeof totvsSessions.$inferSelect;
export type InsertTotvsSession = typeof totvsSessions.$inferInsert;

/**
 * TOTVS Ficha de Faturamento — Registros de faturamento persistidos no banco
 */
export const totvsFaturamento = mysqlTable(
  "totvs_faturamento",
  {
    id: serial("id").primaryKey(),
    userId: int("user_id").notNull(),
    jobId: varchar("job_id", { length: 50 }).notNull(),
    clienteFatu: varchar("cliente_fatu", { length: 50 }).notNull(),
    nomeClien: text("nome_clien"),
    contrato: varchar("contrato", { length: 50 }).notNull().default(''),
    proposta: varchar("proposta", { length: 50 }).notNull().default(''),
    condPagto: varchar("cond_pagto", { length: 50 }),
    produto: varchar("produto", { length: 100 }).notNull().default(''),
    descpro: text("descpro"),
    quant: varchar("quant", { length: 30 }),
    un: varchar("un", { length: 10 }),
    valUnit: varchar("val_unit", { length: 30 }),
    valTotal: varchar("val_total", { length: 30 }),
    perRateio: varchar("per_rateio", { length: 30 }),
    qtdRateio: varchar("qtd_rateio", { length: 30 }),
    compet: varchar("compet", { length: 20 }).notNull().default(''),
    rps: varchar("rps", { length: 30 }),
    nfEletr: varchar("nf_eletr", { length: 30 }).notNull().default(''),
    emissao: date("emissao"),
    vencto: date("vencto"),
    parcela: varchar("parcela", { length: 30 }).notNull().default(''),
    valLiqd: varchar("val_liqd", { length: 30 }),
    mennota: text("mennota"),
    dateFrom: varchar("date_from", { length: 10 }),
    dateTo: varchar("date_to", { length: 10 }),
    source: varchar("source", { length: 20 }).notNull().default('ficha'),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    index("idx_totvs_fat_user_job").on(table.userId, table.jobId),
    index("idx_totvs_fat_cliente").on(table.clienteFatu),
    uniqueIndex("uq_fat_natural_key").on(table.clienteFatu, table.compet, table.contrato, table.proposta, table.produto, table.nfEletr, table.parcela),
  ]
);

export type TotvsFaturamento = typeof totvsFaturamento.$inferSelect;
export type InsertTotvsFaturamento = typeof totvsFaturamento.$inferInsert;

/**
 * TOTVS Ficha de Faturamento — Jobs de geração (para tracking de progresso)
 */
export const totvsJobs = mysqlTable(
  "totvs_jobs",
  {
    id: varchar("id", { length: 50 }).primaryKey(),
    userId: int("user_id").notNull(),
    status: varchar("status", { length: 32 }).default("running").notNull(),
    totalClients: int("total_clients").notNull(),
    processedClients: int("processed_clients").default(0).notNull(),
    successCount: int("success_count").default(0).notNull(),
    errorCount: int("error_count").default(0).notNull(),
    totalRecords: int("total_records").default(0).notNull(),
    errorsJson: text("errors_json"),
    dateFrom: varchar("date_from", { length: 10 }),
    dateTo: varchar("date_to", { length: 10 }),
    startedAt: timestamp("started_at").defaultNow().notNull(),
    completedAt: timestamp("completed_at"),
    resumable: boolean("resumable").default(false).notNull(),
    useFallback: boolean("use_fallback").default(true).notNull(),
    runId: varchar("run_id", { length: 80 }),
    pausedReason: varchar("paused_reason", { length: 500 }),
    lastHeartbeatAt: bigint("last_heartbeat_at", { mode: "number" }),
  },
  (table) => [
    index("idx_totvs_jobs_user").on(table.userId),
  ]
);

export type TotvsJob = typeof totvsJobs.$inferSelect;
export type InsertTotvsJob = typeof totvsJobs.$inferInsert;

/** Durable billing acknowledgement: success/error only after the financial rows commit. */
export const totvsJobClients = mysqlTable("totvs_job_clients", {
  id: int("id").autoincrement().primaryKey(),
  jobId: varchar("job_id", { length: 50 }).notNull(),
  codigoT: varchar("codigo_t", { length: 50 }).notNull(),
  position: int("position").notNull(),
  status: varchar("status", { length: 20 }).default("pending").notNull(),
  error: text("error"),
  recordCount: int("record_count").default(0).notNull(),
  attempts: int("attempts").default(0).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }),
}, table => [
  uniqueIndex("uq_totvs_job_client").on(table.jobId, table.codigoT),
  index("idx_totvs_job_client_status").on(table.jobId, table.status),
]);

/** Optional v5.9.13 telemetry; never changes financial data or ledger status. */
export const totvsJobEvents = mysqlTable("totvs_job_events", {
  eventId: varchar("event_id", { length: 100 }).primaryKey(),
  jobId: varchar("job_id", { length: 50 }).notNull(),
  runId: varchar("run_id", { length: 80 }).notNull(),
  type: varchar("type", { length: 20 }).notNull(),
  payloadJson: text("payload_json").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, table => [
  index("idx_totvs_job_events_job_type_time").on(table.jobId, table.type, table.createdAt),
]);

/**
 * Inconsistências detectadas por cliente (ex: "Cliente não localizado no TOTVS")
 * Upsert por (codigo_t, type) — uma inconsistência por tipo por cliente.
 */
export const clientInconsistencies = mysqlTable(
  "client_inconsistencies",
  {
    id: serial("id").primaryKey(),
    codigoT: varchar("codigo_t", { length: 50 }).notNull(),
    type: varchar("type", { length: 50 }).notNull(),
    message: text("message"),
    detectedAt: timestamp("detected_at").defaultNow().notNull(),
    resolvedAt: timestamp("resolved_at"),
    jobId: varchar("job_id", { length: 50 }),
  },
  (table) => [
    uniqueIndex("uq_client_type").on(table.codigoT, table.type),
    index("idx_type").on(table.type),
    index("idx_codigo_t").on(table.codigoT),
  ]
);

export type ClientInconsistency = typeof clientInconsistencies.$inferSelect;
export type InsertClientInconsistency = typeof clientInconsistencies.$inferInsert;

/**
 * Parametrização de Impostos — alíquotas para cálculo do faturamento líquido.
 * O faturamento líquido é calculado como: val_total * (1 - soma_aliquotas/100)
 */
export const impostos = mysqlTable(
  "impostos",
  {
    id: serial("id").primaryKey(),
    nome: varchar("nome", { length: 100 }).notNull().unique(),
    aliquota: decimal("aliquota", { precision: 5, scale: 2 }).notNull(),
    ativo: boolean("ativo").default(true).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  }
);

export type Imposto = typeof impostos.$inferSelect;
export type InsertImposto = typeof impostos.$inferInsert;

/**
 * Exceções de Competência — meses em que a competência não é confiável.
 * Quando um registro de faturamento cai em um mês de exceção (ou competência vazia),
 * o sistema usa a data de emissão da nota no lugar da competência.
 */
export const excecoesCompetencia = mysqlTable(
  "excecoes_competencia",
  {
    id: serial("id").primaryKey(),
    mes: varchar("mes", { length: 3 }).notNull(),
    ano: int("ano").notNull(),
    descricao: text("descricao"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uq_excecao_mes_ano").on(table.mes, table.ano),
  ]
);

export type ExcecaoCompetencia = typeof excecoesCompetencia.$inferSelect;
export type InsertExcecaoCompetencia = typeof excecoesCompetencia.$inferInsert;

/**
 * Tenants de Teste/Homologação - excluídos da listagem de organizações
 */
export const testTenants = mysqlTable("test_tenants", {
  id: serial("id").primaryKey(),
  tenantId: varchar("tenant_id", { length: 100 }).notNull().unique(),
  nota: text("nota"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type TestTenant = typeof testTenants.$inferSelect;
export type InsertTestTenant = typeof testTenants.$inferInsert;

/**
 * Histórico mensal de uso por tenant (produtos e anúncios ativos).
 * Upsert por (tenant_id + mes + ano). Mantém histórico mensal.
 * Controle de reimportação: substitui apenas se mesmo mês, e respeita última atividade.
 */
export const tenantUsageHistory = mysqlTable(
  "tenant_usage_history",
  {
    id: serial("id").primaryKey(),
    tenantId: int("tenant_id").notNull(),
    mes: int("mes").notNull(), // 1-12
    ano: int("ano").notNull(),
    anuncios: int("anuncios").default(0),
    produtos: int("produtos").default(0),
    ultimaAtividade: timestamp("ultima_atividade"),
    importedAt: timestamp("imported_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    uniqueIndex("uq_usage_tenant_mes").on(table.tenantId, table.mes, table.ano),
    index("idx_usage_tenant").on(table.tenantId),
  ]
);

export type TenantUsageHistory = typeof tenantUsageHistory.$inferSelect;
export type InsertTenantUsageHistory = typeof tenantUsageHistory.$inferInsert;


/**
 * Import jobs - tracks background import processing
 */
export const importJobs = mysqlTable("import_jobs", {
  id: int("id").autoincrement().primaryKey(),
  type: varchar("type", { length: 50 }).notNull(), // 'vendas_diarias'
  status: mysqlEnum("status", ["pending", "processing", "completed", "failed"]).default("pending").notNull(),
  totalRows: int("total_rows").default(0).notNull(),
  processedRows: int("processed_rows").default(0).notNull(),
  errorCount: int("error_count").default(0).notNull(),
  errors: text("errors"), // JSON array of errors
  startedAt: timestamp("started_at"),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  createdBy: int("created_by"),
});

export type ImportJob = typeof importJobs.$inferSelect;
export type InsertImportJob = typeof importJobs.$inferInsert;

/**
 * Contatos de clientes - vinculados por codigo_t.
 * Um cliente pode ter múltiplos contatos.
 */
export const contatos = mysqlTable(
  "contatos",
  {
    id: serial("id").primaryKey(),
    codigoT: varchar("codigo_t", { length: 50 }).notNull(),
    nome: text("nome"),
    email: varchar("email", { length: 320 }),
    telefone: varchar("telefone", { length: 50 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    uniqueIndex("uq_contato_email_codigot").on(table.email, table.codigoT),
    index("idx_contatos_codigo_t").on(table.codigoT),
  ]
);

export type Contato = typeof contatos.$inferSelect;
export type InsertContato = typeof contatos.$inferInsert;

/**
 * Unidades de Venda TOTVS (ex: TOTVS SANTA CATARINA, TOTVS GOIAS).
 * PK: code (ex: TSL101, TCO103).
 */
export const unidadesVenda = mysqlTable("unidades_venda", {
  code: varchar("code", { length: 50 }).primaryKey(),
  name: varchar("name", { length: 200 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export type UnidadeVenda = typeof unidadesVenda.$inferSelect;
export type InsertUnidadeVenda = typeof unidadesVenda.$inferInsert;

/**
 * Contatos Internos TOTVS - ESN, DSN, GSN, GESN, GRV, DESN, etc.
 * Vinculados a uma unidade de venda.
 * Upsert por email (chave natural).
 */
export const contatosInternos = mysqlTable(
  "contatos_internos",
  {
    id: serial("id").primaryKey(),
    email: varchar("email", { length: 320 }).notNull().unique(),
    nome: text("nome"),
    telefone: varchar("telefone", { length: 50 }),
    tipo: varchar("tipo", { length: 50 }),
    cargo: text("cargo"),
    unidadeVendaCode: varchar("unidade_venda_code", { length: 50 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    index("idx_ci_tipo").on(table.tipo),
    index("idx_ci_unidade").on(table.unidadeVendaCode),
  ]
);

export type ContatoInterno = typeof contatosInternos.$inferSelect;
export type InsertContatoInterno = typeof contatosInternos.$inferInsert;

/**
 * Relacionamento N:N entre contatos internos e clientes (codigo_t).
 * Um contato interno pode atender vários clientes.
 */
export const contatosInternosClientes = mysqlTable(
  "contatos_internos_clientes",
  {
    id: serial("id").primaryKey(),
    contatoInternoId: int("contato_interno_id").notNull(),
    codigoT: varchar("codigo_t", { length: 50 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uq_ci_cliente").on(table.contatoInternoId, table.codigoT),
    index("idx_cic_codigo_t").on(table.codigoT),
    index("idx_cic_contato").on(table.contatoInternoId),
  ]
);

export type ContatoInternoCliente = typeof contatosInternosClientes.$inferSelect;
export type InsertContatoInternoCliente = typeof contatosInternosClientes.$inferInsert;

/**
 * Controle de publicação das competências mensais.
 * Competências sem registro permanecem bloqueadas por padrão.
 */
export const competenciasPublicacao = mysqlTable(
  "competencias_publicacao",
  {
    id: serial("id").primaryKey(),
    ano: int("ano").notNull(),
    mes: int("mes").notNull(),
    liberado: boolean("liberado").default(false).notNull(),
    atualizadoPor: int("atualizado_por"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    uniqueIndex("uq_competencia_publicacao").on(table.ano, table.mes),
    index("idx_competencia_publicacao_status").on(table.liberado, table.ano, table.mes),
  ]
);

export type CompetenciaPublicacao = typeof competenciasPublicacao.$inferSelect;
export type InsertCompetenciaPublicacao = typeof competenciasPublicacao.$inferInsert;

/** Integration credentials: never store the plaintext bearer token. Timestamps are UTC epoch ms. */
export const integrationApiKeys = mysqlTable("integration_api_keys", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 80 }).notNull(),
  tokenHash: varchar("token_hash", { length: 64 }).notNull(),
  tokenHint: varchar("token_hint", { length: 32 }).notNull(),
  scopesJson: text("scopes_json").notNull(),
  createdBy: int("created_by").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  lastUsedAt: bigint("last_used_at", { mode: "number" }),
  revokedAt: bigint("revoked_at", { mode: "number" }),
  revokedBy: int("revoked_by"),
}, table => [
  uniqueIndex("uq_integration_key_hash").on(table.tokenHash),
  index("idx_integration_key_creator").on(table.createdBy),
]);

/** Only import jobs created by a credential can be modified by that same credential. */
export const integrationImportJobs = mysqlTable("integration_import_jobs", {
  id: int("id").autoincrement().primaryKey(),
  keyId: int("key_id").notNull(),
  jobType: varchar("job_type", { length: 20 }).notNull(),
  jobId: varchar("job_id", { length: 100 }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, table => [
  uniqueIndex("uq_integration_import_job").on(table.jobType, table.jobId),
  index("idx_integration_job_key").on(table.keyId),
]);
