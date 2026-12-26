import { eq, and, or, like, sql, inArray, desc, asc, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import {
  InsertUser,
  users,
  clientes,
  planos,
  contratos,
  receitaContabil,
  organizacoes,
  agrupadores,
  impostos,
  unidadesVenda,
  contatosInternos,
  contatosInternosClientes,
  competenciasPublicacao,
} from "../drizzle/schema";
import { ENV } from "./_core/env";
import { normalizeClientCode } from "../shared/clientCode";
import { annotateContractContinuity } from "../shared/contractContinuity";
import { classifyOrganizationChannel, normalizeOrganizationChannel, type OrganizationChannel } from "../shared/organizationChannel";
import { buildOrganizationExternalContactsMap } from "../shared/organizationContactExport";
import { buildErpsByTenantMap } from "../shared/hubErpExport";
import {
  COMPETENCIA_START_KEY,
  MESES_ABREV,
  competenciaBrToKey,
  competenciaKey,
  competenciaKeyToBr,
  competenciaLabel,
  competenciaMesAnoToKey,
} from "../shared/competenciaPublicacao";

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

export type CompetenciaPublicacaoStatus = {
  key: string;
  ano: number;
  mes: number;
  label: string;
  liberado: boolean;
  faturamentoRegistros: number;
  receitaRegistros: number;
  vendasRegistros: number;
  updatedAt: string | null;
};

export async function getReleasedCompetenceKeys(): Promise<Set<string>> {
  const db = await getDb();
  if (!db) return new Set();
  const rows = await db
    .select({ ano: competenciasPublicacao.ano, mes: competenciasPublicacao.mes })
    .from(competenciasPublicacao)
    .where(eq(competenciasPublicacao.liberado, true));
  return new Set(rows.map((row) => competenciaKey(row.ano, row.mes)));
}

export async function getLatestReleasedCompetence(): Promise<{
  key: string;
  compet: string;
  ano: number;
  mes: number;
} | null> {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select({ ano: competenciasPublicacao.ano, mes: competenciasPublicacao.mes })
    .from(competenciasPublicacao)
    .where(eq(competenciasPublicacao.liberado, true))
    .orderBy(desc(competenciasPublicacao.ano), desc(competenciasPublicacao.mes))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const key = competenciaKey(row.ano, row.mes);
  return { key, compet: competenciaKeyToBr(key)!, ano: row.ano, mes: row.mes };
}

export async function getCompetenciasPublicacaoStatus(): Promise<CompetenciaPublicacaoStatus[]> {
  const db = await getDb();
  if (!db) return [];
  const result = await db.execute(sql.raw(`
    SELECT
      fontes.competencia,
      SUM(fontes.faturamento_registros) AS faturamento_registros,
      SUM(fontes.receita_registros) AS receita_registros,
      SUM(fontes.vendas_registros) AS vendas_registros,
      MAX(cp.liberado) AS liberado,
      MAX(cp.updated_at) AS updated_at
    FROM (
      SELECT CONCAT(SUBSTRING(compet, 4, 4), '-', SUBSTRING(compet, 1, 2)) AS competencia,
        COUNT(*) AS faturamento_registros, 0 AS receita_registros, 0 AS vendas_registros
      FROM totvs_faturamento
      WHERE compet REGEXP '^[0-9]{2}/[0-9]{4}$'
      GROUP BY compet
      UNION ALL
      SELECT CONCAT(ano, '-', LPAD(FIELD(mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'), 2, '0')),
        0, COUNT(*), 0
      FROM receita_contabil
      WHERE FIELD(mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ') > 0
      GROUP BY ano, mes
      UNION ALL
      SELECT DATE_FORMAT(dia, '%Y-%m'), 0, 0, COUNT(*)
      FROM vendas_diarias
      GROUP BY DATE_FORMAT(dia, '%Y-%m')
      UNION ALL
      SELECT CONCAT(ano, '-', LPAD(mes, 2, '0')), 0, 0, 0
      FROM competencias_publicacao
    ) fontes
    LEFT JOIN competencias_publicacao cp
      ON cp.ano = CAST(SUBSTRING(fontes.competencia, 1, 4) AS UNSIGNED)
      AND cp.mes = CAST(SUBSTRING(fontes.competencia, 6, 2) AS UNSIGNED)
    WHERE fontes.competencia >= '${COMPETENCIA_START_KEY}'
    GROUP BY fontes.competencia
    ORDER BY fontes.competencia DESC
  `));
  return (((result as any)[0] || []) as any[]).map((row) => {
    const [ano, mes] = String(row.competencia).split("-").map(Number);
    return {
      key: competenciaKey(ano, mes),
      ano,
      mes,
      label: competenciaLabel(ano, mes),
      liberado: Number(row.liberado || 0) === 1,
      faturamentoRegistros: Number(row.faturamento_registros || 0),
      receitaRegistros: Number(row.receita_registros || 0),
      vendasRegistros: Number(row.vendas_registros || 0),
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    };
  });
}

export async function setCompetenciaPublicacao(input: {
  ano: number;
  mes: number;
  liberado: boolean;
  atualizadoPor?: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(competenciasPublicacao).values({
    ano: input.ano,
    mes: input.mes,
    liberado: input.liberado,
    atualizadoPor: input.atualizadoPor,
  }).onDuplicateKeyUpdate({
    set: {
      liberado: input.liberado,
      atualizadoPor: input.atualizadoPor,
      updatedAt: new Date(),
    },
  });
  if (input.liberado) {
    await db.execute(sql`
      UPDATE competencias_publicacao
      SET liberado = true, atualizado_por = ${input.atualizadoPor || null}
      WHERE ano < ${input.ano} OR (ano = ${input.ano} AND mes <= ${input.mes})
    `);
  } else {
    await db.execute(sql`
      UPDATE competencias_publicacao
      SET liberado = false, atualizado_por = ${input.atualizadoPor || null}
      WHERE ano > ${input.ano} OR (ano = ${input.ano} AND mes >= ${input.mes})
    `);
  }
  return { key: competenciaKey(input.ano, input.mes), liberado: input.liberado };
}

export async function isRequestedCompetenceReleased(compet: string | undefined): Promise<boolean> {
  if (!compet) return true;
  const key = competenciaBrToKey(compet) || compet;
  const released = await getReleasedCompetenceKeys();
  return released.has(key);
}

// ========== IMPOSTOS HELPER ==========

/**
 * Cache do fator de desconto de impostos.
 * Fator = 1 - (soma_aliquotas_ativas / 100)
 * Ex: PIS 0.65 + COFINS 3 + INSS 2.7 + ISS 2 = 8.35% => fator = 0.9165
 */
let _fatorLiquidoCache: { value: number; ts: number } | null = null;
const CACHE_TTL = 60_000; // 1 minuto

export async function getFatorLiquido(): Promise<number> {
  if (_fatorLiquidoCache && Date.now() - _fatorLiquidoCache.ts < CACHE_TTL) {
    return _fatorLiquidoCache.value;
  }
  const db = await getDb();
  if (!db) return 0.9165; // fallback padrão
  const result = await db.execute(sql`SELECT COALESCE(SUM(aliquota), 0) as total FROM impostos WHERE ativo = 1`);
  const soma = Number((result as any)[0]?.[0]?.total || 0);
  const fator = 1 - soma / 100;
  _fatorLiquidoCache = { value: fator, ts: Date.now() };
  return fator;
}

/**
 * Invalida o cache do fator líquido (chamar ao atualizar impostos)
 */
export function invalidateFatorLiquidoCache() {
  _fatorLiquidoCache = null;
}

// ========== USER HELPERS ==========

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot upsert user: database not available");
    return;
  }
  try {
    const values: InsertUser = { openId: user.openId };
    const updateSet: Record<string, unknown> = {};
    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];
    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };
    textFields.forEach(assignNullable);
    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = "admin";
      updateSet.role = "admin";
    }
    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }
    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }
    await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

/**
 * Localiza o usuário para o login com Google, pelo e-mail verificado.
 * Se houver mais de um registro com o mesmo e-mail, prefere o que já fez login
 * (openId real) ao pré-cadastro (pending_) e, entre iguais, o mais recente.
 */
export async function getUserByEmailForLogin(email: string) {
  const db = await getDb();
  if (!db) return undefined;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return undefined;
  const rows = await db
    .select()
    .from(users)
    .where(sql`LOWER(${users.email}) = ${normalized}`)
    .orderBy(desc(users.lastSignedIn));
  if (rows.length === 0) return undefined;
  return rows.find(u => !u.openId.startsWith("pending_")) ?? rows[0];
}

/**
 * Converte um pré-cadastro (openId pending_...) em usuário ativo no primeiro
 * login, preservando o id, o perfil e os demais dados do registro.
 */
export async function activatePendingUser(userId: number, newOpenId: string): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db
    .update(users)
    .set({ openId: newOpenId })
    .where(and(eq(users.id, userId), like(users.openId, "pending_%")));
}

export async function getAllUsers() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(users).orderBy(desc(users.createdAt));
}

export async function createUser(data: { name: string; email: string; role: InsertUser["role"] }) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // Generate a placeholder openId based on email (will be replaced on first OAuth login)
  const placeholderOpenId = `pending_${data.email.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
  const existing = await db.select().from(users).where(eq(users.openId, placeholderOpenId)).limit(1);
  if (existing.length > 0) {
    throw new Error("Usuário com este email já está pré-cadastrado");
  }
  // Check if email already exists
  const existingEmail = await db.select().from(users).where(eq(users.email, data.email)).limit(1);
  if (existingEmail.length > 0) {
    throw new Error("Já existe um usuário com este email");
  }
  await db.insert(users).values({
    openId: placeholderOpenId,
    name: data.name,
    email: data.email,
    role: data.role,
    lastSignedIn: new Date(),
  });
}

export async function mergePendingUserByEmail(email: string, realOpenId: string): Promise<NonNullable<InsertUser["role"]> | null> {
  const db = await getDb();
  if (!db) return null;
  // Find any pre-registered user with this email and a pending_ openId
  const pending = await db.select().from(users)
    .where(and(eq(users.email, email), like(users.openId, 'pending_%')))
    .limit(1);
  if (pending.length === 0) return null;
  const pendingUser = pending[0];
  // Delete the pending record (the real user will be created by upsertUser)
  await db.delete(users).where(eq(users.id, pendingUser.id));
  // Return the pre-assigned role so it can be applied to the real user
  return pendingUser.role;
}

export async function deleteUser(userId: number) {
  const db = await getDb();
  if (!db) return;
  await db.delete(users).where(eq(users.id, userId));
}

export async function updateUserRole(userId: number, role: NonNullable<InsertUser["role"]>) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ role }).where(eq(users.id, userId));
}

// ========== CLIENTES HELPERS ==========

export interface ClienteListParams {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: string;
  produto?: string;
  sortBy?: string;
  sortDir?: "asc" | "desc";
  filter?: "lexos" | "todos";
  statusFilter?: "ativos" | "todos";
  organizacaoId?: string;
  inconsistencia?: string;
  produtoFilter?: string;
  tipoPlanoFilter?: string[];
  agrupadorFilter?: string[];
  planoFilter?: string[];
  dataContratacaoDe?: string;
  dataContratacaoAte?: string;
  tipoFaturamento?: 'liquido' | 'bruto';
  fatCompet?: string;
}

export async function getClientesList(params: ClienteListParams) {
  const db = await getDb();
  if (!db) return { data: [], total: 0 };

  const page = params.page || 1;
  const pageSize = params.pageSize || 50;
  const offset = (page - 1) * pageSize;
  const releasedKeys = await getReleasedCompetenceKeys();
  const latestReleasedKey = Array.from(releasedKeys).sort().at(-1) || null;
  const requestedCompetKey = competenciaBrToKey(params.fatCompet);
  const selectedCompetKey = requestedCompetKey && releasedKeys.has(requestedCompetKey) ? requestedCompetKey : latestReleasedKey;
  const latestReleasedCompet = selectedCompetKey ? competenciaKeyToBr(selectedCompetKey) : null;
  const latestReleasedMes = selectedCompetKey ? Number(selectedCompetKey.slice(5, 7)) : null;
  const latestReleasedAno = selectedCompetKey ? Number(selectedCompetKey.slice(0, 4)) : null;
  const latestReleasedMesAbrev = latestReleasedMes ? MESES_ABREV[latestReleasedMes - 1] : null;
  const latestReleasedLastDay = latestReleasedAno && latestReleasedMes
    ? new Date(Date.UTC(latestReleasedAno, latestReleasedMes, 0)).toISOString().slice(0, 10)
    : "2000-01-01";

  // Build WHERE clause
  let whereClause = sql`1=1`;
  if (params.search) {
    const searchPattern = `%${params.search}%`;
    // Normalize CNPJ: strip dots, dashes, slashes for comparison
    const normalizedSearch = params.search.replace(/[.\-\/]/g, '');
    const cnpjPattern = `%${normalizedSearch}%`;
    whereClause = sql`(
      c.codigo_t LIKE ${searchPattern}
      OR c.nome LIKE ${searchPattern}
      OR c.nome_fantasia LIKE ${searchPattern}
      OR REPLACE(REPLACE(REPLACE(c.cnpj, '.', ''), '-', ''), '/', '') LIKE ${cnpjPattern}
      OR EXISTS (
        SELECT 1 FROM organizacoes org_s
        WHERE org_s.codigo_t = c.codigo_t
        AND org_s.organizacao LIKE ${searchPattern}
      )
    )`;
  }

  // Lexos filter: client has contrato linked to plano cadastrado OR faturamento of plano cadastrado (any month) OR receita contábil (any month)
  if (params.filter === "lexos" || params.filter === undefined) {
    const lexosCondition = sql`(
      EXISTS (
        SELECT 1 FROM contratos ct_f
        JOIN planos p_f ON p_f.codigo_produto = ct_f.codigo_produto
        WHERE ct_f.codigo_t = c.codigo_t
      )
      OR EXISTS (
        SELECT 1 FROM totvs_faturamento tf_f
        JOIN planos p_tf ON p_tf.codigo_produto = tf_f.produto
        WHERE tf_f.cliente_fatu = c.codigo_t
      )
      OR EXISTS (SELECT 1 FROM receita_contabil rc WHERE rc.codigo_t = c.codigo_t)
    )`;
    whereClause = sql`${whereClause} AND ${lexosCondition}`;
  }

  // Status filter: client is "ativo" if has:
  // 1. Contrato ativo linked to plano cadastrado, OR
  // 2. Faturamento no último mês de faturamento disponível na base (de produto com plano), OR
  // 3. Receita contábil no último mês de receita disponível na base
  // Skip for certain inconsistencies that by definition may not have active contracts
  if ((params.statusFilter === "ativos" || params.statusFilter === undefined) && params.inconsistencia !== 'receitaSemContrato' && params.inconsistencia !== 'pedidosSemReceita' && params.inconsistencia !== 'faturamentoSemReceita' && params.inconsistencia !== 'receitaSemFaturamento' && params.inconsistencia !== 'divergenciaFatReceita') {
    const ativosCondition = sql`(
      EXISTS (
        SELECT 1 FROM contratos ct_a
        JOIN planos p_a ON p_a.codigo_produto = ct_a.codigo_produto
        WHERE ct_a.codigo_t = c.codigo_t AND ct_a.status_contrato = 'ATIVO'
      )
      OR EXISTS (
        SELECT 1 FROM totvs_faturamento tf_a
        JOIN planos p_tfa ON p_tfa.codigo_produto = tf_a.produto
        WHERE tf_a.cliente_fatu = c.codigo_t
        AND tf_a.compet = ${latestReleasedCompet || ""}
      )
      OR EXISTS (
        SELECT 1 FROM receita_contabil rc_a
        WHERE rc_a.codigo_t = c.codigo_t
        AND rc_a.mes = ${latestReleasedMesAbrev || ""}
        AND rc_a.ano = ${latestReleasedAno || 0}
      )
    )`;
    whereClause = sql`${whereClause} AND ${ativosCondition}`;
  }

  // Organization filter: only clients linked to a specific organization
  if (params.organizacaoId) {
    const orgCondition = sql`EXISTS (
      SELECT 1 FROM organizacoes o_f WHERE o_f.codigo_t = c.codigo_t AND o_f.organizacao_id = ${params.organizacaoId}
    )`;
    whereClause = sql`${whereClause} AND ${orgCondition}`;
  }

  // Inconsistency filter: apply server-side
  if (params.inconsistencia && params.inconsistencia !== 'none') {
    if (params.inconsistencia === 'semReceita') {
      whereClause = sql`${whereClause} AND EXISTS (
        SELECT 1 FROM contratos ct_ir
        JOIN planos p_ir ON p_ir.codigo_produto = ct_ir.codigo_produto
        WHERE ct_ir.codigo_t = c.codigo_t AND ct_ir.status_contrato = 'ATIVO'
      ) AND NOT EXISTS (
        SELECT 1 FROM receita_contabil rc_ir WHERE rc_ir.codigo_t = c.codigo_t
      )`;
    } else if (params.inconsistencia === 'semPlanoPrincipal') {
      whereClause = sql`${whereClause} AND EXISTS (
        SELECT 1 FROM contratos ct_ip
        JOIN planos p_ip2 ON p_ip2.codigo_produto = ct_ip.codigo_produto
        WHERE ct_ip.codigo_t = c.codigo_t AND ct_ip.status_contrato = 'ATIVO'
      ) AND NOT EXISTS (
        SELECT 1 FROM contratos ct2_ip
        JOIN planos p_ip ON p_ip.codigo_produto = ct2_ip.codigo_produto
        WHERE ct2_ip.codigo_t = c.codigo_t
        AND ct2_ip.status_contrato = 'ATIVO'
        AND (p_ip.tipo_contrato LIKE '%Lexos RP%' OR p_ip.tipo_contrato LIKE '%Lexos HUB Principal%' OR p_ip.tipo_contrato = 'Lexos ERP' OR p_ip.tipo_contrato LIKE '%Lexus RP%' OR p_ip.tipo_contrato LIKE '%Lexus HUB Principal%' OR p_ip.tipo_contrato LIKE '%Lexus Hub Principal%')
      ) AND EXISTS (
        SELECT 1 FROM contratos ct3_ip
        JOIN planos p3_ip ON p3_ip.codigo_produto = ct3_ip.codigo_produto
        WHERE ct3_ip.codigo_t = c.codigo_t
        AND ct3_ip.status_contrato = 'ATIVO'
        AND p3_ip.agrupador != 'CNPJ Adicional' AND p3_ip.agrupador NOT LIKE '%CNPJ Adicional%'
      )`;
    } else if (params.inconsistencia === 'hubSemTenant') {
      whereClause = sql`${whereClause} AND EXISTS (
        SELECT 1 FROM contratos ct_it
        JOIN planos p_it ON p_it.codigo_produto = ct_it.codigo_produto
        WHERE ct_it.codigo_t = c.codigo_t
        AND ct_it.status_contrato = 'ATIVO'
        AND (p_it.produto LIKE '%HUB%' OR p_it.produto LIKE '%Hub%')
      ) AND NOT EXISTS (
        SELECT 1 FROM organizacoes o_it
        WHERE o_it.codigo_t = c.codigo_t
        AND o_it.tenant_id IS NOT NULL
      )`;
    } else if (params.inconsistencia === 'hubSemPedidoColeta') {
      whereClause = sql`${whereClause} AND EXISTS (
        SELECT 1 FROM contratos ct_ic
        JOIN planos p_ic ON p_ic.codigo_produto = ct_ic.codigo_produto
        WHERE ct_ic.codigo_t = c.codigo_t
        AND ct_ic.status_contrato = 'ATIVO'
        AND (p_ic.produto LIKE '%HUB%' OR p_ic.produto LIKE '%Hub%')
        AND p_ic.agrupador != 'CNPJ Adicional' AND p_ic.agrupador NOT LIKE '%CNPJ Adicional%'
      ) AND NOT EXISTS (
        SELECT 1 FROM contratos ct2_ic
        JOIN planos p2_ic ON p2_ic.codigo_produto = ct2_ic.codigo_produto
        WHERE ct2_ic.codigo_t = c.codigo_t
        AND ct2_ic.status_contrato = 'ATIVO'
        AND p2_ic.agrupador = 'Pedido Coleta'
      )`;
    } else if (params.inconsistencia === 'receitaSemContrato') {
      // Temporal logic: verifica se no último mês de receita o cliente tinha contrato ativo
      whereClause = sql`${whereClause} AND EXISTS (
        SELECT 1 FROM receita_contabil rc_rsc
        WHERE rc_rsc.codigo_t = c.codigo_t
        AND rc_rsc.mes = ${latestReleasedMesAbrev || ""}
        AND rc_rsc.ano = ${latestReleasedAno || 0}
        AND rc_rsc.valor > 0
      ) AND NOT EXISTS (
        SELECT 1 FROM contratos ct_rsc
        JOIN planos p_rsc ON p_rsc.codigo_produto = ct_rsc.codigo_produto
        WHERE ct_rsc.codigo_t = c.codigo_t
        AND ct_rsc.data_assinatura_item <= ${latestReleasedLastDay}
        AND (
          ct_rsc.status_contrato NOT IN ('CANCELADO', 'SUSPENSO')
          OR ct_rsc.data_situacao > ${latestReleasedLastDay}
        )
      )`;
    } else if (params.inconsistencia === 'pedidosSemReceita') {
      whereClause = sql`${whereClause} AND EXISTS (
        SELECT 1 FROM organizacoes o_psr
        WHERE o_psr.codigo_t = c.codigo_t AND o_psr.tenant_id IS NOT NULL
      ) AND EXISTS (
        SELECT 1 FROM organizacoes o_psr2
        JOIN vendas_diarias vd_psr ON vd_psr.tenant_id = o_psr2.tenant_id
        WHERE o_psr2.codigo_t = c.codigo_t
        AND DATE_FORMAT(vd_psr.dia, '%Y-%m') = ${selectedCompetKey || ""}
        AND vd_psr.pedidos > 0
      ) AND NOT EXISTS (
        SELECT 1 FROM receita_contabil rc_psr
        WHERE rc_psr.codigo_t = c.codigo_t
        AND rc_psr.mes = ${latestReleasedMesAbrev || ""}
        AND rc_psr.ano = ${latestReleasedAno || 0}
        AND rc_psr.valor > 0
      ) AND EXISTS (
        SELECT 1 FROM contratos ct_psr
        JOIN planos p_psr ON p_psr.codigo_produto = ct_psr.codigo_produto
        WHERE ct_psr.codigo_t = c.codigo_t
        AND ct_psr.data_assinatura_item <= ${latestReleasedLastDay}
      )`;
    } else if (params.inconsistencia === 'faturamentoSemReceita') {
      // Clientes com faturamento no último mês de receita contábil mas sem receita contábil nesse mês
      whereClause = sql`${whereClause} AND EXISTS (
        SELECT 1 FROM totvs_faturamento tf_fsr
        JOIN planos p_fsr ON p_fsr.codigo_produto = tf_fsr.produto
        WHERE tf_fsr.cliente_fatu = c.codigo_t
        AND tf_fsr.compet = ${latestReleasedCompet || ""}
        AND CAST(tf_fsr.val_total AS DECIMAL(14,2)) > 0
      ) AND NOT EXISTS (
        SELECT 1 FROM receita_contabil rc_fsr
        WHERE rc_fsr.codigo_t = c.codigo_t
        AND rc_fsr.mes = ${latestReleasedMesAbrev || ""}
        AND rc_fsr.ano = ${latestReleasedAno || 0}
        AND rc_fsr.valor > 0
      )`;
    } else if (params.inconsistencia === 'receitaSemFaturamento') {
      // Clientes com receita contábil no último mês mas sem faturamento nesse mês
      whereClause = sql`${whereClause} AND EXISTS (
        SELECT 1 FROM receita_contabil rc_rsf
        WHERE rc_rsf.codigo_t = c.codigo_t
        AND rc_rsf.mes = ${latestReleasedMesAbrev || ""}
        AND rc_rsf.ano = ${latestReleasedAno || 0}
        AND rc_rsf.valor > 0
      ) AND NOT EXISTS (
        SELECT 1 FROM totvs_faturamento tf_rsf
        JOIN planos p_rsf ON p_rsf.codigo_produto = tf_rsf.produto
        WHERE tf_rsf.cliente_fatu = c.codigo_t
        AND tf_rsf.compet = ${latestReleasedCompet || ""}
        AND CAST(tf_rsf.val_total AS DECIMAL(14,2)) > 0
      )`;
    } else if (params.inconsistencia === 'fatSemOrg') {
      // Cliente com faturamento de planos Lexos (qualquer mês) sem vínculo com organização
      whereClause = sql`${whereClause} AND EXISTS (
        SELECT 1 FROM totvs_faturamento tf_fso
        JOIN planos p_fso ON p_fso.codigo_produto = tf_fso.produto
        WHERE tf_fso.cliente_fatu = c.codigo_t
        AND CAST(tf_fso.val_total AS DECIMAL(14,2)) > 0
      ) AND NOT EXISTS (
        SELECT 1 FROM organizacoes o_fso WHERE o_fso.codigo_t = c.codigo_t
      )`;
    } else if (params.inconsistencia === 'contratoSemOrg') {
      // Cliente com contrato ativo sem vínculo com organização
      whereClause = sql`${whereClause} AND EXISTS (
        SELECT 1 FROM contratos ct_cso
        JOIN planos p_cso ON p_cso.codigo_produto = ct_cso.codigo_produto
        WHERE ct_cso.codigo_t = c.codigo_t AND ct_cso.status_contrato = 'ATIVO'
      ) AND NOT EXISTS (
        SELECT 1 FROM organizacoes o_cso WHERE o_cso.codigo_t = c.codigo_t
      )`;
    } else if (params.inconsistencia === 'naoEncontradoTotvs') {
      // Cliente não encontrado TOTVS
      whereClause = sql`${whereClause} AND EXISTS (
        SELECT 1 FROM client_inconsistencies ci_net
        WHERE ci_net.codigo_t = c.codigo_t
        AND ci_net.type = 'client_not_found'
        AND ci_net.resolved_at IS NULL
      )`;
    } else if (params.inconsistencia === 'divergenciaFatReceita') {
      // Clientes com divergência entre faturamento e receita contábil no mês selecionado
      // Usa latestCompet (já calculado mais abaixo) - precisamos calcular aqui também
      const excecoesSetDiv = await getExcecoesCompetenciaSet();
      const competEfetivaDiv = buildCompetenciaEfetivaSQL(excecoesSetDiv);
      const fatorDiv = await getFatorLiquido();
      const fatColDiv = params.tipoFaturamento === 'liquido' ? `(CAST(tf_div.val_total AS DECIMAL(14,2)) * ${fatorDiv})` : 'CAST(tf_div.val_total AS DECIMAL(14,2))';
      // Determine the month to compare
      const compDiv = latestReleasedCompet;
      if (compDiv) {
        const mesNumDiv = compDiv.split('/')[0];
        const anoDiv = compDiv.split('/')[1];
        const mesesAbrev = ['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];
        const mesAbrevDiv = mesesAbrev[parseInt(mesNumDiv, 10) - 1] || 'JAN';
        const dupExclDiv = buildDuplicateExclusionSQL('tf_div');
        // Has both faturamento AND receita, but values differ by more than 10%
        whereClause = sql`${whereClause} AND EXISTS (
          SELECT 1 FROM totvs_faturamento tf_div
          JOIN planos p_div ON p_div.codigo_produto = tf_div.produto
          WHERE tf_div.cliente_fatu = c.codigo_t
          AND (${sql.raw(competEfetivaDiv.replace(/tf\./g, 'tf_div.'))}) = ${compDiv}
          AND ${sql.raw(dupExclDiv)}
        ) AND EXISTS (
          SELECT 1 FROM receita_contabil rc_div
          WHERE rc_div.codigo_t = c.codigo_t
          AND rc_div.ano = ${anoDiv}
          AND rc_div.mes = ${mesAbrevDiv}
          AND rc_div.valor > 0
        ) AND ABS(
          (SELECT COALESCE(SUM(${sql.raw(fatColDiv)}), 0)
           FROM totvs_faturamento tf_div
           JOIN planos p_div ON p_div.codigo_produto = tf_div.produto
           WHERE tf_div.cliente_fatu = c.codigo_t
           AND (${sql.raw(competEfetivaDiv.replace(/tf\./g, 'tf_div.'))}) = ${compDiv}
           AND ${sql.raw(dupExclDiv)})
          -
          (SELECT COALESCE(SUM(rc_div2.valor), 0)
           FROM receita_contabil rc_div2
           WHERE rc_div2.codigo_t = c.codigo_t
           AND rc_div2.ano = ${anoDiv}
           AND rc_div2.mes = ${mesAbrevDiv})
        ) > 0.10 * GREATEST(
          (SELECT COALESCE(SUM(${sql.raw(fatColDiv)}), 0)
           FROM totvs_faturamento tf_div
           JOIN planos p_div ON p_div.codigo_produto = tf_div.produto
           WHERE tf_div.cliente_fatu = c.codigo_t
           AND (${sql.raw(competEfetivaDiv.replace(/tf\./g, 'tf_div.'))}) = ${compDiv}
           AND ${sql.raw(dupExclDiv)}),
          (SELECT COALESCE(SUM(rc_div2.valor), 0)
           FROM receita_contabil rc_div2
           WHERE rc_div2.codigo_t = c.codigo_t
           AND rc_div2.ano = ${anoDiv}
           AND rc_div2.mes = ${mesAbrevDiv}),
          0.01
        )`;
      }
    }
  }

  // Product filter: filter by produto from planos table
  if (params.produtoFilter && params.produtoFilter !== 'todos') {
    if (params.produtoFilter === 'nao_identificado') {
      // Clients with active/trocado contracts but none matching a known produto
      const naoIdentificadoCondition = sql`EXISTS (
        SELECT 1 FROM contratos ct_pf WHERE ct_pf.codigo_t = c.codigo_t AND ct_pf.status_contrato = 'ATIVO'
      ) AND NOT EXISTS (
        SELECT 1 FROM contratos ct_pf2
        JOIN planos p_pf ON p_pf.codigo_produto = ct_pf2.codigo_produto
        WHERE ct_pf2.codigo_t = c.codigo_t
        AND ct_pf2.status_contrato = 'ATIVO'
        AND p_pf.produto IS NOT NULL AND p_pf.produto != ''
      )`;
      whereClause = sql`${whereClause} AND ${naoIdentificadoCondition}`;
    } else {
      // Filter clients that have at least one active/trocado contract with the given produto
      const produtoCondition = sql`EXISTS (
        SELECT 1 FROM contratos ct_pf3
        JOIN planos p_pf3 ON p_pf3.codigo_produto = ct_pf3.codigo_produto
        WHERE ct_pf3.codigo_t = c.codigo_t
        AND ct_pf3.status_contrato = 'ATIVO'
        AND p_pf3.produto = ${params.produtoFilter}
      )`;
      whereClause = sql`${whereClause} AND ${produtoCondition}`;
    }
  }

  // Tipo Plano filter (multi-select): clients with at least one active contract matching any selected tipo_contrato
  if (params.tipoPlanoFilter && params.tipoPlanoFilter.length > 0) {
    // Build IN clause dynamically
    const tipoValues = params.tipoPlanoFilter;
    let tipoInClause = sql`(`;
    tipoValues.forEach((val, idx) => {
      tipoInClause = idx === 0 ? sql`${tipoInClause}${val}` : sql`${tipoInClause}, ${val}`;
    });
    tipoInClause = sql`${tipoInClause})`;
    const tipoCondition = sql`EXISTS (
      SELECT 1 FROM contratos ct_tp
      JOIN planos p_tp ON p_tp.codigo_produto = ct_tp.codigo_produto
      WHERE ct_tp.codigo_t = c.codigo_t
      AND ct_tp.status_contrato = 'ATIVO'
      AND p_tp.tipo_contrato IN ${tipoInClause}
    )`;
    whereClause = sql`${whereClause} AND ${tipoCondition}`;
  }

  // Agrupador filter (multi-select): clients with at least one active contract matching any selected agrupador
  if (params.agrupadorFilter && params.agrupadorFilter.length > 0) {
    const agrupValues = params.agrupadorFilter;
    let agrupInClause = sql`(`;
    agrupValues.forEach((val, idx) => {
      agrupInClause = idx === 0 ? sql`${agrupInClause}${val}` : sql`${agrupInClause}, ${val}`;
    });
    agrupInClause = sql`${agrupInClause})`;
    const agrupCondition = sql`EXISTS (
      SELECT 1 FROM contratos ct_ag
      JOIN planos p_ag ON p_ag.codigo_produto = ct_ag.codigo_produto
      WHERE ct_ag.codigo_t = c.codigo_t
      AND ct_ag.status_contrato = 'ATIVO'
      AND p_ag.agrupador IN ${agrupInClause}
    )`;
    whereClause = sql`${whereClause} AND ${agrupCondition}`;
  }

  // Plano filter (multi-select)
  if (params.planoFilter && params.planoFilter.length > 0) {
    const planoValues = params.planoFilter;
    let planoInClause = sql`(`;
    planoValues.forEach((val, idx) => {
      planoInClause = idx === 0 ? sql`${planoInClause}${val}` : sql`${planoInClause}, ${val}`;
    });
    planoInClause = sql`${planoInClause})`;
    const planoCondition = sql`EXISTS (
      SELECT 1 FROM contratos ct_pl
      JOIN planos p_pl ON p_pl.codigo_produto = ct_pl.codigo_produto
      WHERE ct_pl.codigo_t = c.codigo_t
      AND ct_pl.status_contrato = 'ATIVO'
      AND p_pl.plano IN ${planoInClause}
    )`;
    whereClause = sql`${whereClause} AND ${planoCondition}`;
  }

  // Data Contratação filter (date range)
  // Data contratação = MIN(data_assinatura_item) dos contratos com tipo contrato vinculado (JOIN planos)
  if (params.dataContratacaoDe) {
    const dataContratacaoDeCondition = sql`(
      SELECT MIN(ct_dc.data_assinatura_item)
      FROM contratos ct_dc
      JOIN planos p_dc ON p_dc.codigo_produto = ct_dc.codigo_produto
      WHERE ct_dc.codigo_t = c.codigo_t
    ) >= ${params.dataContratacaoDe}`;
    whereClause = sql`${whereClause} AND ${dataContratacaoDeCondition}`;
  }
  if (params.dataContratacaoAte) {
    const dataContratacaoAteCondition = sql`(
      SELECT MIN(ct_dca.data_assinatura_item)
      FROM contratos ct_dca
      JOIN planos p_dca ON p_dca.codigo_produto = ct_dca.codigo_produto
      WHERE ct_dca.codigo_t = c.codigo_t
    ) <= ${params.dataContratacaoAte}`;
    whereClause = sql`${whereClause} AND ${dataContratacaoAteCondition}`;
  }

  // Count total
  const countResult = await db.execute(sql`
    SELECT COUNT(*) as total FROM clientes c WHERE ${whereClause}
  `);
  const total = Number((countResult as any)[0]?.[0]?.total || 0);

  // Total MRR (sum of valor_contrato for all filtered clients, not just current page)
  const mrrResult = await db.execute(sql`
    SELECT COALESCE(SUM(mrr_sub.valor_contrato), 0) as total_mrr
    FROM (
      SELECT (
        SELECT COALESCE(SUM(ct_mrr.valor_total_contrato), 0)
        FROM contratos ct_mrr
        JOIN planos p_mrr ON p_mrr.codigo_produto = ct_mrr.codigo_produto
        WHERE ct_mrr.codigo_t = c.codigo_t
        AND ct_mrr.status_contrato = 'ATIVO'
        AND p_mrr.agrupador NOT IN ('Pedido Coleta', 'Pedido Full')
      ) as valor_contrato
      FROM clientes c
      WHERE ${whereClause}
    ) as mrr_sub
  `);
  const totalMRR = Number((mrrResult as any)[0]?.[0]?.total_mrr || 0);

  // Total Faturamento (sum only for the selected/last available compet)
  const excecoesSetList = await getExcecoesCompetenciaSet();
  const competEfetivaList = buildCompetenciaEfetivaSQL(excecoesSetList);
  const availableMonthsClientResult = await db.execute(sql.raw(`
    SELECT DISTINCT (${competEfetivaList}) as compet_efetiva FROM totvs_faturamento tf
    JOIN planos p ON p.codigo_produto = tf.produto
    WHERE (${competEfetivaList}) IS NOT NULL AND (${competEfetivaList}) != ''
    ORDER BY SUBSTRING(compet_efetiva, 4, 4) DESC, SUBSTRING(compet_efetiva, 1, 2) DESC
  `));
  const availableFatMonths: string[] = ((availableMonthsClientResult as any)[0] || [])
    .map((r: any) => r.compet_efetiva)
    .filter((compet: string) => releasedKeys.has(competenciaBrToKey(compet) || ""));
  const latestCompet = latestReleasedCompet;
  const fatorLiq = await getFatorLiquido();
  const fatCol = params.tipoFaturamento === 'liquido' ? `(CAST(tf.val_total AS DECIMAL(14,2)) * ${fatorLiq})` : 'CAST(tf.val_total AS DECIMAL(14,2))';
  let totalReceita = 0;
  let receitaMes: string | null = null;
  if (latestCompet) {
    // First get the list of client codes matching the filter
    const clientCodesResult = await db.execute(sql`SELECT c.codigo_t FROM clientes c WHERE ${whereClause}`);
    const clientCodes = ((clientCodesResult as any)[0] || []).map((r: any) => r.codigo_t).filter(Boolean);
    if (clientCodes.length > 0) {
      const clientCodesStr = clientCodes.map((c: string) => `'${c.replace(/'/g, "''")}'`).join(',');
      const dupExcl = buildDuplicateExclusionSQL('tf');
      const fatTotalResult = await db.execute(sql.raw(`
        SELECT COALESCE(SUM(${fatCol}), 0) as total_fat
        FROM totvs_faturamento tf
        JOIN planos p ON p.codigo_produto = tf.produto
        WHERE (${competEfetivaList}) = '${latestCompet}'
        AND tf.cliente_fatu IN (${clientCodesStr})
        AND ${dupExcl}
      `));
      totalReceita = Number((fatTotalResult as any)[0]?.[0]?.total_fat || 0);
    }
    receitaMes = latestCompet;
  }

  // Main query
  const result = await db.execute(sql`
    SELECT 
      c.codigo_t,
      c.nome,
      c.nome_fantasia,
      c.mrr_real,
      c.unidade,
      c.cnpj,
      c.ativo,
      CASE 
        WHEN EXISTS (
          SELECT 1 FROM contratos ct
          JOIN planos p_sc ON p_sc.codigo_produto = ct.codigo_produto
          WHERE ct.codigo_t = c.codigo_t 
          AND ct.status_contrato = 'ATIVO'
        ) THEN 'Ativo'
        ELSE 'Inativo'
      END as status_calculado,
      (
        SELECT GROUP_CONCAT(DISTINCT p.produto SEPARATOR ' / ')
        FROM contratos ct2
        JOIN planos p ON p.codigo_produto = ct2.codigo_produto
        WHERE ct2.codigo_t = c.codigo_t
        AND ct2.status_contrato = 'ATIVO'
      ) as produtos,
      (
        SELECT GROUP_CONCAT(DISTINCT p.agrupador SEPARATOR ' / ')
        FROM contratos ct2
        JOIN planos p ON p.codigo_produto = ct2.codigo_produto
        WHERE ct2.codigo_t = c.codigo_t
        AND ct2.status_contrato = 'ATIVO'
      ) as agrupadores_list,
      (
        SELECT GROUP_CONCAT(DISTINCT p.tipo_contrato SEPARATOR ' / ')
        FROM contratos ct2
        JOIN planos p ON p.codigo_produto = ct2.codigo_produto
        WHERE ct2.codigo_t = c.codigo_t
        AND ct2.status_contrato = 'ATIVO'
      ) as tipos_contrato,
      (
        SELECT COALESCE(SUM(ct3.valor_total_contrato), 0)
        FROM contratos ct3
        JOIN planos p3 ON p3.codigo_produto = ct3.codigo_produto
        WHERE ct3.codigo_t = c.codigo_t
        AND ct3.status_contrato = 'ATIVO'
        AND p3.agrupador NOT IN ('Pedido Coleta', 'Pedido Full')
      ) as valor_contrato,
      (
        SELECT MIN(ct4.data_assinatura_item)
        FROM contratos ct4
        JOIN planos p4 ON p4.codigo_produto = ct4.codigo_produto
        WHERE ct4.codigo_t = c.codigo_t
      ) as data_contratacao,
      (
        SELECT COALESCE(SUM(ct5.valor_total_contrato), 0)
        FROM contratos ct5
        JOIN planos p5 ON p5.codigo_produto = ct5.codigo_produto
        WHERE ct5.codigo_t = c.codigo_t
        AND ct5.status_contrato = 'ATIVO'
        AND p5.agrupador = 'Pedido Full'
      ) as pedido_full,
      (
        SELECT p6.plano
        FROM contratos ct6
        JOIN planos p6 ON p6.codigo_produto = ct6.codigo_produto
        WHERE ct6.codigo_t = c.codigo_t
        AND p6.plano IS NOT NULL AND p6.plano != ''
        ORDER BY FIELD(ct6.status_contrato, 'ATIVO', 'TROCADO', 'SUSPENSO', 'CANCELADO'), ct6.data_assinatura_item DESC
        LIMIT 1
      ) as plano,
      (
        SELECT COALESCE(SUM(ct7.valor_total_contrato), 0)
        FROM contratos ct7
        JOIN planos p7 ON p7.codigo_produto = ct7.codigo_produto
        WHERE ct7.codigo_t = c.codigo_t
        AND ct7.status_contrato = 'ATIVO'
        AND p7.agrupador = 'Pedido Coleta'
      ) as pedido_coleta,
      (
        SELECT COUNT(DISTINCT o2.codigo_t) - 1
        FROM organizacoes o1
        JOIN organizacoes o2 ON o2.organizacao_id = o1.organizacao_id
        WHERE o1.codigo_t = c.codigo_t
        AND o2.codigo_t IS NOT NULL
      ) as org_outros_clientes,
      (
        SELECT COALESCE(SUM(${sql.raw(fatCol.replace(/tf\./g, 'tf_fat.'))}), 0)
        FROM totvs_faturamento tf_fat
        JOIN planos p_fat ON p_fat.codigo_produto = tf_fat.produto
        WHERE tf_fat.cliente_fatu = c.codigo_t
        AND (${sql.raw(competEfetivaList.replace(/tf\./g, 'tf_fat.'))}) = ${latestCompet || ''}
        AND ${sql.raw(buildDuplicateExclusionSQL('tf_fat'))}
      ) as faturamento,
      (
        SELECT COUNT(*) > 0
        FROM client_inconsistencies ci_nf
        WHERE ci_nf.codigo_t = c.codigo_t
        AND ci_nf.type = 'client_not_found'
        AND ci_nf.resolved_at IS NULL
      ) as nao_encontrado_totvs,
      (
        SELECT COALESCE(SUM(rc.valor), 0)
        FROM receita_contabil rc
        WHERE rc.codigo_t = c.codigo_t
        AND rc.ano = ${latestCompet ? latestCompet.split('/')[1] : ''}
        AND rc.mes = ${latestCompet ? (['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'][parseInt(latestCompet.split('/')[0], 10) - 1] || '') : ''}
      ) as receita_contabil
    FROM clientes c
    WHERE ${whereClause}
    ORDER BY ${params.sortBy === 'codigo_t' ? sql`c.codigo_t` : params.sortBy === 'mrr_real' ? sql`c.mrr_real` : params.sortBy === 'valor_contrato' ? sql`valor_contrato` : params.sortBy === 'data_contratacao' ? sql`data_contratacao` : params.sortBy === 'faturamento' ? sql`faturamento` : sql`c.nome`} ${params.sortDir === 'desc' ? sql`DESC` : sql`ASC`}
    LIMIT ${pageSize} OFFSET ${offset}
  `);

  const data = (result as any)[0] || [];
  return { data, total, totalMRR, totalReceita, receitaMes, availableFatMonths };
}

export async function getClienteDetail(codigoT: string, tipoFaturamento: 'liquido' | 'bruto' = 'bruto') {
  const db = await getDb();
  if (!db) return null;
  const releasedKeys = await getReleasedCompetenceKeys();
  const fatorLiqDetail = await getFatorLiquido();
  const excecoesSetDetail = await getExcecoesCompetenciaSet();
  const competEfetivaDetail = buildCompetenciaEfetivaSQL(excecoesSetDetail);
  const fatColDetail = tipoFaturamento === 'liquido' ? `(CAST(tf.val_total AS DECIMAL(14,2)) * ${fatorLiqDetail})` : 'CAST(tf.val_total AS DECIMAL(14,2))';

  // Get faturamento by month (from totvs_faturamento, only products registered in planos/tipo contrato)
  const fatResult = await db.execute(sql.raw(`
    SELECT 
      (${competEfetivaDetail}) as compet_efetiva,
      SUM(${fatColDetail}) as total
    FROM totvs_faturamento tf
    JOIN planos p ON p.codigo_produto = tf.produto
    WHERE tf.cliente_fatu = '${codigoT}'
    AND (${competEfetivaDetail}) IS NOT NULL AND (${competEfetivaDetail}) != ''
    AND ${buildDuplicateExclusionSQL('tf')}
    GROUP BY compet_efetiva
    ORDER BY SUBSTRING(compet_efetiva, 4, 4) ASC, SUBSTRING(compet_efetiva, 1, 2) ASC
  `));
  const faturamento = ((fatResult as any)[0] || [])
    .filter((r: any) => releasedKeys.has(competenciaBrToKey(r.compet_efetiva) || ""))
    .map((r: any) => {
    const parts = (r.compet_efetiva || '').split('/');
    const monthNum = parseInt(parts[0] || '0', 10);
    const ano = parseInt(parts[1] || '0', 10);
    const MONTHS = ['', 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];
    return { mes: MONTHS[monthNum] || parts[0], ano, valor: Number(r.total || 0) };
  });

  // Get faturamento by month AND agrupador (for tooltip breakdown)
  const fatByAgrupadorResult = await db.execute(sql.raw(`
    SELECT 
      (${competEfetivaDetail}) as compet_efetiva,
      p.agrupador,
      SUM(${fatColDetail}) as total
    FROM totvs_faturamento tf
    JOIN planos p ON p.codigo_produto = tf.produto
    WHERE tf.cliente_fatu = '${codigoT}'
    AND (${competEfetivaDetail}) IS NOT NULL AND (${competEfetivaDetail}) != ''
    AND ${buildDuplicateExclusionSQL('tf')}
    GROUP BY compet_efetiva, p.agrupador
    ORDER BY SUBSTRING(compet_efetiva, 4, 4) ASC, SUBSTRING(compet_efetiva, 1, 2) ASC
  `));
  const faturamentoByAgrupador = ((fatByAgrupadorResult as any)[0] || [])
    .filter((r: any) => releasedKeys.has(competenciaBrToKey(r.compet_efetiva) || ""))
    .map((r: any) => {
    const parts = (r.compet_efetiva || '').split('/');
    const monthNum = parseInt(parts[0] || '0', 10);
    const ano = parseInt(parts[1] || '0', 10);
    const MONTHS = ['', 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];
    return { mes: MONTHS[monthNum] || parts[0], ano, agrupador: r.agrupador || 'Outros', total: Number(r.total || 0) };
  });

  // Get organizacao (tenant_id)
  const org = await db
    .select()
    .from(organizacoes)
    .where(eq(organizacoes.codigoT, codigoT))
    .limit(1);

  // Get contratos ativos with tipo_contrato and agrupador from planos
  // Only show contracts that have a linked plan (INNER JOIN filters out unlinked ones)
  const contratosAtivosRaw = await db.execute(sql`
    SELECT 
      ct.id,
      ct.codigo_t,
      ct.numero_contrato as numeroContrato,
      p.agrupador as agrupador,
      ct.codigo_produto as codigoProduto,
      ct.descricao_produto as descricaoProduto,
      ct.valor_total_contrato as valorTotalContrato,
      ct.status_contrato as statusContrato,
      ct.data_assinatura_item as dataAssinaturaItem,
      p.tipo_contrato as tipoContrato
    FROM contratos ct
    INNER JOIN planos p ON p.codigo_produto = ct.codigo_produto
    WHERE ct.codigo_t = ${codigoT}
    AND ct.status_contrato = 'ATIVO'
    ORDER BY p.agrupador, ct.descricao_produto
  `);

  const contratosAtivos = (contratosAtivosRaw as any)[0] || [];

  // Get pedidos and GMV for HUB clients with tenant_id
  let pedidosHub: { mes: string; ano: number; quantidade: number }[] = [];
  let gmvHub: { mes: string; ano: number; valor: number }[] = [];
  const orgData = org[0] || null;
  if (orgData && orgData.tenantId) {
    const mesNamesDetail = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
    const pedidosResult = await db.execute(sql`
      SELECT DATE_FORMAT(dia, '%Y-%m') as mes_ano, SUM(pedidos) as quantidade
      FROM vendas_diarias
      WHERE tenant_id = ${orgData.tenantId}
      GROUP BY DATE_FORMAT(dia, '%Y-%m')
      ORDER BY mes_ano ASC
    `);
    pedidosHub = ((pedidosResult as any)[0] || []).filter((r: any) => releasedKeys.has(String(r.mes_ano || ""))).map((r: any) => {
      const [y, m] = (r.mes_ano || '').split('-');
      return { mes: mesNamesDetail[parseInt(m) - 1] || m, ano: parseInt(y) || 0, quantidade: Number(r.quantidade || 0) };
    });
    const gmvResult = await db.execute(sql`
      SELECT DATE_FORMAT(dia, '%Y-%m') as mes_ano, SUM(gmv_total_rateado) as valor
      FROM vendas_diarias
      WHERE tenant_id = ${orgData.tenantId}
      GROUP BY DATE_FORMAT(dia, '%Y-%m')
      ORDER BY mes_ano ASC
    `);
    gmvHub = ((gmvResult as any)[0] || []).filter((r: any) => releasedKeys.has(String(r.mes_ano || ""))).map((r: any) => {
      const [y, m] = (r.mes_ano || '').split('-');
      return { mes: mesNamesDetail[parseInt(m) - 1] || m, ano: parseInt(y) || 0, valor: Number(r.valor || 0) };
    });
  }

  return {
    receita: faturamento,
    faturamentoByAgrupador,
    organizacao: orgData,
    contratos: contratosAtivos,
    pedidosHub,
    gmvHub,
  };
}

// ========== INCONSISTENCY HELPERS ==========

export interface InconsistencyFilterParams {
  filter?: "lexos" | "todos";
  statusFilter?: "ativos" | "todos";
  produtoFilter?: string;
  tipoPlanoFilter?: string[];
  agrupadorFilter?: string[];
  planoFilter?: string[];
  fatCompet?: string;
  tipoFaturamento?: 'liquido' | 'bruto';
}

export async function getInconsistencyCounts(params?: InconsistencyFilterParams) {
  const db = await getDb();
  if (!db) return { semReceita: 0, semPlanoPrincipal: 0, hubSemTenant: 0, hubSemPedidoColeta: 0 };
  const latestReleased = await getLatestReleasedCompetence();
  const latestCompet = latestReleased?.compet || "";
  const latestMesAbrev = latestReleased ? MESES_ABREV[latestReleased.mes - 1] : "";
  const latestAno = latestReleased?.ano || 0;

  // Build base WHERE clause matching the list filters
  let baseWhere = sql`1=1`;
  if (!params?.filter || params.filter === "lexos") {
    baseWhere = sql`${baseWhere} AND (
      EXISTS (
        SELECT 1 FROM contratos ct_b
        JOIN planos p_b ON p_b.codigo_produto = ct_b.codigo_produto
        WHERE ct_b.codigo_t = c.codigo_t
      )
      OR EXISTS (
        SELECT 1 FROM totvs_faturamento tf_b
        JOIN planos p_tfb ON p_tfb.codigo_produto = tf_b.produto
        WHERE tf_b.cliente_fatu = c.codigo_t
      )
      OR EXISTS (SELECT 1 FROM receita_contabil rc_b WHERE rc_b.codigo_t = c.codigo_t)
    )`;
  }
  if (!params?.statusFilter || params.statusFilter === "ativos") {
    baseWhere = sql`${baseWhere} AND (
      EXISTS (
        SELECT 1 FROM contratos ct_ab
        JOIN planos p_ab ON p_ab.codigo_produto = ct_ab.codigo_produto
        WHERE ct_ab.codigo_t = c.codigo_t AND ct_ab.status_contrato = 'ATIVO'
      )
      OR EXISTS (
        SELECT 1 FROM totvs_faturamento tf_ab
        JOIN planos p_tfab ON p_tfab.codigo_produto = tf_ab.produto
        WHERE tf_ab.cliente_fatu = c.codigo_t
        AND tf_ab.compet = ${latestCompet}
      )
      OR EXISTS (
        SELECT 1 FROM receita_contabil rc_ab
        WHERE rc_ab.codigo_t = c.codigo_t
        AND rc_ab.mes = ${latestMesAbrev}
        AND rc_ab.ano = ${latestAno}
      )
    )`;
  }
  // Product filter
  if (params?.produtoFilter && params.produtoFilter !== 'todos') {
    if (params.produtoFilter === 'nao_identificado') {
      baseWhere = sql`${baseWhere} AND EXISTS (
        SELECT 1 FROM contratos ct_pfi WHERE ct_pfi.codigo_t = c.codigo_t AND ct_pfi.status_contrato = 'ATIVO'
      ) AND NOT EXISTS (
        SELECT 1 FROM contratos ct_pfi2
        JOIN planos p_pfi ON p_pfi.codigo_produto = ct_pfi2.codigo_produto
        WHERE ct_pfi2.codigo_t = c.codigo_t
        AND ct_pfi2.status_contrato = 'ATIVO'
        AND p_pfi.produto IS NOT NULL AND p_pfi.produto != ''
      )`;
    } else {
      baseWhere = sql`${baseWhere} AND EXISTS (
        SELECT 1 FROM contratos ct_pfi3
        JOIN planos p_pfi3 ON p_pfi3.codigo_produto = ct_pfi3.codigo_produto
        WHERE ct_pfi3.codigo_t = c.codigo_t
        AND ct_pfi3.status_contrato = 'ATIVO'
        AND p_pfi3.produto = ${params.produtoFilter}
      )`;
    }
  }
  // Tipo Plano filter
  if (params?.tipoPlanoFilter && params.tipoPlanoFilter.length > 0) {
    const tipoValues = params.tipoPlanoFilter;
    let tipoInClause = sql`(`;
    tipoValues.forEach((val, idx) => {
      tipoInClause = idx === 0 ? sql`${tipoInClause}${val}` : sql`${tipoInClause}, ${val}`;
    });
    tipoInClause = sql`${tipoInClause})`;
    baseWhere = sql`${baseWhere} AND EXISTS (
      SELECT 1 FROM contratos ct_tpi
      JOIN planos p_tpi ON p_tpi.codigo_produto = ct_tpi.codigo_produto
      WHERE ct_tpi.codigo_t = c.codigo_t
      AND ct_tpi.status_contrato = 'ATIVO'
      AND p_tpi.tipo_contrato IN ${tipoInClause}
    )`;
  }
  // Agrupador filter
  if (params?.agrupadorFilter && params.agrupadorFilter.length > 0) {
    const agrupValues = params.agrupadorFilter;
    let agrupInClause = sql`(`;
    agrupValues.forEach((val, idx) => {
      agrupInClause = idx === 0 ? sql`${agrupInClause}${val}` : sql`${agrupInClause}, ${val}`;
    });
    agrupInClause = sql`${agrupInClause})`;
    baseWhere = sql`${baseWhere} AND EXISTS (
      SELECT 1 FROM contratos ct_agi
      JOIN planos p_agi ON p_agi.codigo_produto = ct_agi.codigo_produto
      WHERE ct_agi.codigo_t = c.codigo_t
      AND ct_agi.status_contrato = 'ATIVO'
      AND p_agi.agrupador IN ${agrupInClause}
    )`;
  }
  // Plano filter
  if (params?.planoFilter && params.planoFilter.length > 0) {
    const planoValues = params.planoFilter;
    let planoInClause = sql`(`;
    planoValues.forEach((val, idx) => {
      planoInClause = idx === 0 ? sql`${planoInClause}${val}` : sql`${planoInClause}, ${val}`;
    });
    planoInClause = sql`${planoInClause})`;
    baseWhere = sql`${baseWhere} AND EXISTS (
      SELECT 1 FROM contratos ct_pli
      JOIN planos p_pli ON p_pli.codigo_produto = ct_pli.codigo_produto
      WHERE ct_pli.codigo_t = c.codigo_t
      AND ct_pli.status_contrato = 'ATIVO'
      AND p_pli.plano IN ${planoInClause}
    )`;
  }

  // 1. Contrato ativo sem receita contábil
  const semReceitaResult = await db.execute(sql`
    SELECT COUNT(DISTINCT c.codigo_t) as total
    FROM clientes c
    WHERE ${baseWhere}
    AND EXISTS (
      SELECT 1 FROM contratos ct
      JOIN planos p_sr ON p_sr.codigo_produto = ct.codigo_produto
      WHERE ct.codigo_t = c.codigo_t AND ct.status_contrato = 'ATIVO'
    )
    AND NOT EXISTS (
      SELECT 1 FROM receita_contabil rc WHERE rc.codigo_t = c.codigo_t
    )
  `);

  // 2. Contrato ativo sem plano principal (sem contrato tipo "Lexos RP" nem "Lexos HUB Principal")
  // Exclui clientes que SÓ têm contratos de CNPJ Adicional
  const semPlanoPrincipalResult = await db.execute(sql`
    SELECT COUNT(DISTINCT c.codigo_t) as total
    FROM clientes c
    WHERE ${baseWhere}
    AND EXISTS (
      SELECT 1 FROM contratos ct
      JOIN planos p_sp ON p_sp.codigo_produto = ct.codigo_produto
      WHERE ct.codigo_t = c.codigo_t AND ct.status_contrato = 'ATIVO'
    )
    AND NOT EXISTS (
      SELECT 1 FROM contratos ct2
      JOIN planos p ON p.codigo_produto = ct2.codigo_produto
      WHERE ct2.codigo_t = c.codigo_t
      AND ct2.status_contrato = 'ATIVO'
      AND (p.tipo_contrato LIKE '%Lexos RP%' OR p.tipo_contrato LIKE '%Lexos HUB Principal%' OR p.tipo_contrato = 'Lexos ERP' OR p.tipo_contrato LIKE '%Lexus RP%' OR p.tipo_contrato LIKE '%Lexus HUB Principal%' OR p.tipo_contrato LIKE '%Lexus Hub Principal%')
    )
    AND EXISTS (
      SELECT 1 FROM contratos ct_check
      JOIN planos p_check ON p_check.codigo_produto = ct_check.codigo_produto
      WHERE ct_check.codigo_t = c.codigo_t
      AND ct_check.status_contrato = 'ATIVO'
      AND p_check.agrupador != 'CNPJ Adicional' AND p_check.agrupador NOT LIKE '%CNPJ Adicional%'
    )
  `);

  // 3. Contrato Hub sem Tenant ID na organização
  const hubSemTenantResult = await db.execute(sql`
    SELECT COUNT(DISTINCT c.codigo_t) as total
    FROM clientes c
    WHERE ${baseWhere}
    AND EXISTS (
      SELECT 1 FROM contratos ct
      JOIN planos p ON p.codigo_produto = ct.codigo_produto
      WHERE ct.codigo_t = c.codigo_t
      AND ct.status_contrato = 'ATIVO'
      AND (p.produto LIKE '%HUB%' OR p.produto LIKE '%Hub%')
    )
    AND NOT EXISTS (
      SELECT 1 FROM organizacoes o
      WHERE o.codigo_t = c.codigo_t
      AND o.tenant_id IS NOT NULL
    )
  `);

  // 4. Cliente Hub sem contrato com agrupador "Pedido Coleta"
  // Exclui clientes que SÓ têm contratos de CNPJ Adicional
  const hubSemPedidoColetaResult = await db.execute(sql`
    SELECT COUNT(DISTINCT c.codigo_t) as total
    FROM clientes c
    WHERE ${baseWhere}
    AND EXISTS (
      SELECT 1 FROM contratos ct
      JOIN planos p ON p.codigo_produto = ct.codigo_produto
      WHERE ct.codigo_t = c.codigo_t
      AND ct.status_contrato = 'ATIVO'
      AND (p.produto LIKE '%HUB%' OR p.produto LIKE '%Hub%')
      AND p.agrupador != 'CNPJ Adicional' AND p.agrupador NOT LIKE '%CNPJ Adicional%'
    )
    AND NOT EXISTS (
      SELECT 1 FROM contratos ct2
      JOIN planos p2 ON p2.codigo_produto = ct2.codigo_produto
      WHERE ct2.codigo_t = c.codigo_t
      AND ct2.status_contrato = 'ATIVO'
      AND p2.agrupador = 'Pedido Coleta'
    )
  `);

  // 5. Tem receita contábil no último mês disponível mas não tinha contrato ativo naquele mês
  // Temporal logic: verifica se no último mês de receita o cliente tinha contrato ativo
  // Contrato ativo em determinado mês = data_assinatura_item <= último dia do mês AND (status NOT IN ('CANCELADO','SUSPENSO') OR data_situacao > último dia do mês)
  let baseWhereNoAtivos = sql`1=1`;
  if (!params?.filter || params.filter === "lexos") {
    baseWhereNoAtivos = sql`${baseWhereNoAtivos} AND (
      EXISTS (SELECT 1 FROM receita_contabil rc_b2 WHERE rc_b2.codigo_t = c.codigo_t)
      OR EXISTS (SELECT 1 FROM organizacoes o_b2 WHERE o_b2.codigo_t = c.codigo_t)
      OR EXISTS (
        SELECT 1 FROM contratos ct_b2
        JOIN planos p_b2 ON p_b2.codigo_produto = ct_b2.codigo_produto
        WHERE ct_b2.codigo_t = c.codigo_t
      )
    )`;
  }
  // Apply product/tipo/agrupador/plano filters to receitaSemContrato count
  if (params?.produtoFilter && params.produtoFilter !== 'todos') {
    if (params.produtoFilter === 'nao_identificado') {
      baseWhereNoAtivos = sql`${baseWhereNoAtivos} AND EXISTS (
        SELECT 1 FROM contratos ct_pfi5 WHERE ct_pfi5.codigo_t = c.codigo_t AND ct_pfi5.status_contrato = 'ATIVO'
      ) AND NOT EXISTS (
        SELECT 1 FROM contratos ct_pfi6
        JOIN planos p_pfi6 ON p_pfi6.codigo_produto = ct_pfi6.codigo_produto
        WHERE ct_pfi6.codigo_t = c.codigo_t
        AND ct_pfi6.status_contrato = 'ATIVO'
        AND p_pfi6.produto IS NOT NULL AND p_pfi6.produto != ''
      )`;
    } else {
      baseWhereNoAtivos = sql`${baseWhereNoAtivos} AND EXISTS (
        SELECT 1 FROM contratos ct_pfi7
        JOIN planos p_pfi7 ON p_pfi7.codigo_produto = ct_pfi7.codigo_produto
        WHERE ct_pfi7.codigo_t = c.codigo_t
        AND ct_pfi7.status_contrato = 'ATIVO'
        AND p_pfi7.produto = ${params.produtoFilter}
      )`;
    }
  }
  if (params?.tipoPlanoFilter && params.tipoPlanoFilter.length > 0) {
    let tipoInClause5 = sql`(`;
    params.tipoPlanoFilter.forEach((val, idx) => {
      tipoInClause5 = idx === 0 ? sql`${tipoInClause5}${val}` : sql`${tipoInClause5}, ${val}`;
    });
    tipoInClause5 = sql`${tipoInClause5})`;
    baseWhereNoAtivos = sql`${baseWhereNoAtivos} AND EXISTS (
      SELECT 1 FROM contratos ct_tpi5
      JOIN planos p_tpi5 ON p_tpi5.codigo_produto = ct_tpi5.codigo_produto
      WHERE ct_tpi5.codigo_t = c.codigo_t
      AND ct_tpi5.status_contrato = 'ATIVO'
      AND p_tpi5.tipo_contrato IN ${tipoInClause5}
    )`;
  }
  if (params?.agrupadorFilter && params.agrupadorFilter.length > 0) {
    let agrupInClause5 = sql`(`;
    params.agrupadorFilter.forEach((val, idx) => {
      agrupInClause5 = idx === 0 ? sql`${agrupInClause5}${val}` : sql`${agrupInClause5}, ${val}`;
    });
    agrupInClause5 = sql`${agrupInClause5})`;
    baseWhereNoAtivos = sql`${baseWhereNoAtivos} AND EXISTS (
      SELECT 1 FROM contratos ct_agi5
      JOIN planos p_agi5 ON p_agi5.codigo_produto = ct_agi5.codigo_produto
      WHERE ct_agi5.codigo_t = c.codigo_t
      AND ct_agi5.status_contrato = 'ATIVO'
      AND p_agi5.agrupador IN ${agrupInClause5}
    )`;
  }
  if (params?.planoFilter && params.planoFilter.length > 0) {
    let planoInClause5 = sql`(`;
    params.planoFilter.forEach((val, idx) => {
      planoInClause5 = idx === 0 ? sql`${planoInClause5}${val}` : sql`${planoInClause5}, ${val}`;
    });
    planoInClause5 = sql`${planoInClause5})`;
    baseWhereNoAtivos = sql`${baseWhereNoAtivos} AND EXISTS (
      SELECT 1 FROM contratos ct_pli5
      JOIN planos p_pli5 ON p_pli5.codigo_produto = ct_pli5.codigo_produto
      WHERE ct_pli5.codigo_t = c.codigo_t
      AND ct_pli5.status_contrato = 'ATIVO'
      AND p_pli5.plano IN ${planoInClause5}
    )`;
  }
  const receitaSemContratoResult = await db.execute(sql`
    SELECT COUNT(DISTINCT c.codigo_t) as total
    FROM clientes c
    CROSS JOIN (
      SELECT ${latestMesAbrev} AS mes, ${latestAno} AS ano
    ) ultimo
    WHERE ${baseWhereNoAtivos}
    AND EXISTS (
      SELECT 1 FROM receita_contabil rc
      WHERE rc.codigo_t = c.codigo_t AND rc.mes = ultimo.mes AND rc.ano = ultimo.ano AND rc.valor > 0
    )
    AND NOT EXISTS (
      SELECT 1 FROM contratos ct
      JOIN planos p_rsc ON p_rsc.codigo_produto = ct.codigo_produto
      WHERE ct.codigo_t = c.codigo_t
      AND ct.data_assinatura_item <= LAST_DAY(CONCAT(ultimo.ano, '-', LPAD(FIELD(ultimo.mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'), 2, '0'), '-01'))
      AND (
        ct.status_contrato NOT IN ('CANCELADO', 'SUSPENSO')
        OR ct.data_situacao > LAST_DAY(CONCAT(ultimo.ano, '-', LPAD(FIELD(ultimo.mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'), 2, '0'), '-01'))
      )
    )
  `);

  // 6. Pedidos sem receita contábil
  // Clientes com pedidos a partir do último mês de receita disponível no sistema, mas sem receita contábil nesse período
  // Exclui clientes cuja data de assinatura de TODOS os contratos é posterior ao último mês de receita disponível
  const pedidosSemReceitaResult = await db.execute(sql`
    SELECT COUNT(DISTINCT c.codigo_t) as total
    FROM clientes c
    CROSS JOIN (
      SELECT ${latestMesAbrev} AS mes, ${latestAno} AS ano,
        LAST_DAY(CONCAT(${latestAno}, '-', LPAD(${latestReleased?.mes || 0}, 2, '0'), '-01')) as ultimo_dia
    ) ultimo
    WHERE ${baseWhere}
    AND EXISTS (
      SELECT 1 FROM organizacoes o
      WHERE o.codigo_t = c.codigo_t AND o.tenant_id IS NOT NULL
    )
    AND EXISTS (
      SELECT 1 FROM organizacoes o2
      JOIN vendas_diarias vd ON vd.tenant_id = o2.tenant_id
      WHERE o2.codigo_t = c.codigo_t
      AND DATE_FORMAT(vd.dia, '%Y-%m') >= DATE_FORMAT(ultimo.ultimo_dia, '%Y-%m')
      AND vd.pedidos > 0
    )
    AND NOT EXISTS (
      SELECT 1 FROM receita_contabil rc
      WHERE rc.codigo_t = c.codigo_t AND rc.mes = ultimo.mes AND rc.ano = ultimo.ano AND rc.valor > 0
    )
    AND EXISTS (
      SELECT 1 FROM contratos ct
      JOIN planos p_ps ON p_ps.codigo_produto = ct.codigo_produto
      WHERE ct.codigo_t = c.codigo_t
      AND ct.data_assinatura_item <= ultimo.ultimo_dia
    )
  `);

  // 7. Faturamento no último mês de receita contábil mas sem receita contábil nesse mês
  const faturamentoSemReceitaResult = await db.execute(sql`
    SELECT COUNT(DISTINCT c.codigo_t) as total
    FROM clientes c
    CROSS JOIN (
      SELECT ${latestMesAbrev} AS mes, ${latestAno} AS ano
    ) ultimo
    WHERE ${baseWhere}
    AND EXISTS (
      SELECT 1 FROM totvs_faturamento tf
      JOIN planos p_fsr ON p_fsr.codigo_produto = tf.produto
      WHERE tf.cliente_fatu = c.codigo_t
      AND tf.compet = CONCAT(LPAD(FIELD(ultimo.mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'), 2, '0'), '/', ultimo.ano)
      AND CAST(tf.val_total AS DECIMAL(14,2)) > 0
    )
    AND NOT EXISTS (
      SELECT 1 FROM receita_contabil rc
      WHERE rc.codigo_t = c.codigo_t AND rc.mes = ultimo.mes AND rc.ano = ultimo.ano AND rc.valor > 0
    )
  `);

  // 7b. Receita contábil no último mês mas sem faturamento nesse mês
  const receitaSemFaturamentoResult = await db.execute(sql`
    SELECT COUNT(DISTINCT c.codigo_t) as total
    FROM clientes c
    CROSS JOIN (
      SELECT ${latestMesAbrev} AS mes, ${latestAno} AS ano
    ) ultimo
    WHERE ${baseWhereNoAtivos}
    AND EXISTS (
      SELECT 1 FROM receita_contabil rc
      WHERE rc.codigo_t = c.codigo_t AND rc.mes = ultimo.mes AND rc.ano = ultimo.ano AND rc.valor > 0
    )
    AND NOT EXISTS (
      SELECT 1 FROM totvs_faturamento tf
      JOIN planos p_rsf ON p_rsf.codigo_produto = tf.produto
      WHERE tf.cliente_fatu = c.codigo_t
      AND tf.compet = CONCAT(LPAD(FIELD(ultimo.mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'), 2, '0'), '/', ultimo.ano)
      AND CAST(tf.val_total AS DECIMAL(14,2)) > 0
    )
  `);

  // 8. Cliente com faturamento de planos Lexos (qualquer mês) sem vínculo com organização
  const fatSemOrgResult = await db.execute(sql`
    SELECT COUNT(DISTINCT c.codigo_t) as total
    FROM clientes c
    WHERE ${baseWhere}
    AND EXISTS (
      SELECT 1 FROM totvs_faturamento tf
      JOIN planos p_fso ON p_fso.codigo_produto = tf.produto
      WHERE tf.cliente_fatu = c.codigo_t
      AND CAST(tf.val_total AS DECIMAL(14,2)) > 0
    )
    AND NOT EXISTS (
      SELECT 1 FROM organizacoes o WHERE o.codigo_t = c.codigo_t
    )
  `);

  // 9. Cliente com contrato ativo sem vínculo com organização
  const contratoSemOrgResult = await db.execute(sql`
    SELECT COUNT(DISTINCT c.codigo_t) as total
    FROM clientes c
    WHERE ${baseWhere}
    AND EXISTS (
      SELECT 1 FROM contratos ct
      JOIN planos p_cso ON p_cso.codigo_produto = ct.codigo_produto
      WHERE ct.codigo_t = c.codigo_t AND ct.status_contrato = 'ATIVO'
    )
    AND NOT EXISTS (
      SELECT 1 FROM organizacoes o WHERE o.codigo_t = c.codigo_t
    )
  `);

  // 10. Cliente não encontrado TOTVS (client_inconsistencies com type='client_not_found' não resolvida)
  const naoEncontradoTotvsResult = await db.execute(sql`
    SELECT COUNT(DISTINCT c.codigo_t) as total
    FROM clientes c
    WHERE ${baseWhere}
    AND EXISTS (
      SELECT 1 FROM client_inconsistencies ci
      WHERE ci.codigo_t = c.codigo_t
      AND ci.type = 'client_not_found'
      AND ci.resolved_at IS NULL
    )
  `);

  // 11. Divergência Faturamento x Receita Contábil no mês selecionado
  let divergenciaFatReceitaCount = 0;
  if (params?.fatCompet && await isRequestedCompetenceReleased(params.fatCompet)) {
    const excecoesSetInc = await getExcecoesCompetenciaSet();
    const competEfetivaInc = buildCompetenciaEfetivaSQL(excecoesSetInc);
    const fatorInc = await getFatorLiquido();
    const fatColInc = params.tipoFaturamento === 'liquido' ? `(CAST(tf_inc.val_total AS DECIMAL(14,2)) * ${fatorInc})` : 'CAST(tf_inc.val_total AS DECIMAL(14,2))';
    const mesNumInc = params.fatCompet.split('/')[0];
    const anoInc = params.fatCompet.split('/')[1];
    const mesesAbrevInc = ['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];
    const mesAbrevInc = mesesAbrevInc[parseInt(mesNumInc, 10) - 1] || 'JAN';
    const dupExclInc = buildDuplicateExclusionSQL('tf_inc');
    const competEfetivaIncAlias = competEfetivaInc.replace(/tf\./g, 'tf_inc.');
    const divergResult = await db.execute(sql.raw(`
      SELECT COUNT(DISTINCT c.codigo_t) as total
      FROM clientes c
      WHERE EXISTS (
        SELECT 1 FROM totvs_faturamento tf_inc
        JOIN planos p_inc ON p_inc.codigo_produto = tf_inc.produto
        WHERE tf_inc.cliente_fatu = c.codigo_t
        AND (${competEfetivaIncAlias}) = '${params.fatCompet}'
        AND ${dupExclInc}
      )
      AND EXISTS (
        SELECT 1 FROM receita_contabil rc_inc
        WHERE rc_inc.codigo_t = c.codigo_t
        AND rc_inc.ano = '${anoInc}'
        AND rc_inc.mes = '${mesAbrevInc}'
        AND rc_inc.valor > 0
      )
      AND ABS(
        (SELECT COALESCE(SUM(${fatColInc}), 0)
         FROM totvs_faturamento tf_inc
         JOIN planos p_inc ON p_inc.codigo_produto = tf_inc.produto
         WHERE tf_inc.cliente_fatu = c.codigo_t
         AND (${competEfetivaIncAlias}) = '${params.fatCompet}'
         AND ${dupExclInc})
        -
        (SELECT COALESCE(SUM(rc_inc2.valor), 0)
         FROM receita_contabil rc_inc2
         WHERE rc_inc2.codigo_t = c.codigo_t
         AND rc_inc2.ano = '${anoInc}'
         AND rc_inc2.mes = '${mesAbrevInc}')
      ) > 0.10 * GREATEST(
        (SELECT COALESCE(SUM(${fatColInc}), 0)
         FROM totvs_faturamento tf_inc
         JOIN planos p_inc ON p_inc.codigo_produto = tf_inc.produto
         WHERE tf_inc.cliente_fatu = c.codigo_t
         AND (${competEfetivaIncAlias}) = '${params.fatCompet}'
         AND ${dupExclInc}),
        (SELECT COALESCE(SUM(rc_inc2.valor), 0)
         FROM receita_contabil rc_inc2
         WHERE rc_inc2.codigo_t = c.codigo_t
         AND rc_inc2.ano = '${anoInc}'
         AND rc_inc2.mes = '${mesAbrevInc}'),
        0.01
      )
    `));
    divergenciaFatReceitaCount = Number((divergResult as any)[0]?.[0]?.total || 0);
  }

  return {
    semReceita: Number((semReceitaResult as any)[0]?.[0]?.total || 0),
    semPlanoPrincipal: Number((semPlanoPrincipalResult as any)[0]?.[0]?.total || 0),
    hubSemTenant: Number((hubSemTenantResult as any)[0]?.[0]?.total || 0),
    hubSemPedidoColeta: Number((hubSemPedidoColetaResult as any)[0]?.[0]?.total || 0),
    receitaSemContrato: Number((receitaSemContratoResult as any)[0]?.[0]?.total || 0),
    pedidosSemReceita: Number((pedidosSemReceitaResult as any)[0]?.[0]?.total || 0),
    faturamentoSemReceita: Number((faturamentoSemReceitaResult as any)[0]?.[0]?.total || 0),
    receitaSemFaturamento: Number((receitaSemFaturamentoResult as any)[0]?.[0]?.total || 0),
    fatSemOrg: Number((fatSemOrgResult as any)[0]?.[0]?.total || 0),
    contratoSemOrg: Number((contratoSemOrgResult as any)[0]?.[0]?.total || 0),
    naoEncontradoTotvs: Number((naoEncontradoTotvsResult as any)[0]?.[0]?.total || 0),
    divergenciaFatReceita: divergenciaFatReceitaCount,
  };
}

export async function getClientesWithInconsistency(type: string, produtoFilter?: string, tipoPlanoFilter?: string[], agrupadorFilter?: string[], planoFilter?: string[]) {
  const db = await getDb();
  if (!db) return [];
  const latestReleased = await getLatestReleasedCompetence();
  const latestCompet = latestReleased?.compet || "";
  const latestMesAbrev = latestReleased ? MESES_ABREV[latestReleased.mes - 1] : "";
  const latestAno = latestReleased?.ano || 0;
  const latestKey = latestReleased?.key || "";
  const latestLastDay = latestReleased
    ? new Date(Date.UTC(latestReleased.ano, latestReleased.mes, 0)).toISOString().slice(0, 10)
    : "2000-01-01";

  // Build product filter clause
  let extraClauses = sql``;
  if (produtoFilter && produtoFilter !== 'todos') {
    if (produtoFilter === 'nao_identificado') {
      extraClauses = sql`${extraClauses} AND EXISTS (
        SELECT 1 FROM contratos ct_pwi WHERE ct_pwi.codigo_t = c.codigo_t AND ct_pwi.status_contrato = 'ATIVO'
      ) AND NOT EXISTS (
        SELECT 1 FROM contratos ct_pwi2
        JOIN planos p_pwi ON p_pwi.codigo_produto = ct_pwi2.codigo_produto
        WHERE ct_pwi2.codigo_t = c.codigo_t
        AND ct_pwi2.status_contrato = 'ATIVO'
        AND p_pwi.produto IS NOT NULL AND p_pwi.produto != ''
      )`;
    } else {
      extraClauses = sql`${extraClauses} AND EXISTS (
        SELECT 1 FROM contratos ct_pwi3
        JOIN planos p_pwi3 ON p_pwi3.codigo_produto = ct_pwi3.codigo_produto
        WHERE ct_pwi3.codigo_t = c.codigo_t
        AND ct_pwi3.status_contrato = 'ATIVO'
        AND p_pwi3.produto = ${produtoFilter}
      )`;
    }
  }
  // Tipo Plano filter
  if (tipoPlanoFilter && tipoPlanoFilter.length > 0) {
    let tipoInClause = sql`(`;
    tipoPlanoFilter.forEach((val, idx) => {
      tipoInClause = idx === 0 ? sql`${tipoInClause}${val}` : sql`${tipoInClause}, ${val}`;
    });
    tipoInClause = sql`${tipoInClause})`;
    extraClauses = sql`${extraClauses} AND EXISTS (
      SELECT 1 FROM contratos ct_tpw
      JOIN planos p_tpw ON p_tpw.codigo_produto = ct_tpw.codigo_produto
      WHERE ct_tpw.codigo_t = c.codigo_t
      AND ct_tpw.status_contrato = 'ATIVO'
      AND p_tpw.tipo_contrato IN ${tipoInClause}
    )`;
  }
  // Agrupador filter
  if (agrupadorFilter && agrupadorFilter.length > 0) {
    let agrupInClause = sql`(`;
    agrupadorFilter.forEach((val, idx) => {
      agrupInClause = idx === 0 ? sql`${agrupInClause}${val}` : sql`${agrupInClause}, ${val}`;
    });
    agrupInClause = sql`${agrupInClause})`;
    extraClauses = sql`${extraClauses} AND EXISTS (
      SELECT 1 FROM contratos ct_agw
      JOIN planos p_agw ON p_agw.codigo_produto = ct_agw.codigo_produto
      WHERE ct_agw.codigo_t = c.codigo_t
      AND ct_agw.status_contrato = 'ATIVO'
      AND p_agw.agrupador IN ${agrupInClause}
    )`;
  }
  // Plano filter
  if (planoFilter && planoFilter.length > 0) {
    let planoInClause = sql`(`;
    planoFilter.forEach((val, idx) => {
      planoInClause = idx === 0 ? sql`${planoInClause}${val}` : sql`${planoInClause}, ${val}`;
    });
    planoInClause = sql`${planoInClause})`;
    extraClauses = sql`${extraClauses} AND EXISTS (
      SELECT 1 FROM contratos ct_plw
      JOIN planos p_plw ON p_plw.codigo_produto = ct_plw.codigo_produto
      WHERE ct_plw.codigo_t = c.codigo_t
      AND ct_plw.status_contrato = 'ATIVO'
      AND p_plw.plano IN ${planoInClause}
    )`;
  }

  let query;
  if (type === 'semReceita') {
    query = sql`
      SELECT DISTINCT c.codigo_t
      FROM clientes c
      WHERE EXISTS (
        SELECT 1 FROM contratos ct
        JOIN planos p_cwi ON p_cwi.codigo_produto = ct.codigo_produto
        WHERE ct.codigo_t = c.codigo_t AND ct.status_contrato = 'ATIVO'
      )
      AND NOT EXISTS (
        SELECT 1 FROM receita_contabil rc WHERE rc.codigo_t = c.codigo_t
      )
      ${extraClauses}
    `;
  } else if (type === 'semPlanoPrincipal') {
    query = sql`
      SELECT DISTINCT c.codigo_t
      FROM clientes c
      WHERE EXISTS (
        SELECT 1 FROM contratos ct
        JOIN planos p_cwi2 ON p_cwi2.codigo_produto = ct.codigo_produto
        WHERE ct.codigo_t = c.codigo_t AND ct.status_contrato = 'ATIVO'
      )
      AND NOT EXISTS (
        SELECT 1 FROM contratos ct2
        JOIN planos p ON p.codigo_produto = ct2.codigo_produto
        WHERE ct2.codigo_t = c.codigo_t
        AND ct2.status_contrato = 'ATIVO'
        AND (p.tipo_contrato LIKE '%Lexos RP%' OR p.tipo_contrato LIKE '%Lexos HUB Principal%' OR p.tipo_contrato = 'Lexos ERP' OR p.tipo_contrato LIKE '%Lexus RP%' OR p.tipo_contrato LIKE '%Lexus HUB Principal%' OR p.tipo_contrato LIKE '%Lexus Hub Principal%')
      )
      AND EXISTS (
        SELECT 1 FROM contratos ct_check
        JOIN planos p_check ON p_check.codigo_produto = ct_check.codigo_produto
        WHERE ct_check.codigo_t = c.codigo_t
        AND ct_check.status_contrato = 'ATIVO'
        AND p_check.agrupador != 'CNPJ Adicional' AND p_check.agrupador NOT LIKE '%CNPJ Adicional%'
      )
      ${extraClauses}
    `;
  } else if (type === 'hubSemTenant') {
    query = sql`
      SELECT DISTINCT c.codigo_t
      FROM clientes c
      WHERE EXISTS (
        SELECT 1 FROM contratos ct
        JOIN planos p ON p.codigo_produto = ct.codigo_produto
        WHERE ct.codigo_t = c.codigo_t
        AND ct.status_contrato = 'ATIVO'
        AND (p.produto LIKE '%HUB%' OR p.produto LIKE '%Hub%')
      )
      AND NOT EXISTS (
        SELECT 1 FROM organizacoes o
        WHERE o.codigo_t = c.codigo_t
        AND o.tenant_id IS NOT NULL
      )
      ${extraClauses}
    `;
  } else if (type === 'hubSemPedidoColeta') {
    query = sql`
      SELECT DISTINCT c.codigo_t
      FROM clientes c
      WHERE EXISTS (
        SELECT 1 FROM contratos ct
        JOIN planos p ON p.codigo_produto = ct.codigo_produto
        WHERE ct.codigo_t = c.codigo_t
        AND ct.status_contrato = 'ATIVO'
        AND (p.produto LIKE '%HUB%' OR p.produto LIKE '%Hub%')
        AND p.agrupador != 'CNPJ Adicional' AND p.agrupador NOT LIKE '%CNPJ Adicional%'
      )
      AND NOT EXISTS (
        SELECT 1 FROM contratos ct2
        JOIN planos p2 ON p2.codigo_produto = ct2.codigo_produto
        WHERE ct2.codigo_t = c.codigo_t
        AND ct2.status_contrato = 'ATIVO'
        AND p2.agrupador = 'Pedido Coleta'
      )
      ${extraClauses}
    `;
  } else if (type === 'receitaSemContrato') {
    // Temporal logic: verifica se no último mês de receita o cliente tinha contrato ativo
    query = sql`
      SELECT DISTINCT c.codigo_t
      FROM clientes c
      CROSS JOIN (
        SELECT ${latestMesAbrev} AS mes, ${latestAno} AS ano
      ) ultimo
      WHERE EXISTS (
        SELECT 1 FROM receita_contabil rc
        WHERE rc.codigo_t = c.codigo_t AND rc.mes = ultimo.mes AND rc.ano = ultimo.ano AND rc.valor > 0
      )
      AND NOT EXISTS (
        SELECT 1 FROM contratos ct
        JOIN planos p_rsc ON p_rsc.codigo_produto = ct.codigo_produto
        WHERE ct.codigo_t = c.codigo_t
        AND ct.data_assinatura_item <= LAST_DAY(CONCAT(ultimo.ano, '-', LPAD(FIELD(ultimo.mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'), 2, '0'), '-01'))
        AND (
          ct.status_contrato NOT IN ('CANCELADO', 'SUSPENSO')
          OR ct.data_situacao > LAST_DAY(CONCAT(ultimo.ano, '-', LPAD(FIELD(ultimo.mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'), 2, '0'), '-01'))
        )
      )
      ${extraClauses}
    `;
  } else if (type === 'pedidosSemReceita') {
    // Clientes com pedidos a partir do último mês de receita, mas sem receita contábil
    query = sql`
      SELECT DISTINCT c.codigo_t
      FROM clientes c
      CROSS JOIN (
        SELECT ${latestMesAbrev} AS mes, ${latestAno} AS ano, ${latestLastDay} AS ultimo_dia
      ) ultimo
      WHERE EXISTS (
        SELECT 1 FROM organizacoes o
        WHERE o.codigo_t = c.codigo_t AND o.tenant_id IS NOT NULL
      )
      AND EXISTS (
        SELECT 1 FROM organizacoes o2
        Join vendas_diarias vd ON vd.tenant_id = o2.tenant_id
        WHERE o2.codigo_t = c.codigo_t
        AND DATE_FORMAT(vd.dia, '%Y-%m') = ${latestKey}
        AND vd.pedidos > 0
      )
      AND NOT EXISTS (
        SELECT 1 FROM receita_contabil rc
        WHERE rc.codigo_t = c.codigo_t AND rc.mes = ultimo.mes AND rc.ano = ultimo.ano AND rc.valor > 0
      )
      AND EXISTS (
        SELECT 1 FROM contratos ct
        JOIN planos p_ps ON p_ps.codigo_produto = ct.codigo_produto
        WHERE ct.codigo_t = c.codigo_t
        AND ct.data_assinatura_item <= ultimo.ultimo_dia
      )
      ${extraClauses}
    `;
  } else if (type === 'faturamentoSemReceita') {
    // Clientes com faturamento no último mês de receita contábil mas sem receita contábil nesse mês
    query = sql`
      SELECT DISTINCT c.codigo_t
      FROM clientes c
      CROSS JOIN (
        SELECT ${latestMesAbrev} AS mes, ${latestAno} AS ano
      ) ultimo
      WHERE EXISTS (
        SELECT 1 FROM totvs_faturamento tf
        JOIN planos p_fsr ON p_fsr.codigo_produto = tf.produto
        WHERE tf.cliente_fatu = c.codigo_t
        AND tf.compet = ${latestCompet}
        AND CAST(tf.val_total AS DECIMAL(14,2)) > 0
      )
      AND NOT EXISTS (
        SELECT 1 FROM receita_contabil rc
        WHERE rc.codigo_t = c.codigo_t AND rc.mes = ultimo.mes AND rc.ano = ultimo.ano AND rc.valor > 0
      )
      ${extraClauses}
    `;
  } else if (type === 'receitaSemFaturamento') {
    // Clientes com receita contábil no último mês mas sem faturamento nesse mês
    query = sql`
      SELECT DISTINCT c.codigo_t
      FROM clientes c
      CROSS JOIN (
        SELECT ${latestMesAbrev} AS mes, ${latestAno} AS ano
      ) ultimo
      WHERE EXISTS (
        SELECT 1 FROM receita_contabil rc
        WHERE rc.codigo_t = c.codigo_t AND rc.mes = ultimo.mes AND rc.ano = ultimo.ano AND rc.valor > 0
      )
      AND NOT EXISTS (
        SELECT 1 FROM totvs_faturamento tf
        JOIN planos p_rsf ON p_rsf.codigo_produto = tf.produto
        WHERE tf.cliente_fatu = c.codigo_t
        AND tf.compet = ${latestCompet}
        AND CAST(tf.val_total AS DECIMAL(14,2)) > 0
      )
      ${extraClauses}
    `;
  } else if (type === 'fatSemOrg') {
    // Cliente com faturamento de planos Lexos (qualquer mês) sem vínculo com organização
    query = sql`
      SELECT DISTINCT c.codigo_t
      FROM clientes c
      WHERE EXISTS (
        SELECT 1 FROM totvs_faturamento tf
        JOIN planos p_fso ON p_fso.codigo_produto = tf.produto
        WHERE tf.cliente_fatu = c.codigo_t
        AND CAST(tf.val_total AS DECIMAL(14,2)) > 0
      )
      AND NOT EXISTS (
        SELECT 1 FROM organizacoes o WHERE o.codigo_t = c.codigo_t
      )
      ${extraClauses}
    `;
  } else if (type === 'contratoSemOrg') {
    // Cliente com contrato ativo sem vínculo com organização
    query = sql`
      SELECT DISTINCT c.codigo_t
      FROM clientes c
      WHERE EXISTS (
        SELECT 1 FROM contratos ct
        JOIN planos p_cso ON p_cso.codigo_produto = ct.codigo_produto
        WHERE ct.codigo_t = c.codigo_t AND ct.status_contrato = 'ATIVO'
      )
      AND NOT EXISTS (
        SELECT 1 FROM organizacoes o WHERE o.codigo_t = c.codigo_t
      )
      ${extraClauses}
    `;
  } else if (type === 'naoEncontradoTotvs') {
    // Cliente não encontrado TOTVS (client_inconsistencies com type='client_not_found' não resolvida)
    query = sql`
      SELECT DISTINCT c.codigo_t
      FROM clientes c
      WHERE EXISTS (
        SELECT 1 FROM client_inconsistencies ci
        WHERE ci.codigo_t = c.codigo_t
        AND ci.type = 'client_not_found'
        AND ci.resolved_at IS NULL
      )
      ${extraClauses}
    `;
  } else {
    return [];
  }

  const result = await db.execute(query);
  return ((result as any)[0] || []).map((r: any) => r.codigo_t);
}

// ========== IMPORTAÇÃO HELPERS ==========

/**
 * Converts a Brazilian date string (dd/mm/yyyy) to a Date object for Drizzle date columns.
 * Returns null if the input is empty or invalid.
 */
function parseBrDate(value: string | Date | null | undefined): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (!value || !String(value).trim()) return null;
  const trimmed = String(value).trim();
  // Already in SQL format yyyy-mm-dd?
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [year, month, day] = trimmed.split('-').map(Number);
    return new Date(year, month - 1, day);
  }
  // Brazilian format dd/mm/yyyy
  const match = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (match) {
    const [, dayStr, monthStr, yearStr] = match;
    return new Date(Number(yearStr), Number(monthStr) - 1, Number(dayStr));
  }
  return null;
}

function calculateContractNoticeEnd(startValue: unknown, periodValue: unknown): string | null {
  const start = String(startValue || '').trim();
  const months = Number.parseInt(String(periodValue || '').match(/\d+/)?.[0] || '0', 10);
  if (!start || !months) return null;
  let day: number | null = null;
  let month: number;
  let year: number;
  const fullDate = start.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (fullDate) {
    day = Number(fullDate[1]);
    month = Number(fullDate[2]);
    year = Number(fullDate[3]);
  } else {
    const monthYear = start.match(/^(\d{1,2})\/(\d{4})$/);
    if (!monthYear) return null;
    month = Number(monthYear[1]);
    year = Number(monthYear[2]);
  }
  const end = new Date(Date.UTC(year, month - 1 + months, day || 1));
  const mm = String(end.getUTCMonth() + 1).padStart(2, '0');
  return day
    ? `${String(end.getUTCDate()).padStart(2, '0')}/${mm}/${end.getUTCFullYear()}`
    : `${mm}/${end.getUTCFullYear()}`;
}

/**
 * Normalizes a Brazilian-format decimal string to a SQL-compatible decimal string.
 * Brazilian format uses dot as thousand separator and comma as decimal separator.
 * Examples:
 *   "1.234,56" → "1234.56" (dot=thousand, comma=decimal)
 *   "50358,13" → "50358.13" (comma=decimal)
 *   "3.182" → "3182" (dot=thousand, no decimal - groups of 3 after dot)
 *   "14.700" → "14700" (dot=thousand)
 *   "3.5" → "3.5" (actual decimal - not group of 3)
 *   "1234" → "1234" (integer)
 */
function normalizeDecimal(value: any): string | null {
  if (value === null || value === undefined || value === "") return null;
  const str = String(value).trim();
  if (str === "") return null;
  // If contains comma, treat as Brazilian format (dots are thousand separators)
  if (str.includes(",")) {
    return str.replace(/\./g, "").replace(",", ".");
  }
  // No comma but has dot: determine if dot is thousand separator or decimal
  if (str.includes(".")) {
    const dotParts = str.split(".");
    // Brazilian thousand separator: all parts after first dot have exactly 3 digits
    // e.g. "1.234.567" → ["1", "234", "567"]
    // BUT only treat as milhar if there are multiple dots (unambiguous)
    // Single dot with 3 decimal digits (e.g. "945.504") is ambiguous - treat as decimal
    const allGroupsOf3 = dotParts.slice(1).every(part => /^\d{3}$/.test(part));
    if (allGroupsOf3 && dotParts.length >= 3) {
      // Multiple dots with groups of 3 → definitely thousand separators
      return str.replace(/\./g, "");
    }
    // Single dot: always treat as decimal point (e.g. "945.504" = 945.504, "3.182" = 3.182)
    // Otherwise it's a real decimal point, keep as-is
  }
  // Already in standard format or integer
  return str;
}

export function prepareReceitaContabilRows(rows: any[]) {
  const errors: { line: number; error: string }[] = [];
  const normalizedByKey = new Map<string, {
    codigoT: string;
    clienteNome: string | null;
    mes: string;
    ano: number;
    valor: string | null;
  }>();

  rows.forEach((row, index) => {
    const codigoT = String(row.codigo_t || "").trim().toUpperCase();
    const mes = String(row.mes || "").trim().toUpperCase();
    const ano = Number(row.ano);
    if (!codigoT || !mes || !Number.isInteger(ano)) {
      errors.push({ line: index + 2, error: "Código T, mês e ano são obrigatórios" });
      return;
    }
    normalizedByKey.set(`${codigoT}|${mes}|${ano}`, {
      codigoT,
      clienteNome: String(row.cliente_nome || "").trim() || null,
      mes,
      ano,
      valor: normalizeDecimal(row.valor),
    });
  });

  return { rows: Array.from(normalizedByKey.values()), errors };
}

export async function upsertClientes(rows: any[]) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  let inserted = 0;
  let updated = 0;
  const errors: { line: number; error: string }[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = { ...rows[i], codigo_t: normalizeClientCode(rows[i]?.codigo_t) };
    try {
      if (!row.codigo_t) {
        errors.push({ line: i + 2, error: "Código T é obrigatório e não pode ser vazio ou placeholder" });
        continue;
      }
      const existing = await db
        .select()
        .from(clientes)
        .where(eq(clientes.codigoT, row.codigo_t))
        .limit(1);

      const mrrNormalized = normalizeDecimal(row.mrr_real);

      if (existing.length > 0) {
        await db
          .update(clientes)
          .set({
            nome: row.nome || existing[0].nome,
            nomeFantasia: row.nome_fantasia || existing[0].nomeFantasia,
            unidade: row.unidade || existing[0].unidade,
            cnpj: row.cnpj || existing[0].cnpj,
            ativo: row.ativo || existing[0].ativo,
            mrrReal: mrrNormalized || existing[0].mrrReal,
          })
          .where(eq(clientes.codigoT, row.codigo_t));
        updated++;
      } else {
        await db.insert(clientes).values({
          codigoT: row.codigo_t,
          nome: row.nome || null,
          nomeFantasia: row.nome_fantasia || null,
          unidade: row.unidade || null,
          cnpj: row.cnpj || null,
          ativo: row.ativo || null,
          mrrReal: mrrNormalized,
        });
        inserted++;
      }
    } catch (e: any) {
      errors.push({ line: i + 2, error: e.message || "Erro desconhecido" });
    }
  }

  return { inserted, updated, errors };
}

export async function upsertPlanos(rows: any[]) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  let inserted = 0;
  let updated = 0;
  const errors: { line: number; error: string }[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    try {
      if (!row.codigo_produto) {
        errors.push({ line: i + 2, error: "Código do Produto é obrigatório" });
        continue;
      }
      const existing = await db
        .select()
        .from(planos)
        .where(eq(planos.codigoProduto, row.codigo_produto))
        .limit(1);

      if (existing.length > 0) {
        await db
          .update(planos)
          .set({
            descricaoProduto: row.descricao_produto || existing[0].descricaoProduto,
            tipoContrato: row.tipo_contrato || existing[0].tipoContrato,
            agrupador: row.agrupador || existing[0].agrupador,
            produto: row.produto || existing[0].produto,
            plano: row.plano || existing[0].plano,
          })
          .where(eq(planos.codigoProduto, row.codigo_produto));
        updated++;
      } else {
        await db.insert(planos).values({
          codigoProduto: row.codigo_produto,
          descricaoProduto: row.descricao_produto || null,
          tipoContrato: row.tipo_contrato || null,
          agrupador: row.agrupador || null,
          produto: row.produto || null,
          plano: row.plano || null,
        });
        inserted++;
      }
    } catch (e: any) {
      errors.push({ line: i + 2, error: e.message || "Erro desconhecido" });
    }
  }

  return { inserted, updated, errors };
}

export async function upsertContratos(rows: any[]) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  let inserted = 0;
  let updated = 0;
  const errors: { line: number; error: string }[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = { ...rows[i], codigo_t: normalizeClientCode(rows[i]?.codigo_t) };
    try {
      if (!row.codigo_t || !row.numero_contrato || !row.codigo_produto) {
        errors.push({ line: i + 2, error: "Código T, Número do Contrato e Código do Produto são obrigatórios" });
        continue;
      }

      const itemVal = String(row.item || "").trim();

      const existing = await db
        .select()
        .from(contratos)
        .where(
          and(
            eq(contratos.codigoT, row.codigo_t),
            eq(contratos.codigoProduto, row.codigo_produto),
            eq(contratos.numeroContrato, row.numero_contrato),
            eq(contratos.item, itemVal)
          )
        )
        .limit(1);

      const current = existing[0];
      const incomingAssinatura = parseBrDate(row.data_assinatura_item);
      const currentAssinatura = parseBrDate(current?.dataAssinaturaItem);
      const isRealDate = (date: Date | null) => Boolean(date && date.getFullYear() > 1900);
      const dataAssinaturaVal = isRealDate(incomingAssinatura)
        ? incomingAssinatura!
        : isRealDate(currentAssinatura)
          ? currentAssinatura!
          : incomingAssinatura || currentAssinatura || new Date(1900, 0, 1);
      const textValue = (incoming: unknown, previous: unknown) => {
        if (incoming !== null && incoming !== undefined && String(incoming).trim() !== "") return String(incoming).trim();
        if (previous !== null && previous !== undefined && String(previous).trim() !== "") return String(previous).trim();
        return null;
      };
      const normalizedStatus = textValue(row.status_contrato, current?.statusContrato)?.toUpperCase() || null;
      const statusCancelamentoVal = textValue(row.status_cancelamento, current?.statusCancelamento)?.toUpperCase() || null;
      const dataSituacaoVal = parseBrDate(row.data_situacao) || parseBrDate(current?.dataSituacao);
      const dataCancelamentoVal = parseBrDate(row.data_cancelamento)
        || parseBrDate(current?.dataCancelamento)
        || (normalizedStatus?.includes("CANCEL") || statusCancelamentoVal?.includes("PROGRAM") ? dataSituacaoVal : null);
      const quantidadeItemVal = normalizeDecimal(row.quantidade_item) ?? current?.quantidadeItem ?? null;
      const valorUnitarioVal = normalizeDecimal(row.valor_unitario) ?? current?.valorUnitario ?? null;
      const valorTotalBrutoVal = normalizeDecimal(row.valor_total_bruto) ?? current?.valorTotalBruto ?? null;
      const valorTotalContratoVal = normalizeDecimal(row.valor_total_contrato) ?? current?.valorTotalContrato ?? null;
      const periodoAvisoPrevioVal = textValue(row.periodo_aviso_previo, current?.periodoAvisoPrevio);
      const inicioAvisoPrevioVal = textValue(row.inicio_aviso_previo, current?.inicioAvisoPrevio);
      const fimAvisoPrevioVal = textValue(row.fim_aviso_previo, current?.fimAvisoPrevio)
        || calculateContractNoticeEnd(inicioAvisoPrevioVal, periodoAvisoPrevioVal);
      const tipoBonificacaoVal = textValue(row.tipo_bonificacao, current?.tipoBonificacao);
      const inicioBonificacaoVal = parseBrDate(row.inicio_bonificacao) || parseBrDate(current?.inicioBonificacao);
      const fimBonificacaoVal = parseBrDate(row.fim_bonificacao) || parseBrDate(current?.fimBonificacao);
      const valorBonificacaoVal = normalizeDecimal(row.valor_bonificacao) ?? current?.valorBonificacao ?? null;
      const tipoFaturamentoVal = textValue(row.tipo_faturamento, current?.tipoFaturamento);
      const dataVencimentoItemVal = parseBrDate(row.data_vencimento_item) || parseBrDate(current?.dataVencimentoItem);

      const values = {
        codigoT: row.codigo_t,
        numeroContrato: row.numero_contrato,
        codigoAgrupador: textValue(row.codigo_agrupador, current?.codigoAgrupador),
        agrupador: textValue(row.agrupador, current?.agrupador),
        dataAssinaturaItem: dataAssinaturaVal,
        centroCusto: textValue(row.centro_custo, current?.centroCusto),
        codigoProduto: row.codigo_produto,
        descricaoProduto: textValue(row.descricao_produto, current?.descricaoProduto),
        descricaoGrupoProduto: textValue(row.descricao_grupo_produto, current?.descricaoGrupoProduto),
        numeroProposta: textValue(row.numero_proposta, current?.numeroProposta),
        quantidadeItem: quantidadeItemVal,
        valorUnitario: valorUnitarioVal,
        valorTotalBruto: valorTotalBrutoVal,
        valorTotalContrato: valorTotalContratoVal,
        statusContrato: normalizedStatus,
        dataSituacao: dataSituacaoVal,
        dataCancelamento: dataCancelamentoVal,
        statusCancelamento: statusCancelamentoVal,
        periodoAvisoPrevio: periodoAvisoPrevioVal,
        inicioAvisoPrevio: inicioAvisoPrevioVal,
        fimAvisoPrevio: fimAvisoPrevioVal,
        tipoBonificacao: tipoBonificacaoVal,
        inicioBonificacao: inicioBonificacaoVal,
        fimBonificacao: fimBonificacaoVal,
        valorBonificacao: valorBonificacaoVal,
        tipoFaturamento: tipoFaturamentoVal,
        dataVencimentoItem: dataVencimentoItemVal,
        item: itemVal,
      };

      if (existing.length > 0) {
        await db
          .update(contratos)
          .set(values)
          .where(eq(contratos.id, existing[0].id));
        updated++;
      } else {
        await db.insert(contratos).values(values);
        inserted++;
      }
    } catch (e: any) {
      errors.push({ line: i + 2, error: e.message || "Erro desconhecido" });
    }
  }

  return { inserted, updated, errors };
}

export async function upsertReceitaContabil(rows: any[]) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const prepared = prepareReceitaContabilRows(rows);
  const errors = prepared.errors;
  const normalizedRows = prepared.rows;
  if (normalizedRows.length === 0) return { inserted: 0, updated: 0, clientesCriados: 0, errors };

  const codigoTList = Array.from(new Set(normalizedRows.map((row) => row.codigoT)));
  const existingClientCodes = new Set<string>();
  for (let index = 0; index < codigoTList.length; index += 400) {
    const codes = codigoTList.slice(index, index + 400);
    const found = await db
      .select({ codigoT: clientes.codigoT })
      .from(clientes)
      .where(inArray(clientes.codigoT, codes));
    found.forEach((row) => existingClientCodes.add(row.codigoT));
  }

  const clientNameByCode = new Map<string, string | null>();
  normalizedRows.forEach((row) => {
    if (!clientNameByCode.has(row.codigoT) || row.clienteNome) clientNameByCode.set(row.codigoT, row.clienteNome);
  });
  const missingClients = codigoTList
    .filter((codigoT) => !existingClientCodes.has(codigoT))
    .map((codigoT) => ({
      codigoT,
      nome: clientNameByCode.get(codigoT) || null,
      nomeFantasia: null,
      unidade: null,
      cnpj: null,
      ativo: "Sim",
      mrrReal: null,
    }));
  for (let index = 0; index < missingClients.length; index += 300) {
    await db.insert(clientes).values(missingClients.slice(index, index + 300)).onDuplicateKeyUpdate({
      set: { nome: sql`COALESCE(nome, VALUES(nome))` },
    });
  }

  const years = Array.from(new Set(normalizedRows.map((row) => row.ano)));
  const existingKeys = new Set<string>();
  for (let index = 0; index < codigoTList.length; index += 400) {
    const codes = codigoTList.slice(index, index + 400);
    const found = await db
      .select({ codigoT: receitaContabil.codigoT, mes: receitaContabil.mes, ano: receitaContabil.ano })
      .from(receitaContabil)
      .where(and(inArray(receitaContabil.codigoT, codes), inArray(receitaContabil.ano, years)));
    found.forEach((row) => existingKeys.add(`${row.codigoT}|${row.mes}|${row.ano}`));
  }

  let inserted = 0;
  let updated = 0;
  normalizedRows.forEach((row) => {
    if (existingKeys.has(`${row.codigoT}|${row.mes}|${row.ano}`)) updated++;
    else inserted++;
  });

  for (let index = 0; index < normalizedRows.length; index += 300) {
    await db.insert(receitaContabil).values(normalizedRows.slice(index, index + 300)).onDuplicateKeyUpdate({
      set: {
        clienteNome: sql`COALESCE(NULLIF(VALUES(cliente_nome), ''), cliente_nome)`,
        valor: sql`VALUES(valor)`,
      },
    });
  }

  return { inserted, updated, clientesCriados: missingClients.length, errors };
}

export async function upsertOrganizacoes(rows: any[]) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  const errors: { line: number; error: string }[] = [];

  // Passo 1: Coletar todos os CNPJs únicos para buscar códigos T em batch
  const allCnpjs = new Set<string>();
  for (const row of rows) {
    const cnpjOrg = row.cliente_organizacao_cnpj?.toString().replace(/[^\d]/g, '').trim();
    const cnpjErp = row.cliente_erp_cnpj?.toString().replace(/[^\d]/g, '').trim();
    if (cnpjOrg) allCnpjs.add(cnpjOrg);
    if (cnpjErp) allCnpjs.add(cnpjErp);
  }

  // Passo 2: Buscar todos os códigos T por CNPJ na tabela de clientes
  const cnpjToCodigosT = new Map<string, string[]>();
  if (allCnpjs.size > 0) {
    const cnpjArray = Array.from(allCnpjs);
    // Buscar em batches de 500
    for (let b = 0; b < cnpjArray.length; b += 500) {
      const batch = cnpjArray.slice(b, b + 500);
      const inList = batch.map(c => `'${c}'`).join(',');
      const clienteResult = await db.execute(
        sql.raw(`SELECT codigo_t, REPLACE(REPLACE(REPLACE(cnpj, '.', ''), '-', ''), '/', '') as cnpj_limpo FROM clientes WHERE REPLACE(REPLACE(REPLACE(cnpj, '.', ''), '-', ''), '/', '') IN (${inList})`)
      );
      const clienteRows2 = (clienteResult as any)[0] || clienteResult;
      for (const cr of clienteRows2 as any[]) {
        const cnpjLimpo = cr.cnpj_limpo?.toString().trim();
        if (!cnpjLimpo || !cr.codigo_t) continue;
        if (!cnpjToCodigosT.has(cnpjLimpo)) cnpjToCodigosT.set(cnpjLimpo, []);
        const arr = cnpjToCodigosT.get(cnpjLimpo)!;
        if (!arr.includes(cr.codigo_t)) arr.push(cr.codigo_t);
      }
    }
  }

  // Passo 3: Processar cada linha
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    try {
      if (!row.organizacao_id) {
        errors.push({ line: i + 2, error: "OrganizacaoId é obrigatório" });
        continue;
      }

      const orgId = row.organizacao_id.trim();
      const orgNome = row.organizacao?.trim() || null;
      const tenantId = row.tenant_id != null && String(row.tenant_id).trim() ? Number(row.tenant_id) : null;
      const canalInformado = normalizeOrganizationChannel(row.canal);

      // Buscar códigos T pelos CNPJs desta linha
      const cnpjOrg = row.cliente_organizacao_cnpj?.toString().replace(/[^\d]/g, '').trim();
      const cnpjErp = row.cliente_erp_cnpj?.toString().replace(/[^\d]/g, '').trim();

      const codigosT = new Set<string>();
      if (cnpjOrg && cnpjToCodigosT.has(cnpjOrg)) {
        for (const ct of cnpjToCodigosT.get(cnpjOrg)!) codigosT.add(ct);
      }
      if (cnpjErp && cnpjToCodigosT.has(cnpjErp)) {
        for (const ct of cnpjToCodigosT.get(cnpjErp)!) codigosT.add(ct);
      }

      // Também considerar codigo_t explícito se vier na planilha (retrocompatibilidade)
      if (row.codigo_t?.trim()) {
        codigosT.add(row.codigo_t.trim());
      }

      if (codigosT.size === 0) {
        // Nenhum código T encontrado: criar/atualizar uma única linha com tenantId
        const existingAll = await db
          .select()
          .from(organizacoes)
          .where(eq(organizacoes.organizacaoId, orgId));

        if (existingAll.length > 0) {
          const updates: any = {};
          if (orgNome) updates.organizacao = orgNome;
          if (tenantId != null) updates.tenantId = tenantId;
          if (canalInformado) updates.canal = canalInformado;
          if (Object.keys(updates).length > 0) {
            await db.update(organizacoes).set(updates).where(eq(organizacoes.organizacaoId, orgId));
          }
          updated++;
        } else {
            await db.insert(organizacoes).values({
              organizacaoId: orgId,
              organizacao: orgNome,
              tenantId: tenantId,
              codigoT: null,
              canal: canalInformado || classifyOrganizationChannel(orgNome),
            });
          inserted++;
        }
      } else {
        // Encontrou código(s) T: criar uma linha para cada
        for (const codigoT of codigosT) {
          // Verificar se já existe com mesmo organizacaoId + codigoT
          const existing = await db
            .select()
            .from(organizacoes)
            .where(
              and(
                eq(organizacoes.organizacaoId, orgId),
                eq(organizacoes.codigoT, codigoT)
              )
            )
            .limit(1);

          if (existing.length > 0) {
            // Já existe com mesmo código T: apenas atualizar nome/tenant se necessário
            const updates: any = {};
            if (orgNome) updates.organizacao = orgNome;
            if (tenantId != null) updates.tenantId = tenantId;
            if (canalInformado) updates.canal = canalInformado;
            if (Object.keys(updates).length > 0) {
              await db.update(organizacoes).set(updates).where(eq(organizacoes.id, existing[0].id));
              updated++;
            } else {
              skipped++;
            }
            continue;
          }

          // Verificar se existe registro com NULL codigo_t para esta org
          const existingNullCodigo = await db
            .select()
            .from(organizacoes)
            .where(
              and(
                eq(organizacoes.organizacaoId, orgId),
                sql`${organizacoes.codigoT} IS NULL`
              )
            )
            .limit(1);

          if (existingNullCodigo.length > 0) {
            // Atualizar o registro sem código T
            const updates: any = { codigoT: codigoT };
            if (orgNome) updates.organizacao = orgNome;
            if (tenantId != null) updates.tenantId = tenantId;
            if (canalInformado) updates.canal = canalInformado;
            await db.update(organizacoes).set(updates).where(eq(organizacoes.id, existingNullCodigo[0].id));
            updated++;
          } else {
            // Criar novo registro
            await db.insert(organizacoes).values({
              organizacaoId: orgId,
              organizacao: orgNome,
              tenantId: tenantId,
              codigoT: codigoT,
              canal: canalInformado || classifyOrganizationChannel(orgNome),
            });
            inserted++;
          }
        }
      }
    } catch (e: any) {
      errors.push({ line: i + 2, error: e.message || "Erro desconhecido" });
    }
  }

  return { inserted, updated, skipped, errors };
}

// ========== AGRUPADORES HELPERS ==========

export async function getAllAgrupadores() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(agrupadores).orderBy(asc(agrupadores.nome));
}

export async function createAgrupador(nome: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(agrupadores).values({ nome, protegido: false });
}

export async function updateAgrupador(id: number, nome: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const existing = await db.select().from(agrupadores).where(eq(agrupadores.id, id)).limit(1);
  if (existing.length === 0) throw new Error("Agrupador não encontrado");
  if (existing[0].protegido) throw new Error("Agrupador protegido não pode ser editado");
  await db.update(agrupadores).set({ nome }).where(eq(agrupadores.id, id));
}

export async function deleteAgrupador(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const existing = await db.select().from(agrupadores).where(eq(agrupadores.id, id)).limit(1);
  if (existing.length === 0) throw new Error("Agrupador não encontrado");
  if (existing[0].protegido) throw new Error("Agrupador protegido não pode ser excluído");
  const linked = await db
    .select()
    .from(planos)
    .where(eq(planos.agrupador, existing[0].nome))
    .limit(1);
  if (linked.length > 0) throw new Error("Agrupador vinculado a planos ativos não pode ser excluído");
  await db.delete(agrupadores).where(eq(agrupadores.id, id));
}

// ========== ORGANIZAÇÕES HELPERS ==========

export async function getAllOrganizacoes() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(organizacoes).orderBy(asc(organizacoes.organizacao));
}

export async function createOrganizacao(data: {
  organizacaoId: string;
  organizacao: string;
  tenantId?: number;
  codigoT?: string;
  canal?: OrganizationChannel;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(organizacoes).values({
    organizacaoId: data.organizacaoId,
    organizacao: data.organizacao,
    tenantId: data.tenantId || null,
    codigoT: data.codigoT || null,
    canal: data.canal || classifyOrganizationChannel(data.organizacao),
  });
}

export async function updateOrganizacao(
  id: number,
  data: { organizacao?: string; tenantId?: number; codigoT?: string; organizacaoId?: string; canal?: OrganizationChannel }
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const existing = await db.select({ organizacaoId: organizacoes.organizacaoId }).from(organizacoes).where(eq(organizacoes.id, id)).limit(1);
  await db
    .update(organizacoes)
    .set({
      organizacao: data.organizacao,
      tenantId: data.tenantId,
      codigoT: data.codigoT,
      organizacaoId: data.organizacaoId,
      canal: data.canal,
    })
    .where(eq(organizacoes.id, id));
  if (data.canal && existing[0]?.organizacaoId) {
    await db.update(organizacoes).set({ canal: data.canal }).where(eq(organizacoes.organizacaoId, existing[0].organizacaoId));
  }
}

export async function deleteOrganizacao(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(organizacoes).where(eq(organizacoes.id, id));
}

// ========== PLANOS HELPERS ==========

export async function getAllPlanos() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(planos).orderBy(asc(planos.descricaoProduto));
}

export async function updatePlano(
  codigoProduto: string,
  data: { descricaoProduto?: string; tipoContrato?: string; agrupador?: string; produto?: string; plano?: string; tipoReceita?: string }
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const updateSet: Record<string, any> = {};
  if (data.descricaoProduto !== undefined) updateSet.descricaoProduto = data.descricaoProduto;
  if (data.tipoContrato !== undefined) updateSet.tipoContrato = data.tipoContrato;
  if (data.agrupador !== undefined) updateSet.agrupador = data.agrupador;
  if (data.produto !== undefined) updateSet.produto = data.produto;
  if (data.plano !== undefined) updateSet.plano = data.plano;
  if (data.tipoReceita !== undefined) updateSet.tipoReceita = data.tipoReceita;
  if (Object.keys(updateSet).length === 0) return;
  await db.update(planos).set(updateSet).where(eq(planos.codigoProduto, codigoProduto));
}

export async function deletePlano(codigoProduto: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // Check if plano is linked to any contract
  const linked = await db
    .select()
    .from(contratos)
    .where(eq(contratos.codigoProduto, codigoProduto))
    .limit(1);
  if (linked.length > 0) throw new Error("Plano vinculado a contratos não pode ser excluído");
  await db.delete(planos).where(eq(planos.codigoProduto, codigoProduto));
}

// ========== MATCH PLANOS BY DESCRICAO (for extension fallback) ==========

export async function matchPlanosByDescricao(descriptions: string[]): Promise<Record<string, string>> {
  const db = await getDb();
  if (!db || descriptions.length === 0) return {};
  
  // Get all planos for matching
  const allPlanos = await db.select({
    codigoProduto: planos.codigoProduto,
    descricaoProduto: planos.descricaoProduto,
  }).from(planos);
  
  // Build a map: description (from Guia) → codigo_produto
  // Match strategy: check if the Guia description starts with or contains the plano description
  const result: Record<string, string> = {};
  
  for (const desc of descriptions) {
    const descUpper = desc.toUpperCase().trim();
    let bestMatch: { codigo: string; len: number } | null = null;
    
    for (const p of allPlanos) {
      const planoDesc = (p.descricaoProduto || '').toUpperCase().trim();
      if (!planoDesc) continue;
      
      // Check if the Guia description starts with or contains the plano description
      if (descUpper.startsWith(planoDesc) || descUpper.includes(planoDesc) || planoDesc.startsWith(descUpper)) {
        // Prefer longest match (most specific)
        if (!bestMatch || planoDesc.length > bestMatch.len) {
          bestMatch = { codigo: p.codigoProduto, len: planoDesc.length };
        }
      }
    }
    
    if (bestMatch) {
      result[desc] = bestMatch.codigo;
    }
  }
  
  return result;
}

// ========== FILTER HELPERS ==========

export async function getDistinctProdutos(): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  const result = await db.execute(sql`
    SELECT DISTINCT produto FROM planos WHERE produto IS NOT NULL AND produto != '' ORDER BY produto
  `);
  return ((result as any)[0] || []).map((r: any) => r.produto);
}

export async function getDistinctTiposContrato(): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  const result = await db.execute(sql`
    SELECT DISTINCT tipo_contrato FROM planos WHERE tipo_contrato IS NOT NULL AND tipo_contrato != '' ORDER BY tipo_contrato
  `);
  return ((result as any)[0] || []).map((r: any) => r.tipo_contrato);
}

export async function getDistinctAgrupadores(): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  const result = await db.execute(sql`
    SELECT DISTINCT agrupador FROM planos WHERE agrupador IS NOT NULL AND agrupador != '' ORDER BY agrupador
  `);
  return ((result as any)[0] || []).map((r: any) => r.agrupador);
}

export async function getDistinctPlanos(): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  const result = await db.execute(sql`
    SELECT DISTINCT plano FROM planos WHERE plano IS NOT NULL AND plano != '' ORDER BY plano
  `);
  return ((result as any)[0] || []).map((r: any) => r.plano);
}

export async function createPlano(data: {
  codigoProduto: string;
  descricaoProduto?: string;
  tipoContrato?: string;
  agrupador?: string;
  produto?: string;
  plano?: string;
  tipoReceita?: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(planos).values({
    codigoProduto: data.codigoProduto,
    descricaoProduto: data.descricaoProduto || null,
    tipoContrato: data.tipoContrato || null,
    agrupador: data.agrupador || null,
    produto: data.produto || null,
    plano: data.plano || null,
    tipoReceita: data.tipoReceita || null,
  });
}

// ========== ANALYTICS HELPERS ==========

export async function getMRRByProduto(): Promise<{ produto: string; mrr: number }[]> {
  const db = await getDb();
  if (!db) return [];
  const result = await db.execute(sql`
    SELECT 
      COALESCE(p.produto, 'Não identificado') as produto,
      SUM(ct.valor_total_contrato) as mrr
    FROM contratos ct
    JOIN clientes c ON c.codigo_t = ct.codigo_t
    LEFT JOIN planos p ON p.codigo_produto = ct.codigo_produto
    WHERE ct.status_contrato = 'ATIVO'
    AND p.codigo_produto IS NOT NULL
    AND p.agrupador NOT IN ('Pedido Coleta', 'Pedido Full')
    GROUP BY COALESCE(p.produto, 'Não identificado')
    ORDER BY mrr DESC
  `);
  return ((result as any)[0] || []).map((r: any) => ({
    produto: r.produto || 'Não identificado',
    mrr: Number(r.mrr || 0),
  }));
}

export async function getMRRByAgrupador(): Promise<{ agrupador: string; mrr: number }[]> {
  const db = await getDb();
  if (!db) return [];
  const result = await db.execute(sql`
    SELECT 
      CASE WHEN p.agrupador IS NULL OR p.agrupador = '' THEN 'Não identificado' ELSE p.agrupador END as agrupador,
      SUM(ct.valor_total_contrato) as mrr
    FROM contratos ct
    JOIN clientes c ON c.codigo_t = ct.codigo_t
    LEFT JOIN planos p ON p.codigo_produto = ct.codigo_produto
    WHERE ct.status_contrato = 'ATIVO'
    AND p.codigo_produto IS NOT NULL
    AND (p.agrupador IS NULL OR p.agrupador NOT IN ('Pedido Coleta', 'Pedido Full'))
    GROUP BY CASE WHEN p.agrupador IS NULL OR p.agrupador = '' THEN 'Não identificado' ELSE p.agrupador END
    ORDER BY mrr DESC
  `);
  return ((result as any)[0] || []).map((r: any) => ({
    agrupador: r.agrupador || 'Não identificado',
    mrr: Number(r.mrr || 0),
  }));
}

export async function getMRRByPlano(): Promise<{ plano: string; mrr: number; clientes: number }[]> {
  const db = await getDb();
  if (!db) return [];
  // For each client, assign a SINGLE plano: the one from the active contract with the highest value.
  // Then sum the TOTAL MRR of that client (all contracts with registered plans, excl Pedido Coleta/Full).
  const result = await db.execute(sql`
    SELECT 
      client_plano.plano,
      SUM(client_mrr.total_mrr) as mrr,
      COUNT(DISTINCT client_plano.codigo_t) as clientes
    FROM (
      SELECT ranked.codigo_t, ranked.plano
      FROM (
        SELECT 
          ct.codigo_t,
          p.plano,
          ROW_NUMBER() OVER (PARTITION BY ct.codigo_t ORDER BY ct.valor_total_contrato DESC) as rn
        FROM contratos ct
        JOIN planos p ON p.codigo_produto = ct.codigo_produto
        WHERE ct.status_contrato = 'ATIVO'
        AND p.plano IS NOT NULL AND p.plano != ''
      ) ranked
      WHERE ranked.rn = 1
    ) client_plano
    JOIN (
      SELECT ct_m.codigo_t, SUM(ct_m.valor_total_contrato) as total_mrr
      FROM contratos ct_m
      JOIN planos p_m ON p_m.codigo_produto = ct_m.codigo_produto
      WHERE ct_m.status_contrato = 'ATIVO'
      AND p_m.agrupador NOT IN ('Pedido Coleta', 'Pedido Full')
      GROUP BY ct_m.codigo_t
    ) client_mrr ON client_mrr.codigo_t = client_plano.codigo_t
    GROUP BY client_plano.plano
    ORDER BY mrr DESC
  `);
  return ((result as any)[0] || []).map((r: any) => ({
    plano: r.plano,
    mrr: Number(r.mrr || 0),
    clientes: Number(r.clientes || 0),
  }));
}

// ========== UNREGISTERED PRODUCTS ==========

export async function getUnregisteredProducts(): Promise<{ codigoProduto: string; descricaoProduto: string }[]> {
  const db = await getDb();
  if (!db) return [];
  const result = await db.execute(sql`
    SELECT ct.codigo_produto as codigo_produto, MAX(ct.descricao_produto) as descricao_produto
    FROM contratos ct
    WHERE ct.codigo_produto IS NOT NULL
    AND ct.codigo_produto != ''
    AND NOT EXISTS (
      SELECT 1 FROM planos p WHERE p.codigo_produto = ct.codigo_produto
    )
    GROUP BY ct.codigo_produto
    ORDER BY ct.codigo_produto
  `);
  return ((result as any)[0] || []).map((r: any) => ({
    codigoProduto: r.codigo_produto || '',
    descricaoProduto: r.descricao_produto || '',
  }));
}

// ========== RECEITA MENSAL ANALYTICS ==========

export async function getReceitaMensal(tipo: 'total' | 'liquido' = 'total'): Promise<{ mes: string; ano: number; valor: number }[]> {
  const db = await getDb();
  if (!db) return [];
  const releasedKeys = await getReleasedCompetenceKeys();
  const fatorLiqReceita = await getFatorLiquido();
  const excecoesSet = await getExcecoesCompetenciaSet();
  const competEfetiva = buildCompetenciaEfetivaSQL(excecoesSet);
  const valorColExpr = tipo === 'liquido' ? `(CAST(tf.val_total AS DECIMAL(14,2)) * ${fatorLiqReceita})` : 'CAST(tf.val_total AS DECIMAL(14,2))';
  const result = await db.execute(sql.raw(`
    SELECT 
      (${competEfetiva}) as compet_efetiva,
      COALESCE(SUM(${valorColExpr}), 0) as valor
    FROM totvs_faturamento tf
    JOIN planos p ON p.codigo_produto = tf.produto
    WHERE (${competEfetiva}) IS NOT NULL AND (${competEfetiva}) != ''
    AND ${buildDuplicateExclusionSQL('tf')}
    GROUP BY compet_efetiva
    ORDER BY SUBSTRING(compet_efetiva, 4, 4) ASC, SUBSTRING(compet_efetiva, 1, 2) ASC
  `));
  const MONTHS = ['', 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];
  return ((result as any)[0] || [])
    .filter((r: any) => releasedKeys.has(competenciaBrToKey(r.compet_efetiva) || ""))
    .map((r: any) => {
    const parts = (r.compet_efetiva || '').split('/');
    const monthNum = parseInt(parts[0] || '0', 10);
    const ano = parseInt(parts[1] || '0', 10);
    return {
      mes: MONTHS[monthNum] || parts[0],
      ano,
      valor: Number(r.valor || 0),
    };
  });
}

// ========== FATURAMENTO POR PRODUTO MENSAL ==========

export interface FaturamentoProdutoMensalItem {
  compet: string; // "01/2026"
  serie: string; // "ERP", "HUB Transacional", "HUB Recorrente", etc.
  valor: number;
}

/**
 * Retorna faturamento mensal agrupado por produto.
 * Para o produto HUB, divide em Transacional e Recorrente usando a coluna tipo_receita da tabela planos.
 */
export async function getFaturamentoPorProdutoMensal(tipo: 'total' | 'liquido' = 'total'): Promise<FaturamentoProdutoMensalItem[]> {
  const db = await getDb();
  if (!db) return [];
  const releasedKeys = await getReleasedCompetenceKeys();
  const fator = await getFatorLiquido();
  const excecoesSet = await getExcecoesCompetenciaSet();
  const competEfetiva = buildCompetenciaEfetivaSQL(excecoesSet);
  const valorExpr = tipo === 'liquido' ? `(CAST(tf.val_total AS DECIMAL(14,2)) * ${fator})` : 'CAST(tf.val_total AS DECIMAL(14,2))';
  const result = await db.execute(sql.raw(`
    SELECT 
      (${competEfetiva}) as compet_efetiva,
      COALESCE(p.produto, 'Não identificado') as produto,
      COALESCE(p.tipo_receita, 'Recorrente') as tipo_receita,
      COALESCE(SUM(${valorExpr}), 0) as valor
    FROM totvs_faturamento tf
    JOIN planos p ON p.codigo_produto = tf.produto
    WHERE (${competEfetiva}) IS NOT NULL AND (${competEfetiva}) != ''
    AND ${buildDuplicateExclusionSQL('tf')}
    GROUP BY compet_efetiva, p.produto, p.tipo_receita
    ORDER BY SUBSTRING(compet_efetiva, 4, 4) ASC, SUBSTRING(compet_efetiva, 1, 2) ASC
  `));
  return ((result as any)[0] || [])
    .filter((r: any) => releasedKeys.has(competenciaBrToKey(r.compet_efetiva) || ""))
    .map((r: any) => {
    const produto = r.produto || 'Não identificado';
    const tipoReceita = r.tipo_receita || 'Recorrente';
    let serie = produto;
    if (produto.toUpperCase() === 'HUB') {
      serie = `HUB ${tipoReceita}`;
    }
    return {
      compet: r.compet_efetiva,
      serie,
      valor: Number(r.valor || 0),
    };
  });
}

// ========== MRR MENSAL (a partir de Jan/2026) ==========

export interface MRRMensalItem {
  mes: string; // "2026-01", "2026-02", etc.
  mrr: number;
}

/**
 * Calcula o MRR ativo em cada mês a partir de Jan/2026.
 * Um contrato contribui para o MRR de um mês se:
 * - data_assinatura_item <= último dia do mês
 * - E (status = 'ATIVO' OU data_situacao >= primeiro dia do mês para CANCELADO/SUSPENSO)
 * - E está vinculado a um plano cadastrado (excluindo Pedido Coleta e Pedido Full)
 */
export async function getMRRMensal(): Promise<MRRMensalItem[]> {
  const db = await getDb();
  if (!db) return [];
  const releasedKeys = await getReleasedCompetenceKeys();

  // Generate months from 2026-01 to current month
  const startYear = 2026;
  const startMonth = 1;
  const now = new Date();
  const endYear = now.getFullYear();
  const endMonth = now.getMonth() + 1;

  const months: { year: number; month: number; label: string }[] = [];
  let y = startYear;
  let m = startMonth;
  while (y < endYear || (y === endYear && m <= endMonth)) {
    const label = `${y}-${String(m).padStart(2, '0')}`;
    if (releasedKeys.has(label)) months.push({ year: y, month: m, label });
    m++;
    if (m > 12) { m = 1; y++; }
  }

  const results: MRRMensalItem[] = [];

  for (const { year, month, label } of months) {
    const firstDay = `${year}-${String(month).padStart(2, '0')}-01`;
    const lastDay = new Date(year, month, 0).toISOString().split('T')[0]; // last day of month

    const result = await db.execute(sql`
      SELECT COALESCE(SUM(ct.valor_total_contrato), 0) as mrr
      FROM contratos ct
      JOIN planos p ON p.codigo_produto = ct.codigo_produto
      WHERE p.agrupador NOT IN ('Pedido Coleta', 'Pedido Full')
      AND ct.data_assinatura_item IS NOT NULL
      AND ct.data_assinatura_item <= ${lastDay}
      AND (
        ct.status_contrato = 'ATIVO'
        OR (ct.status_contrato IN ('CANCELADO', 'SUSPENSO') AND ct.data_situacao >= ${firstDay})
      )
    `);
    const mrr = Number((result as any)[0]?.[0]?.mrr || 0);
    results.push({ mes: label, mrr });
  }

  return results;
}

// ========== NMRR, CHURN, EXPANSION ==========

export interface MRRMovementItem {
  mes: string; // "2026-01", "2026-02", etc.
  newMRR: number;      // Novos contratos assinados no mês
  churn: number;       // Contratos cancelados/suspensos no mês (valor negativo)
  expansion: number;   // Expansão = contratos TROCADO que entraram no mês (upgrade)
}

/**
 * Calcula movimentações de MRR por mês:
 * - New MRR: contratos com data_assinatura_item no mês (primeira assinatura do cliente para aquele produto)
 * - Churn: contratos com data_situacao no mês e status CANCELADO/SUSPENSO
 * - Expansion: contratos TROCADO com data_assinatura_item no mês (representam upgrade/mudança)
 */
export async function getMRRMovements(): Promise<MRRMovementItem[]> {
  const db = await getDb();
  if (!db) return [];
  const releasedKeys = await getReleasedCompetenceKeys();

  const startYear = 2026;
  const startMonth = 1;
  const now = new Date();
  const endYear = now.getFullYear();
  const endMonth = now.getMonth() + 1;

  const months: { year: number; month: number; label: string }[] = [];
  let y = startYear;
  let m = startMonth;
  while (y < endYear || (y === endYear && m <= endMonth)) {
    const label = `${y}-${String(m).padStart(2, '0')}`;
    if (releasedKeys.has(label)) months.push({ year: y, month: m, label });
    m++;
    if (m > 12) { m = 1; y++; }
  }

  const results: MRRMovementItem[] = [];

  for (const { year, month, label } of months) {
    const firstDay = `${year}-${String(month).padStart(2, '0')}-01`;
    const lastDay = new Date(year, month, 0).toISOString().split('T')[0];

    // New MRR: contratos ATIVO com data_assinatura_item no mês
    const newResult = await db.execute(sql`
      SELECT COALESCE(SUM(ct.valor_total_contrato), 0) as valor
      FROM contratos ct
      JOIN planos p ON p.codigo_produto = ct.codigo_produto
      WHERE p.agrupador NOT IN ('Pedido Coleta', 'Pedido Full')
      AND ct.status_contrato = 'ATIVO'
      AND ct.data_assinatura_item >= ${firstDay}
      AND ct.data_assinatura_item <= ${lastDay}
    `);
    const newMRR = Number((newResult as any)[0]?.[0]?.valor || 0);

    // Churn: contratos CANCELADO/SUSPENSO com data_situacao no mês
    const churnResult = await db.execute(sql`
      SELECT COALESCE(SUM(ct.valor_total_contrato), 0) as valor
      FROM contratos ct
      JOIN planos p ON p.codigo_produto = ct.codigo_produto
      WHERE p.agrupador NOT IN ('Pedido Coleta', 'Pedido Full')
      AND ct.status_contrato IN ('CANCELADO', 'SUSPENSO')
      AND ct.data_situacao >= ${firstDay}
      AND ct.data_situacao <= ${lastDay}
    `);
    const churn = Number((churnResult as any)[0]?.[0]?.valor || 0);

    // Expansion: desativado (TROCADO agora é tratado como inativo)
    const expansion = 0;

    results.push({ mes: label, newMRR, churn: -churn, expansion });
  }

  return results;
}

// ========== MRR MOVEMENT DETAIL (drill-down) ==========

export interface MRRMovementDetailItem {
  codigoT: string;
  nome: string;
  nomeFantasia: string | null;
  plano: string;
  mrrTotal: number;
  dataAssinatura: string | null;
  dataSituacao: string | null;
  statusContrato: string;
}

/**
 * Retorna os clientes agrupados para um tipo de movimentação em um mês específico.
 * Cada cliente aparece uma única vez com o MRR total.
 * O plano é identificado pelo contrato vinculado a um tipo contrato que tenha a coluna 'plano' preenchida.
 * @param tipo - 'newMRR' | 'churn' | 'expansion'
 * @param mes - formato "2026-01"
 */
export async function getMRRMovementDetail(
  tipo: 'newMRR' | 'churn' | 'expansion',
  mes: string
): Promise<MRRMovementDetailItem[]> {
  const db = await getDb();
  if (!db) return [];
  const releasedKeys = await getReleasedCompetenceKeys();
  if (!releasedKeys.has(mes)) return [];

  const [yearStr, monthStr] = mes.split('-');
  const year = parseInt(yearStr);
  const month = parseInt(monthStr);
  const firstDay = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(year, month, 0).toISOString().split('T')[0];

  let whereCondition;

  if (tipo === 'newMRR') {
    whereCondition = sql`
      ct.status_contrato = 'ATIVO'
      AND ct.data_assinatura_item >= ${firstDay}
      AND ct.data_assinatura_item <= ${lastDay}
    `;
  } else if (tipo === 'churn') {
    whereCondition = sql`
      ct.status_contrato IN ('CANCELADO', 'SUSPENSO')
      AND ct.data_situacao >= ${firstDay}
      AND ct.data_situacao <= ${lastDay}
    `;
  } else {
    // expansion (desativado - TROCADO agora é inativo, retorna vazio)
    whereCondition = sql`
      1 = 0
    `;
  }

  // Get grouped data by client with MRR total
  const query = sql`
    SELECT 
      ct.codigo_t,
      c.nome,
      c.nome_fantasia,
      SUM(ct.valor_total_contrato) as mrr_total,
      (
        SELECT p_plan.plano
        FROM contratos ct_plan
        JOIN planos p_plan ON p_plan.codigo_produto = ct_plan.codigo_produto
        WHERE ct_plan.codigo_t = ct.codigo_t
        AND p_plan.plano IS NOT NULL AND p_plan.plano != ''
        ORDER BY FIELD(ct_plan.status_contrato, 'ATIVO', 'TROCADO', 'SUSPENSO', 'CANCELADO'), ct_plan.data_assinatura_item DESC
        LIMIT 1
      ) as plano,
      (
        SELECT ct_plan2.data_assinatura_item
        FROM contratos ct_plan2
        JOIN planos p_plan2 ON p_plan2.codigo_produto = ct_plan2.codigo_produto
        WHERE ct_plan2.codigo_t = ct.codigo_t
        AND p_plan2.plano IS NOT NULL AND p_plan2.plano != ''
        ORDER BY FIELD(ct_plan2.status_contrato, 'ATIVO', 'TROCADO', 'SUSPENSO', 'CANCELADO'), ct_plan2.data_assinatura_item DESC
        LIMIT 1
      ) as plano_data_assinatura,
      (
        SELECT ct_plan3.data_situacao
        FROM contratos ct_plan3
        JOIN planos p_plan3 ON p_plan3.codigo_produto = ct_plan3.codigo_produto
        WHERE ct_plan3.codigo_t = ct.codigo_t
        AND p_plan3.plano IS NOT NULL AND p_plan3.plano != ''
        ORDER BY FIELD(ct_plan3.status_contrato, 'ATIVO', 'TROCADO', 'SUSPENSO', 'CANCELADO'), ct_plan3.data_assinatura_item DESC
        LIMIT 1
      ) as plano_data_situacao,
      (
        SELECT ct_plan4.status_contrato
        FROM contratos ct_plan4
        JOIN planos p_plan4 ON p_plan4.codigo_produto = ct_plan4.codigo_produto
        WHERE ct_plan4.codigo_t = ct.codigo_t
        AND p_plan4.plano IS NOT NULL AND p_plan4.plano != ''
        ORDER BY FIELD(ct_plan4.status_contrato, 'ATIVO', 'TROCADO', 'SUSPENSO', 'CANCELADO'), ct_plan4.data_assinatura_item DESC
        LIMIT 1
      ) as plano_status
    FROM contratos ct
    JOIN planos p ON p.codigo_produto = ct.codigo_produto
    LEFT JOIN clientes c ON c.codigo_t = ct.codigo_t
    WHERE p.agrupador NOT IN ('Pedido Coleta', 'Pedido Full')
    AND ${whereCondition}
    GROUP BY ct.codigo_t, c.nome, c.nome_fantasia
    ORDER BY mrr_total DESC
  `;

  const result = await db.execute(query);
  return ((result as any)[0] || []).map((r: any) => ({
    codigoT: r.codigo_t || '',
    nome: r.nome || '',
    nomeFantasia: r.nome_fantasia || null,
    plano: r.plano || 'Plano não Identificado',
    mrrTotal: Number(r.mrr_total || 0),
    dataAssinatura: r.plano ? (r.plano_data_assinatura || null) : null,
    dataSituacao: r.plano ? (r.plano_data_situacao || null) : null,
    statusContrato: r.plano ? (r.plano_status || '') : '',
  }));
}


// ========== EXPORT HELPERS ==========

export async function getClientesExport(params: ClienteListParams) {
  const db = await getDb();
  if (!db) return { rows: [], months: [], agrupadores: [], faturamentoCompet: '' };
  const latestReleased = await getLatestReleasedCompetence();
  const latestFatCompet = latestReleased?.compet || "";
  const latestReleasedMesAbrev = latestReleased ? MESES_ABREV[latestReleased.mes - 1] : "";

  // Reuse the same WHERE clause logic from getClientesList
  let whereClause = sql`1=1`;
  if (params.search) {
    const searchPattern = `%${params.search}%`;
    const normalizedSearch = params.search.replace(/[.\-\/]/g, '');
    const cnpjPattern = `%${normalizedSearch}%`;
    whereClause = sql`(
      c.codigo_t LIKE ${searchPattern}
      OR c.nome LIKE ${searchPattern}
      OR c.nome_fantasia LIKE ${searchPattern}
      OR REPLACE(REPLACE(REPLACE(c.cnpj, '.', ''), '-', ''), '/', '') LIKE ${cnpjPattern}
      OR EXISTS (
        SELECT 1 FROM organizacoes org_s
        WHERE org_s.codigo_t = c.codigo_t
        AND org_s.organizacao LIKE ${searchPattern}
      )
    )`;
  }
  if (params.filter === "lexos" || params.filter === undefined) {
    const lexosCondition = sql`(
      EXISTS (
        SELECT 1 FROM contratos ct_f
        JOIN planos p_f ON p_f.codigo_produto = ct_f.codigo_produto
        WHERE ct_f.codigo_t = c.codigo_t
      )
      OR EXISTS (
        SELECT 1 FROM totvs_faturamento tf_f
        JOIN planos p_tf ON p_tf.codigo_produto = tf_f.produto
        WHERE tf_f.cliente_fatu = c.codigo_t
      )
      OR EXISTS (SELECT 1 FROM receita_contabil rc WHERE rc.codigo_t = c.codigo_t)
    )`;
    whereClause = sql`${whereClause} AND ${lexosCondition}`;
  }
  if ((params.statusFilter === "ativos" || params.statusFilter === undefined) && params.inconsistencia !== 'receitaSemContrato' && params.inconsistencia !== 'pedidosSemReceita' && params.inconsistencia !== 'faturamentoSemReceita' && params.inconsistencia !== 'receitaSemFaturamento') {
    const ativosCondition = sql`(
      EXISTS (
        SELECT 1 FROM contratos ct_a
        JOIN planos p_a ON p_a.codigo_produto = ct_a.codigo_produto
        WHERE ct_a.codigo_t = c.codigo_t AND ct_a.status_contrato = 'ATIVO'
      )
      OR EXISTS (
        SELECT 1 FROM totvs_faturamento tf_a2
        JOIN planos p_tfa2 ON p_tfa2.codigo_produto = tf_a2.produto
        WHERE tf_a2.cliente_fatu = c.codigo_t
        AND tf_a2.compet = ${latestFatCompet}
      )
      OR EXISTS (
        SELECT 1 FROM receita_contabil rc_a2
        WHERE rc_a2.codigo_t = c.codigo_t
        AND rc_a2.mes = ${latestReleasedMesAbrev}
        AND rc_a2.ano = ${latestReleased?.ano || 0}
      )
    )`;
    whereClause = sql`${whereClause} AND ${ativosCondition}`;
  }
  if (params.organizacaoId) {
    const orgCondition = sql`EXISTS (
      SELECT 1 FROM organizacoes o_f WHERE o_f.codigo_t = c.codigo_t AND o_f.organizacao_id = ${params.organizacaoId}
    )`;
    whereClause = sql`${whereClause} AND ${orgCondition}`;
  }
  // Inconsistency filter
  if (params.inconsistencia && params.inconsistencia !== 'none') {
    if (params.inconsistencia === 'semReceita') {
      whereClause = sql`${whereClause} AND EXISTS (
        SELECT 1 FROM contratos ct_ir
        JOIN planos p_ir ON p_ir.codigo_produto = ct_ir.codigo_produto
        WHERE ct_ir.codigo_t = c.codigo_t AND ct_ir.status_contrato = 'ATIVO'
      ) AND NOT EXISTS (
        SELECT 1 FROM receita_contabil rc_ir WHERE rc_ir.codigo_t = c.codigo_t
      )`;
    } else if (params.inconsistencia === 'semPlanoPrincipal') {
      whereClause = sql`${whereClause} AND EXISTS (
        SELECT 1 FROM contratos ct_ip
        JOIN planos p_ip2 ON p_ip2.codigo_produto = ct_ip.codigo_produto
        WHERE ct_ip.codigo_t = c.codigo_t AND ct_ip.status_contrato = 'ATIVO'
      ) AND NOT EXISTS (
        SELECT 1 FROM contratos ct2_ip
        JOIN planos p_ip ON p_ip.codigo_produto = ct2_ip.codigo_produto
        WHERE ct2_ip.codigo_t = c.codigo_t
        AND ct2_ip.status_contrato = 'ATIVO'
        AND (p_ip.tipo_contrato LIKE '%Lexos RP%' OR p_ip.tipo_contrato LIKE '%Lexos HUB Principal%' OR p_ip.tipo_contrato = 'Lexos ERP' OR p_ip.tipo_contrato LIKE '%Lexus RP%' OR p_ip.tipo_contrato LIKE '%Lexus HUB Principal%' OR p_ip.tipo_contrato LIKE '%Lexus Hub Principal%')
      ) AND EXISTS (
        SELECT 1 FROM contratos ct3_ip
        JOIN planos p3_ip ON p3_ip.codigo_produto = ct3_ip.codigo_produto
        WHERE ct3_ip.codigo_t = c.codigo_t
        AND ct3_ip.status_contrato = 'ATIVO'
        AND p3_ip.agrupador != 'CNPJ Adicional' AND p3_ip.agrupador NOT LIKE '%CNPJ Adicional%'
      )`;
    } else if (params.inconsistencia === 'hubSemTenant') {
      whereClause = sql`${whereClause} AND EXISTS (
        SELECT 1 FROM contratos ct_it
        JOIN planos p_it ON p_it.codigo_produto = ct_it.codigo_produto
        WHERE ct_it.codigo_t = c.codigo_t
        AND ct_it.status_contrato = 'ATIVO'
        AND (p_it.produto LIKE '%HUB%' OR p_it.produto LIKE '%Hub%')
      ) AND NOT EXISTS (
        SELECT 1 FROM organizacoes o_it
        WHERE o_it.codigo_t = c.codigo_t
        AND o_it.tenant_id IS NOT NULL
      )`;
    } else if (params.inconsistencia === 'hubSemPedidoColeta') {
      whereClause = sql`${whereClause} AND EXISTS (
        SELECT 1 FROM contratos ct_ic
        JOIN planos p_ic ON p_ic.codigo_produto = ct_ic.codigo_produto
        WHERE ct_ic.codigo_t = c.codigo_t
        AND ct_ic.status_contrato = 'ATIVO'
        AND (p_ic.produto LIKE '%HUB%' OR p_ic.produto LIKE '%Hub%')
        AND p_ic.agrupador != 'CNPJ Adicional' AND p_ic.agrupador NOT LIKE '%CNPJ Adicional%'
      ) AND NOT EXISTS (
        SELECT 1 FROM contratos ct2_ic
        JOIN planos p2_ic ON p2_ic.codigo_produto = ct2_ic.codigo_produto
        WHERE ct2_ic.codigo_t = c.codigo_t
        AND ct2_ic.status_contrato = 'ATIVO'
        AND p2_ic.agrupador = 'Pedido Coleta'
      )`;
    } else if (params.inconsistencia === 'receitaSemContrato') {
      whereClause = sql`${whereClause} AND EXISTS (
        SELECT 1 FROM receita_contabil rc_rsc
        INNER JOIN (
          SELECT mes, ano FROM receita_contabil
          ORDER BY ano DESC, FIELD(mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ') DESC
          LIMIT 1
        ) ult ON rc_rsc.mes = ult.mes AND rc_rsc.ano = ult.ano
        WHERE rc_rsc.codigo_t = c.codigo_t AND rc_rsc.valor > 0
      ) AND NOT EXISTS (
        SELECT 1 FROM contratos ct_rsc
        JOIN planos p_rsc ON p_rsc.codigo_produto = ct_rsc.codigo_produto
        CROSS JOIN (
          SELECT mes, ano FROM receita_contabil
          ORDER BY ano DESC, FIELD(mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ') DESC
          LIMIT 1
        ) ult2
        WHERE ct_rsc.codigo_t = c.codigo_t
        AND ct_rsc.data_assinatura_item <= LAST_DAY(CONCAT(ult2.ano, '-', LPAD(FIELD(ult2.mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'), 2, '0'), '-01'))
        AND (
          ct_rsc.status_contrato NOT IN ('CANCELADO', 'SUSPENSO')
          OR ct_rsc.data_situacao > LAST_DAY(CONCAT(ult2.ano, '-', LPAD(FIELD(ult2.mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'), 2, '0'), '-01'))
        )
      )`;
    } else if (params.inconsistencia === 'pedidosSemReceita') {
      whereClause = sql`${whereClause} AND EXISTS (
        SELECT 1 FROM organizacoes o_psr
        WHERE o_psr.codigo_t = c.codigo_t AND o_psr.tenant_id IS NOT NULL
      ) AND EXISTS (
        SELECT 1 FROM organizacoes o_psr2
        Join vendas_diarias vd_psr ON vd_psr.tenant_id = o_psr2.tenant_id
        CROSS JOIN (
          SELECT LAST_DAY(CONCAT(ano, '-', LPAD(FIELD(mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'), 2, '0'), '-01')) as ultimo_dia
          FROM receita_contabil
          ORDER BY ano DESC, FIELD(mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ') DESC
          LIMIT 1
        ) ult_psr
        WHERE o_psr2.codigo_t = c.codigo_t
        AND DATE_FORMAT(vd_psr.dia, '%Y-%m') >= DATE_FORMAT(ult_psr.ultimo_dia, '%Y-%m')
        AND vd_psr.pedidos > 0
      ) AND NOT EXISTS (
        SELECT 1 FROM receita_contabil rc_psr
        INNER JOIN (
          SELECT mes, ano FROM receita_contabil
          ORDER BY ano DESC, FIELD(mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ') DESC
          LIMIT 1
        ) ult_psr2 ON rc_psr.mes = ult_psr2.mes AND rc_psr.ano = ult_psr2.ano
        WHERE rc_psr.codigo_t = c.codigo_t AND rc_psr.valor > 0
      ) AND EXISTS (
        SELECT 1 FROM contratos ct_psr
        JOIN planos p_psr ON p_psr.codigo_produto = ct_psr.codigo_produto
        CROSS JOIN (
          SELECT LAST_DAY(CONCAT(ano, '-', LPAD(FIELD(mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'), 2, '0'), '-01')) as ultimo_dia
          FROM receita_contabil
          ORDER BY ano DESC, FIELD(mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ') DESC
          LIMIT 1
        ) ult_psr3
        WHERE ct_psr.codigo_t = c.codigo_t
        AND ct_psr.data_assinatura_item <= ult_psr3.ultimo_dia
      )`;
    } else if (params.inconsistencia === 'faturamentoSemReceita') {
      whereClause = sql`${whereClause} AND EXISTS (
        SELECT 1 FROM totvs_faturamento tf_fsr
        JOIN planos p_fsr ON p_fsr.codigo_produto = tf_fsr.produto
        CROSS JOIN (
          SELECT mes, ano FROM receita_contabil
          ORDER BY ano DESC, FIELD(mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ') DESC
          LIMIT 1
        ) ult_fsr
        WHERE tf_fsr.cliente_fatu = c.codigo_t
        AND tf_fsr.compet = CONCAT(LPAD(FIELD(ult_fsr.mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'), 2, '0'), '/', ult_fsr.ano)
        AND CAST(tf_fsr.val_total AS DECIMAL(14,2)) > 0
      ) AND NOT EXISTS (
        SELECT 1 FROM receita_contabil rc_fsr
        INNER JOIN (
          SELECT mes, ano FROM receita_contabil
          ORDER BY ano DESC, FIELD(mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ') DESC
          LIMIT 1
        ) ult_fsr2 ON rc_fsr.mes = ult_fsr2.mes AND rc_fsr.ano = ult_fsr2.ano
        WHERE rc_fsr.codigo_t = c.codigo_t AND rc_fsr.valor > 0
      )`;
    } else if (params.inconsistencia === 'receitaSemFaturamento') {
      whereClause = sql`${whereClause} AND EXISTS (
        SELECT 1 FROM receita_contabil rc_rsf
        INNER JOIN (
          SELECT mes, ano FROM receita_contabil
          ORDER BY ano DESC, FIELD(mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ') DESC
          LIMIT 1
        ) ult_rsf ON rc_rsf.mes = ult_rsf.mes AND rc_rsf.ano = ult_rsf.ano
        WHERE rc_rsf.codigo_t = c.codigo_t AND rc_rsf.valor > 0
      ) AND NOT EXISTS (
        SELECT 1 FROM totvs_faturamento tf_rsf
        JOIN planos p_rsf ON p_rsf.codigo_produto = tf_rsf.produto
        CROSS JOIN (
          SELECT mes, ano FROM receita_contabil
          ORDER BY ano DESC, FIELD(mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ') DESC
          LIMIT 1
        ) ult_rsf2
        WHERE tf_rsf.cliente_fatu = c.codigo_t
        AND tf_rsf.compet = CONCAT(LPAD(FIELD(ult_rsf2.mes, 'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'), 2, '0'), '/', ult_rsf2.ano)
        AND CAST(tf_rsf.val_total AS DECIMAL(14,2)) > 0
      )`;
    }
  }
  if (params.produtoFilter) {
    const prodCondition = sql`EXISTS (
      SELECT 1 FROM contratos ct_pf
      JOIN planos p_pf ON p_pf.codigo_produto = ct_pf.codigo_produto
      WHERE ct_pf.codigo_t = c.codigo_t
      AND ct_pf.status_contrato = 'ATIVO'
      AND p_pf.produto = ${params.produtoFilter}
    )`;
    whereClause = sql`${whereClause} AND ${prodCondition}`;
  }
  if (params.tipoPlanoFilter && params.tipoPlanoFilter.length > 0) {
    let tipoInClause = sql`(`;
    params.tipoPlanoFilter.forEach((val, idx) => {
      tipoInClause = idx === 0 ? sql`${tipoInClause}${val}` : sql`${tipoInClause}, ${val}`;
    });
    tipoInClause = sql`${tipoInClause})`;
    const tipoCondition = sql`EXISTS (
      SELECT 1 FROM contratos ct_tp
      JOIN planos p_tp ON p_tp.codigo_produto = ct_tp.codigo_produto
      WHERE ct_tp.codigo_t = c.codigo_t
      AND ct_tp.status_contrato = 'ATIVO'
      AND p_tp.tipo_contrato IN ${tipoInClause}
    )`;
    whereClause = sql`${whereClause} AND ${tipoCondition}`;
  }
  if (params.agrupadorFilter && params.agrupadorFilter.length > 0) {
    let agrupInClause = sql`(`;
    params.agrupadorFilter.forEach((val, idx) => {
      agrupInClause = idx === 0 ? sql`${agrupInClause}${val}` : sql`${agrupInClause}, ${val}`;
    });
    agrupInClause = sql`${agrupInClause})`;
    const agrupCondition = sql`EXISTS (
      SELECT 1 FROM contratos ct_ag
      JOIN planos p_ag ON p_ag.codigo_produto = ct_ag.codigo_produto
      WHERE ct_ag.codigo_t = c.codigo_t
      AND ct_ag.status_contrato = 'ATIVO'
      AND p_ag.agrupador IN ${agrupInClause}
    )`;
    whereClause = sql`${whereClause} AND ${agrupCondition}`;
  }
  if (params.planoFilter && params.planoFilter.length > 0) {
    let planoInClause = sql`(`;
    params.planoFilter.forEach((val, idx) => {
      planoInClause = idx === 0 ? sql`${planoInClause}${val}` : sql`${planoInClause}, ${val}`;
    });
    planoInClause = sql`${planoInClause})`;
    const planoCondition = sql`EXISTS (
      SELECT 1 FROM contratos ct_pl
      JOIN planos p_pl ON p_pl.codigo_produto = ct_pl.codigo_produto
      WHERE ct_pl.codigo_t = c.codigo_t
      AND ct_pl.status_contrato = 'ATIVO'
      AND p_pl.plano IN ${planoInClause}
    )`;
    whereClause = sql`${whereClause} AND ${planoCondition}`;
  }
  if (params.dataContratacaoDe) {
    const dataContratacaoDeCondition = sql`(
      SELECT MIN(ct_dc.data_assinatura_item)
      FROM contratos ct_dc
      JOIN planos p_dc ON p_dc.codigo_produto = ct_dc.codigo_produto
      WHERE ct_dc.codigo_t = c.codigo_t
    ) >= ${params.dataContratacaoDe}`;
    whereClause = sql`${whereClause} AND ${dataContratacaoDeCondition}`;
  }
  if (params.dataContratacaoAte) {
    const dataContratacaoAteCondition = sql`(
      SELECT MIN(ct_dca.data_assinatura_item)
      FROM contratos ct_dca
      JOIN planos p_dca ON p_dca.codigo_produto = ct_dca.codigo_produto
      WHERE ct_dca.codigo_t = c.codigo_t
    ) <= ${params.dataContratacaoAte}`;
    whereClause = sql`${whereClause} AND ${dataContratacaoAteCondition}`;
  }

  // 1. Get the latest faturamento competencia available (format MM/YYYY) using competência efetiva
  const excecoesSetExport = await getExcecoesCompetenciaSet();
  const competEfetivaExport = buildCompetenciaEfetivaSQL(excecoesSetExport);
  // Keep months empty - we no longer export monthly receita columns
  const months: { mes: string; ano: number }[] = [];

  // 2. Get all distinct agrupadores from planos
  const agrupResult = await db.execute(sql`
    SELECT DISTINCT agrupador FROM planos WHERE agrupador IS NOT NULL AND agrupador != '' ORDER BY agrupador
  `);
  const allAgrupadores: string[] = ((agrupResult as any)[0] || []).map((r: any) => r.agrupador).filter((a: string) => a !== 'Pedido Coleta' && a !== 'Pedido Full');

  // 3. Get all clients matching the filters (no pagination)
  const clientsResult = await db.execute(sql`
    SELECT 
      c.codigo_t,
      c.nome,
      c.cnpj,
      (
        SELECT GROUP_CONCAT(DISTINCT p.produto SEPARATOR ' / ')
        FROM contratos ct2
        JOIN planos p ON p.codigo_produto = ct2.codigo_produto
        WHERE ct2.codigo_t = c.codigo_t
        AND ct2.status_contrato = 'ATIVO'
      ) as produtos,
      (
        SELECT p6.plano
        FROM contratos ct6
        JOIN planos p6 ON p6.codigo_produto = ct6.codigo_produto
        WHERE ct6.codigo_t = c.codigo_t
        AND p6.plano IS NOT NULL AND p6.plano != ''
        ORDER BY FIELD(ct6.status_contrato, 'ATIVO', 'TROCADO', 'SUSPENSO', 'CANCELADO'), ct6.data_assinatura_item DESC
        LIMIT 1
      ) as plano,
      (
        SELECT COALESCE(SUM(ct3.valor_total_contrato), 0)
        FROM contratos ct3
        JOIN planos p3 ON p3.codigo_produto = ct3.codigo_produto
        WHERE ct3.codigo_t = c.codigo_t
        AND ct3.status_contrato = 'ATIVO'
        AND p3.agrupador NOT IN ('Pedido Coleta', 'Pedido Full')
      ) as valor_contrato,
      (
        SELECT MIN(ct4.data_assinatura_item)
        FROM contratos ct4
        JOIN planos p4 ON p4.codigo_produto = ct4.codigo_produto
        WHERE ct4.codigo_t = c.codigo_t
      ) as data_contratacao,
      CASE 
        WHEN EXISTS (
          SELECT 1 FROM contratos ct
          JOIN planos p_sc ON p_sc.codigo_produto = ct.codigo_produto
          WHERE ct.codigo_t = c.codigo_t 
          AND ct.status_contrato = 'ATIVO'
        ) THEN 'Ativo'
        ELSE 'Inativo'
      END as status_calculado,
      (
        SELECT COALESCE(SUM(ct5.valor_total_contrato), 0)
        FROM contratos ct5
        JOIN planos p5 ON p5.codigo_produto = ct5.codigo_produto
        WHERE ct5.codigo_t = c.codigo_t
        AND ct5.status_contrato = 'ATIVO'
        AND p5.agrupador = 'Pedido Full'
      ) as pedido_full,
      (
        SELECT COALESCE(SUM(ct7.valor_total_contrato), 0)
        FROM contratos ct7
        JOIN planos p7 ON p7.codigo_produto = ct7.codigo_produto
        WHERE ct7.codigo_t = c.codigo_t
        AND ct7.status_contrato = 'ATIVO'
        AND p7.agrupador = 'Pedido Coleta'
      ) as pedido_coleta,
      (
        SELECT o.organizacao_id FROM organizacoes o WHERE o.codigo_t = c.codigo_t LIMIT 1
      ) as organizacao_id,
      (
        SELECT o.organizacao FROM organizacoes o WHERE o.codigo_t = c.codigo_t LIMIT 1
      ) as organizacao_nome,
      (
        SELECT o.tenant_id FROM organizacoes o WHERE o.codigo_t = c.codigo_t AND o.tenant_id IS NOT NULL LIMIT 1
      ) as tenant_id,
      c.ultima_sync_faturamento,
      c.ultima_sync_contratos
    FROM clientes c
    WHERE ${whereClause}
    ORDER BY c.nome ASC
  `);

  const clientRows = (clientsResult as any)[0] || [];
  const codigoTs = clientRows.map((r: any) => r.codigo_t);

  if (codigoTs.length === 0) {
    return { rows: [], months, agrupadores: allAgrupadores, faturamentoCompet: latestFatCompet };
  }

  // 4. Get faturamento for all clients in the latest competencia (JOIN with planos)
  const fatorLiqExport = await getFatorLiquido();
  const fatColExport = params.tipoFaturamento === 'liquido' ? `(CAST(tf.val_total AS DECIMAL(14,2)) * ${fatorLiqExport})` : 'CAST(tf.val_total AS DECIMAL(14,2))';
  let faturamentoMap: Record<string, number> = {};
  if (latestFatCompet) {
    const fatResult = await db.execute(sql.raw(`
      SELECT tf.cliente_fatu as codigo_t, COALESCE(SUM(${fatColExport}), 0) as total
      FROM totvs_faturamento tf
      JOIN planos p ON p.codigo_produto = tf.produto
      WHERE tf.cliente_fatu IN (SELECT c.codigo_t FROM clientes c WHERE 1=1)
      AND (${competEfetivaExport}) = '${latestFatCompet}'
      AND ${buildDuplicateExclusionSQL('tf')}
      GROUP BY tf.cliente_fatu
    `));
    const fatRows = (fatResult as any)[0] || [];
    for (const r of fatRows) {
      faturamentoMap[r.codigo_t] = Number(r.total || 0);
    }
  }

  // 5. Get receita by agrupador for all clients
  let agrupadorMap: Record<string, Record<string, number>> = {};
  if (allAgrupadores.length > 0) {
    const agrupReceitaResult = await db.execute(sql`
      SELECT ct.codigo_t, p.agrupador, COALESCE(SUM(ct.valor_total_contrato), 0) as total
      FROM contratos ct
      JOIN planos p ON p.codigo_produto = ct.codigo_produto
      WHERE ct.codigo_t IN (SELECT c.codigo_t FROM clientes c WHERE ${whereClause})
      AND ct.status_contrato = 'ATIVO'
      AND p.agrupador IS NOT NULL AND p.agrupador != ''
      GROUP BY ct.codigo_t, p.agrupador
    `);
    const agrupRows = (agrupReceitaResult as any)[0] || [];
    for (const r of agrupRows) {
      if (!agrupadorMap[r.codigo_t]) agrupadorMap[r.codigo_t] = {};
      agrupadorMap[r.codigo_t][r.agrupador] = Number(r.total || 0);
    }
  }

  // 6. Build export rows
  const rows = clientRows.map((c: any) => {
    const row: Record<string, any> = {
      organizacao_id: c.organizacao_id || '',
      organizacao_nome: c.organizacao_nome || '',
      tenant_id: c.tenant_id || '',
      codigo_t: c.codigo_t,
      nome: c.nome || '',
      cnpj: c.cnpj || '',
      produto: c.produtos || '',
      plano: c.plano || '',
      mrr: Number(c.valor_contrato || 0),
      data_contratacao: c.data_contratacao || '',
      status: c.status_calculado || '',
      faturamento: faturamentoMap[c.codigo_t] || 0,
    };

    // Add agrupador receita
    for (const agr of allAgrupadores) {
      row[`agrup_${agr}`] = agrupadorMap[c.codigo_t]?.[agr] || 0;
    }

    // Add pedido full and coleta
    row.pedido_full = Number(c.pedido_full || 0);
    row.pedido_coleta = Number(c.pedido_coleta || 0);

    return row;
  });

  return { rows, months, agrupadores: allAgrupadores, faturamentoCompet: latestFatCompet };
}

// ===== GMV Hub =====

/**
 * Parse month header like "Jan/2025" or "Jan2025" into { mes: 'Jan', ano: 2025 }
 */
function parseMonthHeader(header: string): { mes: string; ano: number } | null {
  // Formats: "Jan/2025", "Jan2025", "Fev/2025"
  const match = header.match(/^([A-Za-z]{3})\/?(\d{4})$/);
  if (!match) return null;
  const mesRaw = match[1];
  const ano = parseInt(match[2], 10);
  // Normalize: first letter uppercase, rest lowercase, then map to 3-letter code
  const mesMap: Record<string, string> = {
    jan: 'Jan', fev: 'Fev', mar: 'Mar', abr: 'Abr', mai: 'Mai', jun: 'Jun',
    jul: 'Jul', ago: 'Ago', set: 'Set', out: 'Out', nov: 'Nov', dez: 'Dez',
  };
  const mes = mesMap[mesRaw.toLowerCase()];
  if (!mes || isNaN(ano)) return null;
  return { mes, ano };
}

export interface UpsertGmvParams {
  rows: { tenantId: number; ano: number; mes: number; plataforma: string; isFulfillment: boolean; plataformaLabel: string; valor: number }[];
  mode: 'overwrite' | 'addNew';
}

const MES_NUM_TO_ABBR: Record<number, string> = {
  1: 'Jan', 2: 'Fev', 3: 'Mar', 4: 'Abr', 5: 'Mai', 6: 'Jun',
  7: 'Jul', 8: 'Ago', 9: 'Set', 10: 'Out', 11: 'Nov', 12: 'Dez',
};

export async function upsertGmvHub(params: UpsertGmvParams) {
  const db = await getDb();
  if (!db) return { inserted: 0, updated: 0, skipped: 0 };

  let inserted = 0;
  let updated = 0;
  let skipped = 0;

  const tuples = params.rows.map(r => ({
    tenantId: r.tenantId,
    mes: MES_NUM_TO_ABBR[r.mes] || 'Jan',
    ano: r.ano,
    plataforma: r.plataforma,
    isFulfillment: r.isFulfillment ? 1 : 0,
    plataformaLabel: r.plataformaLabel,
    valor: r.valor,
  }));

  if (tuples.length === 0) return { inserted: 0, updated: 0, skipped: 0 };

  const BATCH_SIZE = 500;
  for (let i = 0; i < tuples.length; i += BATCH_SIZE) {
    const batch = tuples.slice(i, i + BATCH_SIZE);

    if (params.mode === 'overwrite') {
      // Delete existing records for each tenant/mes/ano combination before inserting
      const deleteKeys = new Set<string>();
      for (const t of batch) {
        deleteKeys.add(`${t.tenantId}|${t.mes}|${t.ano}`);
      }
      for (const key of deleteKeys) {
        const [tid, mes, ano] = key.split('|');
        await db.execute(sql`
          DELETE FROM gmv_hub WHERE tenant_id = ${Number(tid)} AND mes = ${mes} AND ano = ${Number(ano)}
        `);
      }
      const valuesSql = batch.map(t =>
        sql`(${t.tenantId}, ${t.mes}, ${t.ano}, ${t.plataforma}, ${t.isFulfillment}, ${t.plataformaLabel}, ${t.valor})`
      );
      await db.execute(sql`
        INSERT INTO gmv_hub (tenant_id, mes, ano, plataforma, is_fulfillment, plataforma_label, valor)
        VALUES ${sql.join(valuesSql, sql`, `)}
      `);
      inserted += batch.length;
    } else {
      const valuesSql = batch.map(t =>
        sql`(${t.tenantId}, ${t.mes}, ${t.ano}, ${t.plataforma}, ${t.isFulfillment}, ${t.plataformaLabel}, ${t.valor})`
      );
      const result = await db.execute(sql`
        INSERT IGNORE INTO gmv_hub (tenant_id, mes, ano, plataforma, is_fulfillment, plataforma_label, valor)
        VALUES ${sql.join(valuesSql, sql`, `)}
      `);
      const affectedRows = (result as any)[0]?.affectedRows || 0;
      inserted += affectedRows;
      skipped += batch.length - affectedRows;
    }
  }

  return { inserted, updated, skipped };
}

export async function getGmvHubData() {
  const db = await getDb();
  if (!db) return { rows: [], months: [] };

  const monthsResult = await db.execute(sql`
    SELECT DISTINCT mes, ano FROM gmv_hub
    ORDER BY ano ASC, FIELD(mes, 'Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez') ASC
  `);
  const months: { mes: string; ano: number }[] = ((monthsResult as any)[0] || []).map((r: any) => ({
    mes: r.mes, ano: r.ano,
  }));

  const dataResult = await db.execute(sql`SELECT tenant_id, mes, ano, SUM(CAST(valor AS DECIMAL(14,2))) as valor FROM gmv_hub GROUP BY tenant_id, mes, ano ORDER BY tenant_id, ano, FIELD(mes, 'Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez')`);
  const dataRows = (dataResult as any)[0] || [];

  // Group by tenant (already aggregated by SUM)
  const tenantMap: Record<number, Record<string, number>> = {};
  for (const r of dataRows) {
    if (!tenantMap[r.tenant_id]) tenantMap[r.tenant_id] = {};
    tenantMap[r.tenant_id][`${r.mes}/${r.ano}`] = Number(r.valor || 0);
  }

  const rows = Object.entries(tenantMap).map(([tid, values]) => ({
    tenantId: Number(tid),
    values,
  }));

  return { rows, months };
}

// ===== Pedidos Hub =====

export interface UpsertPedidosParams {
  rows: { tenantId: number; ano: number; mes: number; plataforma: string; isFulfillment: boolean; plataformaLabel: string; quantidade: number }[];
  mode: 'overwrite' | 'addNew';
}

export async function upsertPedidosHub(params: UpsertPedidosParams) {
  const db = await getDb();
  if (!db) return { inserted: 0, updated: 0, skipped: 0 };

  let inserted = 0;
  let updated = 0;
  let skipped = 0;

  const tuples = params.rows.map(r => ({
    tenantId: r.tenantId,
    mes: MES_NUM_TO_ABBR[r.mes] || 'Jan',
    ano: r.ano,
    plataforma: r.plataforma,
    isFulfillment: r.isFulfillment ? 1 : 0,
    plataformaLabel: r.plataformaLabel,
    quantidade: r.quantidade,
  }));

  if (tuples.length === 0) return { inserted: 0, updated: 0, skipped: 0 };

  const BATCH_SIZE = 500;
  for (let i = 0; i < tuples.length; i += BATCH_SIZE) {
    const batch = tuples.slice(i, i + BATCH_SIZE);

    if (params.mode === 'overwrite') {
      // Delete existing records for each tenant/mes/ano combination before inserting
      const deleteKeys = new Set<string>();
      for (const t of batch) {
        deleteKeys.add(`${t.tenantId}|${t.mes}|${t.ano}`);
      }
      for (const key of deleteKeys) {
        const [tid, mes, ano] = key.split('|');
        await db.execute(sql`
          DELETE FROM pedidos_hub WHERE tenant_id = ${Number(tid)} AND mes = ${mes} AND ano = ${Number(ano)}
        `);
      }
      const valuesSql = batch.map(t =>
        sql`(${t.tenantId}, ${t.mes}, ${t.ano}, ${t.plataforma}, ${t.isFulfillment}, ${t.plataformaLabel}, ${t.quantidade})`
      );
      await db.execute(sql`
        INSERT INTO pedidos_hub (tenant_id, mes, ano, plataforma, is_fulfillment, plataforma_label, quantidade)
        VALUES ${sql.join(valuesSql, sql`, `)}
      `);
      inserted += batch.length;
    } else {
      const valuesSql = batch.map(t =>
        sql`(${t.tenantId}, ${t.mes}, ${t.ano}, ${t.plataforma}, ${t.isFulfillment}, ${t.plataformaLabel}, ${t.quantidade})`
      );
      const result = await db.execute(sql`
        INSERT IGNORE INTO pedidos_hub (tenant_id, mes, ano, plataforma, is_fulfillment, plataforma_label, quantidade)
        VALUES ${sql.join(valuesSql, sql`, `)}
      `);
      const affectedRows = (result as any)[0]?.affectedRows || 0;
      inserted += affectedRows;
      skipped += batch.length - affectedRows;
    }
  }

  return { inserted, updated, skipped };
}

export async function getPedidosHubData() {
  const db = await getDb();
  if (!db) return { rows: [], months: [] };

  const monthsResult = await db.execute(sql`
    SELECT DISTINCT mes, ano FROM pedidos_hub
    ORDER BY ano ASC, FIELD(mes, 'Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez') ASC
  `);
  const months: { mes: string; ano: number }[] = ((monthsResult as any)[0] || []).map((r: any) => ({
    mes: r.mes, ano: r.ano,
  }));

  const dataResult = await db.execute(sql`SELECT tenant_id, mes, ano, SUM(quantidade) as quantidade FROM pedidos_hub GROUP BY tenant_id, mes, ano ORDER BY tenant_id, ano, FIELD(mes, 'Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez')`);
  const dataRows = (dataResult as any)[0] || [];

  const tenantMap: Record<number, Record<string, number>> = {};
  for (const r of dataRows) {
    if (!tenantMap[r.tenant_id]) tenantMap[r.tenant_id] = {};
    tenantMap[r.tenant_id][`${r.mes}/${r.ano}`] = Number(r.quantidade || 0);
  }

  const rows = Object.entries(tenantMap).map(([tid, values]) => ({
    tenantId: Number(tid),
    values,
  }));

  return { rows, months };
}

// ===== Organizações Hub =====

/**
 * List organizations that have a tenant_id filled.
 * For each org, compute:
 * - MRR: sum of valor_total_contrato from active contracts of all linked clients,
 *   joined with planos (excluding Pedido Coleta / Pedido Full agrupadores)
 * - Plano: identified from the contract linked to a tipo_contrato with plano column filled
 * - Último GMV: value from the latest month available in gmv_hub for this tenant
 * - Contrato Ativo: whether any linked client has an active contract with a registered tipo_contrato
 */
export async function getOrganizacoesHub(search?: string, tipoFaturamento: 'liquido' | 'bruto' = 'bruto', fatCompet?: string, unidadeCode?: string) {
  const db = await getDb();
  if (!db) return { rows: [], latestGmvMes: null, latestGmvAno: null, latestFatCompet: null, availableFatMonths: [] };
  const releasedKeys = await getReleasedCompetenceKeys();
  const releasedKeyList = Array.from(releasedKeys);
  const releasedVendasCondition = releasedKeyList.length > 0
    ? sql`AND DATE_FORMAT(vd2.dia, '%Y-%m') IN (${sql.join(releasedKeyList.map((key) => sql`${key}`), sql`, `)})`
    : sql`AND 1 = 0`;
  const releasedUsageCondition = releasedKeyList.length > 0
    ? sql`AND CONCAT(tuh.ano, '-', LPAD(tuh.mes, 2, '0')) IN (${sql.join(releasedKeyList.map((key) => sql`${key}`), sql`, `)})`
    : sql`AND 1 = 0`;
  const releasedCategoryCondition = releasedKeyList.length > 0
    ? sql`AND DATE_FORMAT(vendas_cat.dia, '%Y-%m') IN (${sql.join(releasedKeyList.map((key) => sql`${key}`), sql`, `)})`
    : sql`AND 1 = 0`;
  const fatorLiqOrg = await getFatorLiquido();
  const fatColOrg = tipoFaturamento === 'liquido' ? `(CAST(tf.val_total AS DECIMAL(14,2)) * ${fatorLiqOrg})` : 'CAST(tf.val_total AS DECIMAL(14,2))';

  // Find the latest month available in vendas_diarias globally
  const latestGmvResult = await db.execute(sql`
    SELECT DISTINCT DATE_FORMAT(dia, '%Y-%m') as ultimo_mes
    FROM vendas_diarias
    ORDER BY ultimo_mes DESC
  `);
  const latestGmvMesAno = (((latestGmvResult as any)[0] || []) as any[])
    .map((row) => String(row.ultimo_mes || ""))
    .find((key) => releasedKeys.has(key)) || null;
  const latestGmvMes = latestGmvMesAno ? latestGmvMesAno : null;
  const latestGmvAno = latestGmvMesAno ? latestGmvMesAno.split('-')[0] : null;

  // Find the latest compet available in totvs_faturamento (using competência efetiva)
  const excecoesSetOrg = await getExcecoesCompetenciaSet();
  const competEfetivaOrg = buildCompetenciaEfetivaSQL(excecoesSetOrg);
  
  // Get available months for the selector
  const availableMonthsResult = await db.execute(sql.raw(`
    SELECT DISTINCT (${competEfetivaOrg}) as compet_efetiva FROM totvs_faturamento tf
    JOIN planos p ON p.codigo_produto = tf.produto
    WHERE (${competEfetivaOrg}) IS NOT NULL AND (${competEfetivaOrg}) != ''
    ORDER BY SUBSTRING(compet_efetiva, 4, 4) DESC, SUBSTRING(compet_efetiva, 1, 2) DESC
  `));
  const availableFatMonths: string[] = ((availableMonthsResult as any)[0] || [])
    .map((r: any) => r.compet_efetiva)
    .filter((compet: string) => releasedKeys.has(competenciaBrToKey(compet) || ""));
  
  const requestedFatKey = competenciaBrToKey(fatCompet);
  const latestFatCompet = requestedFatKey && releasedKeys.has(requestedFatKey) ? fatCompet! : availableFatMonths[0] || null;

  // Find the latest pedidos month (same as GMV since both come from vendas_diarias)
  const latestPedidoMesAno = latestGmvMesAno;

  // Optimized: use pre-aggregated CTEs/subqueries joined once instead of correlated subqueries per row
  const result = await db.execute(sql`
    SELECT 
      base.organizacao_id,
      base.nome,
      base.tenant_id,
      COALESCE(mrr_agg.mrr, 0) as mrr,
      plano_agg.plano as plano,
      base.total_clientes,
      gmv_agg.valor as ultimo_gmv,
      COALESCE(fat_hub_agg.faturamento_hub, 0) as faturamento_hub,
      COALESCE(receita_hub_agg.receita_hub, 0) as receita_hub,
      COALESCE(contrato_hub_principal_agg.tem_contrato_hub_principal, 0) as tem_contrato_hub_principal,
      COALESCE(contrato_agg.tem_contrato, 0) as tem_contrato_ativo,
      COALESCE(fat_agg.faturamento, 0) as faturamento,
      COALESCE(pedidos_agg.tem_pedidos, 0) as tem_pedidos,
      COALESCE(contrato_principal_agg.tem_contrato_principal, 0) as tem_contrato_principal,
      contrato_principal_agg.max_assinatura_principal as max_assinatura_principal,
      COALESCE(fat_qualquer_agg.tem_fat_qualquer, 0) as tem_fat_qualquer,
      COALESCE(fat_lexos_agg.tem_fat_lexos, 0) as tem_fat_lexos,
      COALESCE(fat_principal_agg.fat_principal, 0) as fat_principal,
      COALESCE(incon_agg.cliente_nao_localizado, 0) as cliente_nao_localizado,
      COALESCE(fat_sem_contrato_agg.tem_fat_sem_contrato, 0) as tem_fat_sem_contrato,
      COALESCE(receita_contabil_agg.receita_contabil, 0) as receita_contabil,
      COALESCE(ativo_sem_fat_agg.ativo_sem_faturamento, 0) as ativo_sem_faturamento,
      usage_agg.ultima_atividade as ultima_atividade,
      base.codigos_clientes,
      cat_agg.categoria_raiz as categoria_principal
    FROM (
      SELECT 
        o.organizacao_id,
        MAX(o.organizacao) as nome,
        MAX(o.tenant_id) as tenant_id,
        COUNT(DISTINCT o.codigo_t) as total_clientes,
        GROUP_CONCAT(DISTINCT o.codigo_t ORDER BY o.codigo_t SEPARATOR ',') as codigos_clientes
      FROM organizacoes o
      WHERE o.tenant_id IS NOT NULL
      AND o.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
      ${search ? (() => {
        const searchPattern = `%${search}%`;
        const normalizedSearch = search.replace(/[.\-\/]/g, '');
        const cnpjPattern = `%${normalizedSearch}%`;
        return sql`
          AND o.organizacao_id IN (
            SELECT DISTINCT org_search.organizacao_id
            FROM organizacoes org_search
            LEFT JOIN clientes c_search ON c_search.codigo_t = org_search.codigo_t
            WHERE org_search.tenant_id IS NOT NULL
            AND (
              org_search.organizacao LIKE ${searchPattern}
              OR CAST(org_search.tenant_id AS CHAR) LIKE ${searchPattern}
              OR org_search.codigo_t LIKE ${searchPattern}
              OR c_search.nome LIKE ${searchPattern}
              OR c_search.nome_fantasia LIKE ${searchPattern}
              OR REPLACE(REPLACE(REPLACE(c_search.cnpj, '.', ''), '-', ''), '/', '') LIKE ${cnpjPattern}
            )
          )
        `;
      })() : sql``}
      ${unidadeCode ? (() => {
        return sql`
          AND o.codigo_t IN (
            SELECT c_uv.codigo_t FROM clientes c_uv WHERE c_uv.unidade_venda_code = ${unidadeCode}
          )
        `;
      })() : sql``}
      GROUP BY o.organizacao_id
      UNION ALL
      SELECT 
        CONCAT('pedidos-only-', vd2.tenant_id) as organizacao_id,
        CONCAT('Tenant ', vd2.tenant_id, ' (sem cliente)') as nome,
        vd2.tenant_id as tenant_id,
        0 as total_clientes,
        '' as codigos_clientes
      FROM vendas_diarias vd2
      WHERE vd2.pedidos > 0
      ${releasedVendasCondition}
      AND vd2.tenant_id NOT IN (SELECT DISTINCT tenant_id FROM organizacoes WHERE tenant_id IS NOT NULL)
      AND CAST(vd2.tenant_id AS CHAR) NOT IN (SELECT tenant_id FROM test_tenants)
      ${search ? (() => {
        const searchPattern = `%${search}%`;
        return sql`AND CAST(vd2.tenant_id AS CHAR) LIKE ${searchPattern}`;
      })() : sql``}
      GROUP BY vd2.tenant_id
    ) base
    LEFT JOIN (
      SELECT 
        o.organizacao_id,
        SUM(ct.valor_total_contrato) as mrr
      FROM organizacoes o
      JOIN contratos ct ON ct.codigo_t = o.codigo_t AND ct.status_contrato = 'ATIVO'
      JOIN planos p ON p.codigo_produto = ct.codigo_produto AND p.agrupador NOT IN ('Pedido Coleta', 'Pedido Full')
      WHERE o.tenant_id IS NOT NULL
      GROUP BY o.organizacao_id
    ) mrr_agg ON mrr_agg.organizacao_id = base.organizacao_id
    LEFT JOIN (
      SELECT organizacao_id, GROUP_CONCAT(plano ORDER BY FIELD(produto, 'ERP', 'HUB') SEPARATOR ' + ') as plano FROM (
        SELECT organizacao_id, produto, plano FROM (
          SELECT 
            o.organizacao_id,
            p.produto,
            p.plano,
            ROW_NUMBER() OVER (PARTITION BY o.organizacao_id, p.produto ORDER BY ct.data_assinatura_item DESC) as rn
          FROM organizacoes o
          JOIN contratos ct ON ct.codigo_t = o.codigo_t AND ct.status_contrato = 'ATIVO'
          JOIN planos p ON p.codigo_produto = ct.codigo_produto
          WHERE o.tenant_id IS NOT NULL AND p.plano IS NOT NULL AND p.plano != '' AND p.produto IN ('ERP', 'HUB')
        ) ranked WHERE rn = 1
      ) latest_per_product
      GROUP BY organizacao_id
    ) plano_agg ON plano_agg.organizacao_id = base.organizacao_id
    LEFT JOIN (
      SELECT tenant_id, SUM(gmv_total_rateado) as valor
      FROM vendas_diarias
      WHERE DATE_FORMAT(dia, '%Y-%m') = ${latestGmvMesAno}
      GROUP BY tenant_id
    ) gmv_agg ON gmv_agg.tenant_id = base.tenant_id
    LEFT JOIN (
      SELECT 
        o.organizacao_id,
        1 as tem_contrato
      FROM organizacoes o
      JOIN contratos ct ON ct.codigo_t = o.codigo_t AND ct.status_contrato = 'ATIVO'
      JOIN planos p ON p.codigo_produto = ct.codigo_produto
      WHERE o.tenant_id IS NOT NULL
      GROUP BY o.organizacao_id
    ) contrato_agg ON contrato_agg.organizacao_id = base.organizacao_id
    LEFT JOIN (
      SELECT 
        o.organizacao_id,
        SUM(${sql.raw(fatColOrg)}) as faturamento
      FROM organizacoes o
      JOIN totvs_faturamento tf ON tf.cliente_fatu = o.codigo_t
      JOIN planos p ON p.codigo_produto = tf.produto
      WHERE o.tenant_id IS NOT NULL
      AND (${sql.raw(competEfetivaOrg)}) = ${latestFatCompet}
      AND ${sql.raw(buildDuplicateExclusionSQL('tf'))}
      GROUP BY o.organizacao_id
    ) fat_agg ON fat_agg.organizacao_id = base.organizacao_id
    LEFT JOIN (
      SELECT o.organizacao_id, SUM(${sql.raw(fatColOrg)}) as faturamento_hub
      FROM organizacoes o
      JOIN totvs_faturamento tf ON tf.cliente_fatu = o.codigo_t
      JOIN planos p_hub_fat ON p_hub_fat.codigo_produto = tf.produto AND p_hub_fat.produto = 'HUB'
      WHERE o.tenant_id IS NOT NULL
      AND (${sql.raw(competEfetivaOrg)}) = ${latestFatCompet}
      AND ${sql.raw(buildDuplicateExclusionSQL('tf'))}
      GROUP BY o.organizacao_id
    ) fat_hub_agg ON fat_hub_agg.organizacao_id = base.organizacao_id
    LEFT JOIN (
      SELECT DISTINCT o.organizacao_id, 1 as tem_pedidos
      FROM organizacoes o
      JOIN vendas_diarias vd ON vd.tenant_id = o.tenant_id
      WHERE o.tenant_id IS NOT NULL
      AND DATE_FORMAT(vd.dia, '%Y-%m') = ${latestPedidoMesAno}
      AND vd.pedidos > 0
      GROUP BY o.organizacao_id
    ) pedidos_agg ON pedidos_agg.organizacao_id = base.organizacao_id
    LEFT JOIN (
      SELECT DISTINCT o.organizacao_id, 1 as tem_fat_qualquer
      FROM organizacoes o
      JOIN totvs_faturamento tf ON tf.cliente_fatu = o.codigo_t
      WHERE o.tenant_id IS NOT NULL
      AND CAST(tf.val_total AS DECIMAL(14,2)) > 0
    ) fat_qualquer_agg ON fat_qualquer_agg.organizacao_id = base.organizacao_id
    LEFT JOIN (
      SELECT DISTINCT o.organizacao_id, 1 as tem_fat_lexos
      FROM organizacoes o
      JOIN totvs_faturamento tf ON tf.cliente_fatu = o.codigo_t
      JOIN planos p ON p.codigo_produto = tf.produto
      WHERE o.tenant_id IS NOT NULL
      AND CAST(tf.val_total AS DECIMAL(14,2)) > 0
    ) fat_lexos_agg ON fat_lexos_agg.organizacao_id = base.organizacao_id
    LEFT JOIN (
      SELECT o.organizacao_id, 1 as tem_contrato_principal, MAX(ct.data_assinatura_item) as max_assinatura_principal
      FROM organizacoes o
      JOIN contratos ct ON ct.codigo_t = o.codigo_t AND ct.status_contrato = 'ATIVO'
      JOIN planos p ON p.codigo_produto = ct.codigo_produto AND p.contrato_pai = 1
      WHERE o.tenant_id IS NOT NULL
      GROUP BY o.organizacao_id
    ) contrato_principal_agg ON contrato_principal_agg.organizacao_id = base.organizacao_id
    LEFT JOIN (
      SELECT o.organizacao_id, 1 as tem_contrato_hub_principal
      FROM organizacoes o
      JOIN contratos ct ON ct.codigo_t = o.codigo_t AND ct.status_contrato = 'ATIVO'
      JOIN planos p_hub_contract ON p_hub_contract.codigo_produto = ct.codigo_produto
        AND p_hub_contract.contrato_pai = 1
        AND p_hub_contract.produto = 'HUB'
      WHERE o.tenant_id IS NOT NULL
      GROUP BY o.organizacao_id
    ) contrato_hub_principal_agg ON contrato_hub_principal_agg.organizacao_id = base.organizacao_id
    LEFT JOIN (
      SELECT 
        o.organizacao_id,
        SUM(CAST(tf.val_total AS DECIMAL(14,2))) as fat_principal
      FROM organizacoes o
      JOIN totvs_faturamento tf ON tf.cliente_fatu = o.codigo_t
      JOIN planos p ON p.codigo_produto = tf.produto AND p.contrato_pai = 1
      WHERE o.tenant_id IS NOT NULL
      AND (${sql.raw(competEfetivaOrg)}) = ${latestFatCompet}
      AND ${sql.raw(buildDuplicateExclusionSQL('tf'))}
      GROUP BY o.organizacao_id
    ) fat_principal_agg ON fat_principal_agg.organizacao_id = base.organizacao_id
    LEFT JOIN (
      SELECT 
        o.organizacao_id,
        COUNT(DISTINCT ci.codigo_t) as cliente_nao_localizado
      FROM organizacoes o
      JOIN client_inconsistencies ci ON ci.codigo_t = o.codigo_t
      WHERE o.tenant_id IS NOT NULL
      AND ci.type = 'client_not_found'
      AND ci.resolved_at IS NULL
      GROUP BY o.organizacao_id
    ) incon_agg ON incon_agg.organizacao_id = base.organizacao_id
    LEFT JOIN (
      SELECT DISTINCT o.organizacao_id, 1 as tem_fat_sem_contrato
      FROM organizacoes o
      JOIN totvs_faturamento tf ON tf.cliente_fatu = o.codigo_t
      JOIN planos p_fsc ON p_fsc.codigo_produto = tf.produto
      WHERE o.tenant_id IS NOT NULL
      AND (${sql.raw(competEfetivaOrg)}) = ${latestFatCompet}
      AND CAST(tf.val_total AS DECIMAL(14,2)) > 0
      AND ${sql.raw(buildDuplicateExclusionSQL('tf'))}
      AND NOT EXISTS (
        SELECT 1 FROM organizacoes o2
        JOIN contratos ct ON ct.codigo_t = o2.codigo_t
        JOIN planos p ON p.codigo_produto = ct.codigo_produto
        WHERE o2.organizacao_id = o.organizacao_id
        AND ct.status_contrato = 'ATIVO'
      )
    ) fat_sem_contrato_agg ON fat_sem_contrato_agg.organizacao_id = base.organizacao_id
    LEFT JOIN (
      SELECT 
        o.organizacao_id,
        SUM(rc.valor) as receita_contabil
      FROM organizacoes o
      JOIN receita_contabil rc ON rc.codigo_t = o.codigo_t
      WHERE o.tenant_id IS NOT NULL
      AND CONCAT(
        CASE rc.mes
          WHEN 'JAN' THEN '01' WHEN 'FEV' THEN '02' WHEN 'MAR' THEN '03'
          WHEN 'ABR' THEN '04' WHEN 'MAI' THEN '05' WHEN 'JUN' THEN '06'
          WHEN 'JUL' THEN '07' WHEN 'AGO' THEN '08' WHEN 'SET' THEN '09'
          WHEN 'OUT' THEN '10' WHEN 'NOV' THEN '11' WHEN 'DEZ' THEN '12'
          ELSE '00'
        END, '/', rc.ano
      ) = ${latestFatCompet}
      GROUP BY o.organizacao_id
    ) receita_contabil_agg ON receita_contabil_agg.organizacao_id = base.organizacao_id
    LEFT JOIN (
      SELECT o.organizacao_id, SUM(rc.valor) as receita_hub
      FROM organizacoes o
      JOIN receita_contabil rc ON rc.codigo_t = o.codigo_t
      WHERE o.tenant_id IS NOT NULL
      AND CONCAT(
        CASE rc.mes
          WHEN 'JAN' THEN '01' WHEN 'FEV' THEN '02' WHEN 'MAR' THEN '03'
          WHEN 'ABR' THEN '04' WHEN 'MAI' THEN '05' WHEN 'JUN' THEN '06'
          WHEN 'JUL' THEN '07' WHEN 'AGO' THEN '08' WHEN 'SET' THEN '09'
          WHEN 'OUT' THEN '10' WHEN 'NOV' THEN '11' WHEN 'DEZ' THEN '12'
          ELSE '00'
        END, '/', rc.ano
      ) = ${latestFatCompet}
      AND (
        EXISTS (
          SELECT 1 FROM contratos ct_hub
          JOIN planos p_hub_rc ON p_hub_rc.codigo_produto = ct_hub.codigo_produto AND p_hub_rc.produto = 'HUB'
          WHERE ct_hub.codigo_t = o.codigo_t
        )
        OR EXISTS (
          SELECT 1 FROM totvs_faturamento tf_hub
          JOIN planos p_hub_tf ON p_hub_tf.codigo_produto = tf_hub.produto AND p_hub_tf.produto = 'HUB'
          WHERE tf_hub.cliente_fatu = o.codigo_t
        )
      )
      GROUP BY o.organizacao_id
    ) receita_hub_agg ON receita_hub_agg.organizacao_id = base.organizacao_id
    LEFT JOIN (
      SELECT DISTINCT o.organizacao_id, 1 as ativo_sem_faturamento
      FROM organizacoes o
      WHERE o.tenant_id IS NOT NULL
      AND (
        EXISTS (
          SELECT 1 FROM tenant_usage_history tuh
          WHERE tuh.tenant_id = o.tenant_id
          AND tuh.ultima_atividade >= ${latestFatCompet ? `${latestFatCompet.split('/')[1]}-${latestFatCompet.split('/')[0]}-01` : '2000-01-01'}
        )
        OR EXISTS (
          SELECT 1 FROM organizacoes o2
          JOIN contratos ct ON ct.codigo_t = o2.codigo_t AND ct.status_contrato = 'ATIVO'
          JOIN planos p ON p.codigo_produto = ct.codigo_produto
          WHERE o2.organizacao_id = o.organizacao_id
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM organizacoes o3
        JOIN totvs_faturamento tf ON tf.cliente_fatu = o3.codigo_t
        JOIN planos p ON p.codigo_produto = tf.produto
        WHERE o3.organizacao_id = o.organizacao_id
        AND (${sql.raw(competEfetivaOrg)}) = ${latestFatCompet}
        AND CAST(tf.val_total AS DECIMAL(14,2)) > 0
      )
      AND NOT (
        NOT EXISTS (
          SELECT 1 FROM organizacoes o4
          JOIN contratos ct2 ON ct2.codigo_t = o4.codigo_t
          JOIN planos p2 ON p2.codigo_produto = ct2.codigo_produto
          WHERE o4.organizacao_id = o.organizacao_id
          AND ct2.status_contrato = 'ATIVO'
          AND DATE_FORMAT(ct2.data_assinatura_item, '%m/%Y') != ${latestFatCompet}
        )
        AND EXISTS (
          SELECT 1 FROM organizacoes o5
          JOIN contratos ct3 ON ct3.codigo_t = o5.codigo_t
          JOIN planos p3 ON p3.codigo_produto = ct3.codigo_produto
          WHERE o5.organizacao_id = o.organizacao_id
          AND ct3.status_contrato = 'ATIVO'
          AND DATE_FORMAT(ct3.data_assinatura_item, '%m/%Y') = ${latestFatCompet}
        )
      )
    ) ativo_sem_fat_agg ON ativo_sem_fat_agg.organizacao_id = base.organizacao_id
    LEFT JOIN (
      SELECT o.organizacao_id, MAX(tuh.ultima_atividade) as ultima_atividade
      FROM organizacoes o
      JOIN tenant_usage_history tuh ON tuh.tenant_id = o.tenant_id
      WHERE o.tenant_id IS NOT NULL
      ${releasedUsageCondition}
      GROUP BY o.organizacao_id
    ) usage_agg ON usage_agg.organizacao_id = base.organizacao_id
    LEFT JOIN (
      SELECT tenant_id, categoria_raiz
      FROM (
        SELECT tenant_id, categoria_raiz, SUM(gmv_total_rateado) as total_gmv,
          ROW_NUMBER() OVER (PARTITION BY tenant_id ORDER BY SUM(gmv_total_rateado) DESC) as rn
        FROM vendas_diarias vendas_cat
        WHERE categoria_raiz IS NOT NULL AND categoria_raiz != '' AND categoria_raiz != 'NULL' AND categoria_raiz != 'Sem categoria'
        ${releasedCategoryCondition}
        GROUP BY tenant_id, categoria_raiz
      ) ranked
      WHERE rn = 1
    ) cat_agg ON cat_agg.tenant_id = base.tenant_id
    ORDER BY gmv_agg.valor DESC, mrr_agg.mrr DESC
  `);

  const rows = (result as any)[0] || [];
  return {
    rows,
    latestGmvMes,
    latestGmvAno,
    latestFatCompet,
    availableFatMonths,
  };
}

/**
 * Get detail for an organization (expanded row):
 * - Linked clients (codigo_t, nome)
 * - Pedidos and GMV by month
 * - Faturamento by month (from totvs_faturamento, only products with tipo_contrato registered)
 */
export async function getOrganizacaoHubDetail(organizacaoId: string, tipoFaturamento: 'liquido' | 'bruto' = 'bruto') {
  const db = await getDb();
  if (!db) return null;
  const releasedKeys = await getReleasedCompetenceKeys();
  const releasedKeyList = Array.from(releasedKeys);
  const releasedDates = releasedKeyList.length > 0
    ? sql`AND DATE_FORMAT(dia, '%Y-%m') IN (${sql.join(releasedKeyList.map((key) => sql`${key}`), sql`, `)})`
    : sql`AND 1 = 0`;
  const releasedUsage = releasedKeyList.length > 0
    ? sql`AND CONCAT(ano, '-', LPAD(mes, 2, '0')) IN (${sql.join(releasedKeyList.map((key) => sql`${key}`), sql`, `)})`
    : sql`AND 1 = 0`;
  const fatorLiqOrgDetail = await getFatorLiquido();
  const excecoesSetOrgDetail = await getExcecoesCompetenciaSet();
  const competEfetivaOrgDetail = buildCompetenciaEfetivaSQL(excecoesSetOrgDetail);
  const fatColOrgDetail = tipoFaturamento === 'liquido' ? `(CAST(tf.val_total AS DECIMAL(14,2)) * ${fatorLiqOrgDetail})` : 'CAST(tf.val_total AS DECIMAL(14,2))';

  // Get the org info including tenant_id
  const orgResult = await db.execute(sql`
    SELECT organizacao_id, organizacao, tenant_id
    FROM organizacoes
    WHERE organizacao_id = ${organizacaoId} AND tenant_id IS NOT NULL
    LIMIT 1
  `);
  const org = (orgResult as any)[0]?.[0];
  if (!org) return null;

  // Get linked clients (with inconsistency flags)
  const clientsResult = await db.execute(sql`
    SELECT o.codigo_t, c.nome, c.nome_fantasia,
      ci.type as inconsistency_type,
      ci.message as inconsistency_message,
      ci.detected_at as inconsistency_detected_at
    FROM organizacoes o
    LEFT JOIN clientes c ON c.codigo_t = o.codigo_t
    LEFT JOIN client_inconsistencies ci ON ci.codigo_t = o.codigo_t AND ci.resolved_at IS NULL
    WHERE o.organizacao_id = ${organizacaoId}
    AND o.codigo_t IS NOT NULL
    ORDER BY c.nome ASC
  `);
  const clientes = (clientsResult as any)[0] || [];

  // Get latest contract state for each logical item. Replaced items (TROCADO) stay hidden.
  const contratosResult = await db.execute(sql`
    SELECT 
      ct.id,
      ct.codigo_t as codigoT,
      ct.numero_contrato as numeroContrato,
      p.produto as produto,
      p.contrato_pai as contratoPai,
      p.agrupador as agrupador,
      ct.codigo_produto as codigoProduto,
      ct.descricao_produto as descricaoProduto,
      ct.valor_total_contrato as valorTotalContrato,
      ct.status_contrato as statusContrato,
      ct.status_cancelamento as statusCancelamento,
      ct.data_assinatura_item as dataAssinaturaItem,
      ct.data_situacao as dataSituacao,
      CASE
        WHEN UPPER(COALESCE(ct.status_contrato, '')) = 'CANCELADO'
          THEN COALESCE(ct.data_cancelamento, ct.data_situacao)
        ELSE ct.data_cancelamento
      END as dataCancelamento,
      CASE
        WHEN UPPER(COALESCE(ct.status_contrato, '')) = 'CANCELADO'
          AND ct.data_cancelamento IS NULL
          AND ct.data_situacao IS NOT NULL
        THEN 1 ELSE 0
      END as dataCancelamentoInferida,
      ct.periodo_aviso_previo as periodoAvisoPrevio,
      ct.inicio_aviso_previo as inicioAvisoPrevio,
      ct.fim_aviso_previo as fimAvisoPrevio,
      ct.tipo_bonificacao as tipoBonificacao,
      ct.inicio_bonificacao as inicioBonificacao,
      ct.fim_bonificacao as fimBonificacao,
      ct.valor_bonificacao as valorBonificacao,
      ct.item,
      p.tipo_contrato as tipoContrato
    FROM organizacoes o_ct
    JOIN contratos ct ON ct.codigo_t = o_ct.codigo_t
    INNER JOIN planos p ON p.codigo_produto = ct.codigo_produto
    WHERE o_ct.organizacao_id = ${organizacaoId}
    AND UPPER(COALESCE(ct.status_contrato, '')) <> 'TROCADO'
    ORDER BY
      CASE UPPER(COALESCE(ct.status_contrato, ''))
        WHEN 'ATIVO' THEN 1
        WHEN 'GRATUITO' THEN 2
        WHEN 'SUSPENSO' THEN 3
        WHEN 'CANCELADO' THEN 4
        ELSE 5
      END,
      COALESCE(ct.data_cancelamento, ct.data_situacao) DESC,
      p.agrupador,
      ct.descricao_produto
  `);
  const contratosRaw = (contratosResult as any)[0] || [];
  const contratos = annotateContractContinuity(contratosRaw.map((contract: any) => ({
    original: contract,
    code: String(contract.codigoT || ''),
    contractNumber: contract.numeroContrato,
    segment: contract.produto,
    isParent: Number(contract.contratoPai) === 1,
    status: contract.statusContrato,
    signedAt: contract.dataAssinaturaItem,
    cancelledAt: contract.dataCancelamento,
    situationAt: contract.dataSituacao,
    noticeEnd: contract.fimAvisoPrevio,
  })))
    .filter(({ replacementStart }) => replacementStart === null)
    .map(({ record }) => (record as any).original);
  const contratosAtivos = contratos.filter((c: any) => String(c.statusContrato || '').toUpperCase() === 'ATIVO');
  const contratosCancelados = contratos.filter((c: any) => String(c.statusContrato || '').toUpperCase() === 'CANCELADO');

  // Compute agrupador totals (excluding Pedido Full and Pedido Coleta)
  const agrupadorMap: Record<string, number> = {};
  let pedidoFull = 0;
  let pedidoColeta = 0;
  contratosAtivos.forEach((c: any) => {
    const agr = c.agrupador || 'Sem agrupador';
    const val = parseFloat(c.valorTotalContrato || '0');
    if (agr === 'Pedido Full') {
      pedidoFull += val;
    } else if (agr === 'Pedido Coleta') {
      pedidoColeta += val;
    } else {
      agrupadorMap[agr] = (agrupadorMap[agr] || 0) + val;
    }
  });
  const agrupadorTotals = Object.entries(agrupadorMap)
    .map(([agrupador, total]) => ({ agrupador, total }))
    .sort((a, b) => b.total - a.total);

  // Get pedidos (aggregated across platforms) from vendas_diarias
  const pedidosResult = await db.execute(sql`
    SELECT DATE_FORMAT(dia, '%Y-%m') as mes_ano, SUM(pedidos) as quantidade
    FROM vendas_diarias
    WHERE tenant_id = ${org.tenant_id}
    GROUP BY DATE_FORMAT(dia, '%Y-%m')
    ORDER BY mes_ano ASC
  `);
  const mesNames = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  const pedidos = ((pedidosResult as any)[0] || []).filter((r: any) => releasedKeys.has(String(r.mes_ano || ""))).map((r: any) => {
    const [y, m] = (r.mes_ano || '').split('-');
    return { mes: mesNames[parseInt(m) - 1] || m, ano: parseInt(y) || 0, quantidade: Number(r.quantidade || 0) };
  });

  // Get GMV (aggregated across platforms) from vendas_diarias
  const gmvResult = await db.execute(sql`
    SELECT DATE_FORMAT(dia, '%Y-%m') as mes_ano, SUM(gmv_total_rateado) as valor
    FROM vendas_diarias
    WHERE tenant_id = ${org.tenant_id}
    GROUP BY DATE_FORMAT(dia, '%Y-%m')
    ORDER BY mes_ano ASC
  `);
  const gmv = ((gmvResult as any)[0] || []).filter((r: any) => releasedKeys.has(String(r.mes_ano || ""))).map((r: any) => {
    const [y, m] = (r.mes_ano || '').split('-');
    return { mes: mesNames[parseInt(m) - 1] || m, ano: parseInt(y) || 0, valor: Number(r.valor || 0) };
  });

  // Get faturamento from totvs_faturamento
  // Join with planos to only include products with tipo_contrato registered
  // Group by competencia month and also by agrupador for tooltip breakdown
  const clientCodes = clientes.map((c: any) => c.codigo_t).filter(Boolean);
  let faturamento: any[] = [];
  let faturamentoByAgrupador: any[] = [];

  if (clientCodes.length > 0) {
    // Build IN clause for client codes
    const placeholders = clientCodes.map((c: string) => sql`${c}`);
    
    // Total faturamento by month (using competência efetiva)
    const clientCodesStr = clientCodes.map((c: string) => `'${c}'`).join(',');
    const fatResult = await db.execute(sql.raw(`
      SELECT 
        (${competEfetivaOrgDetail}) as compet_efetiva,
        SUM(${fatColOrgDetail}) as total
      FROM totvs_faturamento tf
      JOIN planos p ON p.codigo_produto = tf.produto
      WHERE tf.cliente_fatu IN (${clientCodesStr})
      AND (${competEfetivaOrgDetail}) IS NOT NULL AND (${competEfetivaOrgDetail}) != ''
      AND ${buildDuplicateExclusionSQL('tf')}
      GROUP BY compet_efetiva
      ORDER BY SUBSTRING(compet_efetiva, 4, 4) ASC, SUBSTRING(compet_efetiva, 1, 2) ASC
    `));
    faturamento = ((fatResult as any)[0] || [])
      .filter((r: any) => releasedKeys.has(competenciaBrToKey(r.compet_efetiva) || ""))
      .map((r: any) => ({
      compet: r.compet_efetiva,
      total: Number(r.total || 0),
    }));

    // Faturamento breakdown by agrupador per month (for tooltip)
    const fatAgrupResult = await db.execute(sql.raw(`
      SELECT 
        (${competEfetivaOrgDetail}) as compet_efetiva,
        COALESCE(p.agrupador, 'Outros') as agrupador,
        SUM(${fatColOrgDetail}) as total
      FROM totvs_faturamento tf
      JOIN planos p ON p.codigo_produto = tf.produto
      WHERE tf.cliente_fatu IN (${clientCodesStr})
      AND (${competEfetivaOrgDetail}) IS NOT NULL AND (${competEfetivaOrgDetail}) != ''
      AND ${buildDuplicateExclusionSQL('tf')}
      GROUP BY compet_efetiva, p.agrupador
      ORDER BY SUBSTRING(compet_efetiva, 4, 4) ASC, SUBSTRING(compet_efetiva, 1, 2) ASC
    `));
    faturamentoByAgrupador = ((fatAgrupResult as any)[0] || [])
      .filter((r: any) => releasedKeys.has(competenciaBrToKey(r.compet_efetiva) || ""))
      .map((r: any) => ({
      compet: r.compet_efetiva,
      agrupador: r.agrupador,
      total: Number(r.total || 0),
    }));
  }

  // Get categoria principal (maior GMV) from vendas_diarias
  let categoriaPrincipal: string | null = null;
  if (org.tenant_id) {
    const catResult = await db.execute(sql`
      SELECT categoria_raiz
      FROM (
        SELECT categoria_raiz, SUM(gmv_total_rateado) as total_gmv,
          ROW_NUMBER() OVER (ORDER BY SUM(gmv_total_rateado) DESC) as rn
        FROM vendas_diarias
        WHERE tenant_id = ${org.tenant_id}
        ${releasedDates}
        AND categoria_raiz IS NOT NULL AND categoria_raiz != '' AND categoria_raiz != 'NULL' AND categoria_raiz != 'Sem categoria'
        GROUP BY categoria_raiz
      ) ranked
      WHERE rn = 1
    `);
    const catRow = (catResult as any)[0]?.[0];
    if (catRow) {
      categoriaPrincipal = catRow.categoria_raiz;
    }
  }

  // Get latest tenant usage data (anúncios, produtos, última atividade)
  let usageData: { anuncios: number; produtos: number; ultimaAtividade: string | null } | null = null;
  if (org.tenant_id) {
    const usageResult = await db.execute(sql`
      SELECT anuncios, produtos, ultima_atividade
      FROM tenant_usage_history
      WHERE tenant_id = ${org.tenant_id}
      ${releasedUsage}
      ORDER BY ano DESC, mes DESC
      LIMIT 1
    `);
    const usageRow = (usageResult as any)[0]?.[0];
    if (usageRow) {
      usageData = {
        anuncios: Number(usageRow.anuncios || 0),
        produtos: Number(usageRow.produtos || 0),
        ultimaAtividade: usageRow.ultima_atividade ? new Date(usageRow.ultima_atividade).toISOString() : null,
      };
    }
  }

  return {
    organizacaoId: org.organizacao_id,
    nome: org.organizacao,
    tenantId: org.tenant_id,
    categoriaPrincipal,
    clientes,
    contratos,
    contratosAtivosCount: contratosAtivos.length,
    contratosCanceladosCount: contratosCancelados.length,
    agrupadorTotals,
    pedidoFull,
    pedidoColeta,
    pedidos,
    gmv,
    faturamento,
    faturamentoByAgrupador,
    usageData,
  };
}


// ========== GMV DISTRIBUTION BY RANGE ==========
export interface GmvRangeItem {
  faixa: string;
  min: number;
  max: number;
  quantidade: number;
  gmvTotal: number;
  faturamento: number;
}

export async function getGmvDistribution(erpFilter?: string[]): Promise<{ ranges: GmvRangeItem[]; meReferencia: string | null }> {
  const db = await getDb();
  if (!db) return { ranges: [], meReferencia: null };
  const latestReleased = await getLatestReleasedCompetence();
  if (!latestReleased) return { ranges: [], meReferencia: null };
  const mesAno = latestReleased.key;
  const mesNamesGmv = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  const [yStr, mStr] = mesAno.split('-');
  const meReferencia = `${mesNamesGmv[parseInt(mStr) - 1]}/${yStr}`;
  // Get all GMV values for the latest month, optionally filtered by ERP
  let gmvResult;
  if (erpFilter && erpFilter.length > 0) {
    gmvResult = await db.execute(sql`
      SELECT vd.tenant_id, SUM(vd.gmv_total_rateado) as valor
      FROM vendas_diarias vd
      INNER JOIN organizacoes o ON o.tenant_id = vd.tenant_id
      INNER JOIN erp_integracoes e ON e.tenant_id = vd.tenant_id
      WHERE DATE_FORMAT(vd.dia, '%Y-%m') = ${mesAno} AND vd.gmv_total_rateado > 0
        AND e.nome IN (${sql.join(erpFilter.map((e: string) => sql`${e}`), sql`, `)})
      GROUP BY vd.tenant_id
    `);
  } else {
    gmvResult = await db.execute(sql`
      SELECT vd.tenant_id, SUM(vd.gmv_total_rateado) as valor
      FROM vendas_diarias vd
      INNER JOIN organizacoes o ON o.tenant_id = vd.tenant_id
      WHERE DATE_FORMAT(vd.dia, '%Y-%m') = ${mesAno} AND vd.gmv_total_rateado > 0
      GROUP BY vd.tenant_id
    `);
  }
  const rows = (gmvResult as any)[0] || [];

  // Define ranges (in R$ thousands)
  const rangesDef = [
    { faixa: "1K - 100K", min: 1000, max: 100000 },
    { faixa: "100K - 200K", min: 100000, max: 200000 },
    { faixa: "200K - 300K", min: 200000, max: 300000 },
    { faixa: "300K - 500K", min: 300000, max: 500000 },
    { faixa: "500K - 700K", min: 500000, max: 700000 },
    { faixa: "700K - 1M", min: 700000, max: 1000000 },
    { faixa: "1M - 3M", min: 1000000, max: 3000000 },
    { faixa: "3M - 5M", min: 3000000, max: 5000000 },
    { faixa: "5M - 10M", min: 5000000, max: 10000000 },
    { faixa: "10M+", min: 10000000, max: Infinity },
  ];

  const ranges: GmvRangeItem[] = rangesDef.map(r => ({
    ...r,
    quantidade: 0,
    gmvTotal: 0,
    faturamento: 0,
  }));

  // Build a map of tenant_id -> gmv value for range assignment
  const tenantGmvMap = new Map<number, number>();
  for (const row of rows) {
    const valor = Number(row.valor || 0);
    if (valor < 1000) continue;
    tenantGmvMap.set(Number(row.tenant_id), valor);
    for (const range of ranges) {
      if (valor >= range.min && valor < range.max) {
        range.quantidade++;
        range.gmvTotal += valor;
        break;
      }
    }
  }

  // Get faturamento (líquido) for each tenant_id in the latest competencia
  if (tenantGmvMap.size > 0) {
    const fatorLiqGmv = await getFatorLiquido();
    const excecoesSetGmv = await getExcecoesCompetenciaSet();
    const competEfetivaGmv = buildCompetenciaEfetivaSQL(excecoesSetGmv);
    const latestCompet = latestReleased.compet;
    if (latestCompet) {
      // Get faturamento by tenant via organizacoes -> clientes -> totvs_faturamento
      const fatByTenantResult = await db.execute(sql.raw(`
        SELECT o.tenant_id, COALESCE(SUM(CAST(tf.val_total AS DECIMAL(14,2)) * ${fatorLiqGmv}), 0) as total_fat
        FROM totvs_faturamento tf
        JOIN planos p ON p.codigo_produto = tf.produto
        JOIN clientes c ON c.codigo_t = tf.cliente_fatu
        JOIN organizacoes o ON o.codigo_t = c.codigo_t
        WHERE (${competEfetivaGmv}) = '${latestCompet}' AND o.tenant_id IS NOT NULL
        AND ${buildDuplicateExclusionSQL('tf')}
        GROUP BY o.tenant_id
      `));
      const fatRows2 = (fatByTenantResult as any)[0] || [];
      for (const fr of fatRows2) {
        const tenantId = Number(fr.tenant_id);
        const fatVal = Number(fr.total_fat) || 0;
        const gmvVal = tenantGmvMap.get(tenantId);
        if (gmvVal && gmvVal >= 1000) {
          for (const range of ranges) {
            if (gmvVal >= range.min && gmvVal < range.max) {
              range.faturamento += fatVal;
              break;
            }
          }
        }
      }
    }
  }

  return { ranges, meReferencia };
}

// ========== ERP INTEGRACOES HELPERS ==========
export async function upsertErpIntegracoes(data: { tenantId: number; nome: string }[]): Promise<{ inserted: number; updated: number; skipped: number }> {
  const db = await getDb();
  if (!db || data.length === 0) return { inserted: 0, updated: 0, skipped: 0 };

  let inserted = 0;
  let updated = 0;
  let skipped = 0;

  // Process in batches of 100
  const batchSize = 100;
  for (let i = 0; i < data.length; i += batchSize) {
    const batch = data.slice(i, i + batchSize);
    const valuesSql = batch.map(
      (row) => sql`(${row.tenantId}, ${row.nome})`
    );
    const result = await db.execute(sql`
      INSERT INTO erp_integracoes (tenant_id, nome)
      VALUES ${sql.join(valuesSql, sql`, `)}
      ON DUPLICATE KEY UPDATE updated_at = NOW()
    `);
    const affectedRows = (result as any)[0]?.affectedRows || 0;
    // In MySQL, ON DUPLICATE KEY UPDATE: 1 = inserted, 2 = updated, 0 = unchanged
    inserted += affectedRows;
  }

  return { inserted, updated, skipped };
}

// ERPs por Tenant ID para o Copiar tudo de Organizações Hub.
export async function getErpsByTenantMap(): Promise<Record<string, string[]>> {
  const db = await getDb();
  if (!db) return {};
  const result = await db.execute(sql`
    SELECT tenant_id, nome FROM erp_integracoes
  `);
  return buildErpsByTenantMap((result as any)[0] || []);
}

export async function getDistinctErps(): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];

  const result = await db.execute(sql`
    SELECT DISTINCT nome FROM erp_integracoes ORDER BY nome ASC
  `);
  return ((result as any)[0] || []).map((r: any) => r.nome);
}


/**
 * Get inconsistency counts for Organizações Hub:
 * 1. semPlanoPrincipal: Orgs Hub where none of the linked clients have a main plan (Lexos RP / Lexos HUB Principal / Lexos ERP)
 * 2. pedidosSemFaturamento: Orgs Hub with pedidos in the latest available month but no faturamento in the corresponding competencia
 */
export async function getOrganizacoesHubInconsistencies() {
  const db = await getDb();
  if (!db) return { semPlanoPrincipal: 0, pedidosSemFaturamento: 0, semPlanoPrincipalIds: [], pedidosSemFaturamentoIds: [] };

  // 1. Sem Plano Principal: orgs Hub where no linked client has a main plan active
  const semPlanoPrincipalResult = await db.execute(sql`
    SELECT o.organizacao_id
    FROM organizacoes o
    WHERE o.tenant_id IS NOT NULL
    AND o.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
    AND NOT EXISTS (
      SELECT 1 FROM organizacoes o2
      JOIN contratos ct ON ct.codigo_t = o2.codigo_t AND ct.status_contrato = 'ATIVO'
      JOIN planos p ON p.codigo_produto = ct.codigo_produto
      WHERE o2.organizacao_id = o.organizacao_id
      AND (
        p.tipo_contrato LIKE '%Lexos RP%' 
        OR p.tipo_contrato LIKE '%Lexos HUB Principal%' 
        OR p.tipo_contrato = 'Lexos ERP'
        OR p.tipo_contrato LIKE '%Lexus RP%' 
        OR p.tipo_contrato LIKE '%Lexus HUB Principal%'
        OR p.tipo_contrato LIKE '%Lexus Hub Principal%'
      )
    )
    GROUP BY o.organizacao_id
  `);
  const semPlanoPrincipalIds = ((semPlanoPrincipalResult as any)[0] || []).map((r: any) => r.organizacao_id);
  // 2. Pedidos sem Faturamento: find the latest month in vendas_diarias globally, then find orgs with pedidos but no faturamento
  const latestPedidoResult = await db.execute(sql`
    SELECT DATE_FORMAT(dia, '%Y-%m') as mes_ano FROM vendas_diarias
    WHERE pedidos > 0
    ORDER BY dia DESC LIMIT 1
  `);
  const latestPedido = (latestPedidoResult as any)[0]?.[0];
  let pedidosSemFaturamentoIds: string[] = [];
  let latestPedidoMes = '';
  let latestPedidoAno = 0;
  if (latestPedido) {
    const [yP, mP] = latestPedido.mes_ano.split('-');
    const mesNamesIncon = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
    latestPedidoMes = mesNamesIncon[parseInt(mP) - 1] || 'Jan';
    latestPedidoAno = parseInt(yP) || 0;
    const competStr = `${mP}/${yP}`;
    const excecoesSetIncon = await getExcecoesCompetenciaSet();
    const competEfetivaIncon = buildCompetenciaEfetivaSQL(excecoesSetIncon);
    const pedidosSemFatResult = await db.execute(sql.raw(`
      SELECT DISTINCT o.organizacao_id
      FROM organizacoes o
      JOIN (
        SELECT tenant_id, SUM(pedidos) as total_pedidos
        FROM vendas_diarias
        WHERE DATE_FORMAT(dia, '%Y-%m') = '${latestPedido.mes_ano}'
        GROUP BY tenant_id
        HAVING total_pedidos > 0
      ) vd ON vd.tenant_id = o.tenant_id
      WHERE o.tenant_id IS NOT NULL
      AND o.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
      AND NOT EXISTS (
        SELECT 1 FROM organizacoes o2
        JOIN totvs_faturamento tf ON tf.cliente_fatu = o2.codigo_t
        JOIN planos p ON p.codigo_produto = tf.produto
        WHERE o2.organizacao_id = o.organizacao_id
        AND (${competEfetivaIncon}) = '${competStr}'
        AND CAST(tf.val_total AS DECIMAL(14,2)) > 0
      )
    `));
    pedidosSemFaturamentoIds = ((pedidosSemFatResult as any)[0] || []).map((r: any) => r.organizacao_id);
  }

  // 3. Cliente não localizado no TOTVS: orgs where at least one linked client has an active (unresolved) client_not_found inconsistency
  const clienteNaoLocalizadoResult = await db.execute(sql`
    SELECT DISTINCT o.organizacao_id
    FROM organizacoes o
    JOIN client_inconsistencies ci ON ci.codigo_t = o.codigo_t
    WHERE o.tenant_id IS NOT NULL
    AND o.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
    AND ci.type = 'client_not_found'
    AND ci.resolved_at IS NULL
  `);
  const clienteNaoLocalizadoIds = ((clienteNaoLocalizadoResult as any)[0] || []).map((r: any) => r.organizacao_id);

  // 4. Ativo sem faturamento: orgs where tenant has recent activity (ultima_atividade >= início do último mês de faturamento)
  //    OR has an active contract, but has no faturamento in the latest faturamento month.
  //    Exclude orgs where the oldest contract linked to planos started in the same month as the latest faturamento (just contracted).
  let ativoSemFaturamentoIds: string[] = [];
  
  if (latestPedido) {
    // Use the latest faturamento month already computed (competStr = "MM/YYYY")
    const mesMap2: Record<string, string> = {
      'Jan': '01', 'Fev': '02', 'Mar': '03', 'Abr': '04', 'Mai': '05', 'Jun': '06',
      'Jul': '07', 'Ago': '08', 'Set': '09', 'Out': '10', 'Nov': '11', 'Dez': '12'
    };
    // Get the latest faturamento compet from the available months
    const excecoesSetAtivo = await getExcecoesCompetenciaSet();
    const competEfetivaAtivo = buildCompetenciaEfetivaSQL(excecoesSetAtivo);
    const latestFatResult = await db.execute(sql.raw(`
      SELECT DISTINCT (${competEfetivaAtivo}) as compet_efetiva FROM totvs_faturamento tf
      JOIN planos p ON p.codigo_produto = tf.produto
      WHERE (${competEfetivaAtivo}) IS NOT NULL AND (${competEfetivaAtivo}) != ''
      ORDER BY SUBSTRING(compet_efetiva, 4, 4) DESC, SUBSTRING(compet_efetiva, 1, 2) DESC
      LIMIT 1
    `));
    const latestFatCompetAtivo = ((latestFatResult as any)[0] || [])[0]?.compet_efetiva;
    
    if (latestFatCompetAtivo) {
      // Parse the latest fat month to get the start date (first day of that month)
      const [fatMM, fatYYYY] = latestFatCompetAtivo.split('/');
      const fatStartDate = `${fatYYYY}-${fatMM}-01`;
      
      const ativoSemFatResult = await db.execute(sql.raw(`
        SELECT DISTINCT o.organizacao_id
        FROM organizacoes o
        WHERE o.tenant_id IS NOT NULL
        AND o.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
        AND (
          -- Condition 1: tenant has recent activity (ultima_atividade >= start of latest fat month)
          EXISTS (
            SELECT 1 FROM tenant_usage_history tuh
            WHERE tuh.tenant_id = o.tenant_id
            AND tuh.ultima_atividade >= '${fatStartDate}'
          )
          OR
          -- Condition 2: has an active contract
          EXISTS (
            SELECT 1 FROM organizacoes o2
            JOIN contratos ct ON ct.codigo_t = o2.codigo_t AND ct.status_contrato = 'ATIVO'
            JOIN planos p ON p.codigo_produto = ct.codigo_produto
            WHERE o2.organizacao_id = o.organizacao_id
          )
        )
        -- Must NOT have faturamento in the latest month
        AND NOT EXISTS (
          SELECT 1 FROM organizacoes o3
          JOIN totvs_faturamento tf ON tf.cliente_fatu = o3.codigo_t
          JOIN planos p ON p.codigo_produto = tf.produto
          WHERE o3.organizacao_id = o.organizacao_id
          AND (${competEfetivaAtivo}) = '${latestFatCompetAtivo}'
          AND CAST(tf.val_total AS DECIMAL(14,2)) > 0
        )
        -- Exclude orgs where the oldest contract (linked to planos) started in the same month as latest fat
        -- (just contracted, hasn't billed yet)
        AND NOT (
          NOT EXISTS (
            SELECT 1 FROM organizacoes o4
            JOIN contratos ct2 ON ct2.codigo_t = o4.codigo_t
            JOIN planos p2 ON p2.codigo_produto = ct2.codigo_produto
            WHERE o4.organizacao_id = o.organizacao_id
            AND ct2.status_contrato = 'ATIVO'
            AND DATE_FORMAT(ct2.data_assinatura_item, '%m/%Y') != '${latestFatCompetAtivo}'
          )
          AND EXISTS (
            SELECT 1 FROM organizacoes o5
            JOIN contratos ct3 ON ct3.codigo_t = o5.codigo_t
            JOIN planos p3 ON p3.codigo_produto = ct3.codigo_produto
            WHERE o5.organizacao_id = o.organizacao_id
            AND ct3.status_contrato = 'ATIVO'
            AND DATE_FORMAT(ct3.data_assinatura_item, '%m/%Y') = '${latestFatCompetAtivo}'
          )
        )
        GROUP BY o.organizacao_id
      `));
      ativoSemFaturamentoIds = ((ativoSemFatResult as any)[0] || []).map((r: any) => r.organizacao_id);
    }
  }

  return {
    semPlanoPrincipal: semPlanoPrincipalIds.length,
    pedidosSemFaturamento: pedidosSemFaturamentoIds.length,
    clienteNaoLocalizado: clienteNaoLocalizadoIds.length,
    ativoSemFaturamento: ativoSemFaturamentoIds.length,
    semPlanoPrincipalIds,
    pedidosSemFaturamentoIds,
    clienteNaoLocalizadoIds,
    ativoSemFaturamentoIds,
    latestPedidoMes,
    latestPedidoAno,
  };
}


// ========== MRR WATERFALL DECOMPOSITION ==========

/**
 * Retorna os meses distintos de faturamento disponíveis no banco (formato "MM/YYYY" -> "YYYY-MM").
 * Usado para popular os seletores de mês no frontend.
 */
export async function getDistinctFatMonths(): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  const releasedKeys = await getReleasedCompetenceKeys();
  const excecoesSet = await getExcecoesCompetenciaSet();
  const competEfetiva = buildCompetenciaEfetivaSQL(excecoesSet);

  const result = await db.execute(sql.raw(`
    SELECT DISTINCT (${competEfetiva}) as compet_efetiva
    FROM totvs_faturamento tf
    JOIN planos p ON p.codigo_produto = tf.produto
    WHERE (${competEfetiva}) IS NOT NULL AND (${competEfetiva}) != ''
    ORDER BY SUBSTRING(compet_efetiva, 4, 4) DESC, SUBSTRING(compet_efetiva, 1, 2) DESC
  `));

  return ((result as any)[0] || []).map((r: any) => {
    const parts = (r.compet_efetiva || '').split('/');
    const mm = parts[0]?.padStart(2, '0');
    const yyyy = parts[1];
    return `${yyyy}-${mm}`;
  }).filter((v: string) => v.length === 7 && releasedKeys.has(v));
}

/**
 * Converte "YYYY-MM" para "MM/YYYY" (formato armazenado em compet).
 */
function toCompetFormat(yearMonth: string): string {
  const [y, m] = yearMonth.split('-');
  return `${m}/${y}`;
}

export interface WaterfallTipoBreakdown {
  tipoContrato: string;
  valor: number;
}

export interface WaterfallComponent {
  name: string;
  value: number;
  clientCount: number;
  breakdown: WaterfallTipoBreakdown[];
}

export interface WaterfallResult {
  components: WaterfallComponent[];
  mesInicial: string;
  mesFinal: string;
}

/**
 * Calcula a decomposição waterfall do MRR (baseado em faturamento) entre dois meses.
 * 
 * Lógica por ORGANIZAÇÃO:
 * - MRR inicial: soma do faturamento líquido de todos os clientes no mês inicial
 * - Churn: organização inteira parou de faturar (nenhum cliente vinculado tem faturamento no mês final).
 *   Clientes sem organização são tratados individualmente.
 * - Novas vendas: organização inteira começou a faturar (nenhum cliente vinculado tinha faturamento no mês inicial).
 *   Clientes sem organização são tratados individualmente.
 * - Retração: cliente parou de faturar em organização que continua faturando, ou redução de valor.
 *   Inclui clientes que saíram de uma org que continua ativa.
 * - Expansão: novo cliente começou a faturar em organização que já tinha faturamento, ou aumento de valor.
 *   Inclui novos clientes em orgs que já existiam.
 * - MRR final: soma do faturamento líquido de todos os clientes no mês final
 * 
 * Para cada componente, retorna a quebra por tipo de contrato (via tabela planos).
 */
export async function getMrrWaterfallData(mesInicial: string, mesFinal: string, tipoFaturamento: 'liquido' | 'bruto' = 'liquido'): Promise<WaterfallResult> {
  const db = await getDb();
  if (!db) return { components: [], mesInicial, mesFinal };

  const competInicial = toCompetFormat(mesInicial);
  const competFinal = toCompetFormat(mesFinal);
  const fatorWf = tipoFaturamento === 'liquido' ? await getFatorLiquido() : 1;
  const excecoesSet = await getExcecoesCompetenciaSet();
  const competEfetiva = buildCompetenciaEfetivaSQL(excecoesSet);

  // 1. Faturamento por cliente no mês inicial (com tipo contrato)
  const fatInicialResult = await db.execute(sql.raw(`
    SELECT 
      tf.cliente_fatu,
      COALESCE(p.tipo_contrato, 'Não identificado') as tipo_contrato,
      COALESCE(SUM(CAST(tf.val_total AS DECIMAL(14,2)) * ${fatorWf}), 0) as valor
    FROM totvs_faturamento tf
    JOIN planos p ON p.codigo_produto = tf.produto
    WHERE (${competEfetiva}) = '${competInicial}'
    AND ${buildDuplicateExclusionSQL('tf')}
    GROUP BY tf.cliente_fatu, COALESCE(p.tipo_contrato, 'Não identificado')
  `));

  // 2. Faturamento por cliente no mês final (com tipo contrato)
  const fatFinalResult = await db.execute(sql.raw(`
    SELECT 
      tf.cliente_fatu,
      COALESCE(p.tipo_contrato, 'Não identificado') as tipo_contrato,
      COALESCE(SUM(CAST(tf.val_total AS DECIMAL(14,2)) * ${fatorWf}), 0) as valor
    FROM totvs_faturamento tf
    JOIN planos p ON p.codigo_produto = tf.produto
    WHERE (${competEfetiva}) = '${competFinal}'
    AND ${buildDuplicateExclusionSQL('tf')}
    GROUP BY tf.cliente_fatu, COALESCE(p.tipo_contrato, 'Não identificado')
  `));

  // 3. Buscar mapeamento cliente -> organização
  const allClientes = new Set<string>();
  for (const r of (fatInicialResult as any)[0] || []) allClientes.add(r.cliente_fatu);
  for (const r of (fatFinalResult as any)[0] || []) allClientes.add(r.cliente_fatu);

  // Map: cliente -> organizacaoId (ou null se não tem org)
  const clienteToOrg = new Map<string, string | null>();
  const allClientesList = Array.from(allClientes);
  const batchSizeOrg = 500;
  for (let i = 0; i < allClientesList.length; i += batchSizeOrg) {
    const batch = allClientesList.slice(i, i + batchSizeOrg);
    const orgResult = await db.execute(sql`
      SELECT codigo_t, organizacao_id
      FROM organizacoes
      WHERE codigo_t IN (${sql.join(batch.map(c => sql`${c}`), sql`, `)})
    `);
    for (const r of (orgResult as any)[0] || []) {
      clienteToOrg.set(r.codigo_t, r.organizacao_id);
    }
  }
  // Clientes sem organização ficam com null
  for (const c of allClientesList) {
    if (!clienteToOrg.has(c)) {
      clienteToOrg.set(c, null);
    }
  }

  // Build maps: cliente -> { total, byTipo: { tipo: valor } }
  interface ClienteFat {
    total: number;
    byTipo: Record<string, number>;
  }

  function buildMap(rows: any[]): Map<string, ClienteFat> {
    const map = new Map<string, ClienteFat>();
    for (const r of rows) {
      const cliente = r.cliente_fatu;
      const tipo = r.tipo_contrato || 'Não identificado';
      const valor = Number(r.valor || 0);
      if (!map.has(cliente)) {
        map.set(cliente, { total: 0, byTipo: {} });
      }
      const entry = map.get(cliente)!;
      entry.total += valor;
      entry.byTipo[tipo] = (entry.byTipo[tipo] || 0) + valor;
    }
    return map;
  }

  const mapInicial = buildMap((fatInicialResult as any)[0] || []);
  const mapFinal = buildMap((fatFinalResult as any)[0] || []);

  // 4. Agrupar por organização para determinar se a org inteira entrou/saiu
  // orgKey: organizacaoId para clientes com org, ou "__solo__:{codigoT}" para clientes sem org
  function getOrgKey(cliente: string): string {
    const orgId = clienteToOrg.get(cliente);
    return orgId ? orgId : `__solo__:${cliente}`;
  }

  // Org -> set de clientes que faturaram em cada mês
  const orgClientesInicial = new Map<string, Set<string>>();
  const orgClientesFinal = new Map<string, Set<string>>();

  Array.from(mapInicial.keys()).forEach((cliente) => {
    const orgKey = getOrgKey(cliente);
    if (!orgClientesInicial.has(orgKey)) orgClientesInicial.set(orgKey, new Set());
    orgClientesInicial.get(orgKey)!.add(cliente);
  });

  Array.from(mapFinal.keys()).forEach((cliente) => {
    const orgKey = getOrgKey(cliente);
    if (!orgClientesFinal.has(orgKey)) orgClientesFinal.set(orgKey, new Set());
    orgClientesFinal.get(orgKey)!.add(cliente);
  });

  // Determinar orgs que existiam no mês inicial e no mês final
  const allOrgKeys = new Set([...Array.from(orgClientesInicial.keys()), ...Array.from(orgClientesFinal.keys())]);

  // Classify each client based on org-level logic
  const churnClientes: { cliente: string; valor: number; byTipo: Record<string, number> }[] = [];
  const novasVendasClientes: { cliente: string; valor: number; byTipo: Record<string, number> }[] = [];
  const retracaoClientes: { cliente: string; valor: number; byTipo: Record<string, number> }[] = [];
  const expansaoClientes: { cliente: string; valor: number; byTipo: Record<string, number> }[] = [];

  allOrgKeys.forEach((orgKey) => {
    const clientesInicial = orgClientesInicial.get(orgKey);
    const clientesFinal = orgClientesFinal.get(orgKey);
    const orgExistiaInicial = !!clientesInicial && clientesInicial.size > 0;
    const orgExisteFinal = !!clientesFinal && clientesFinal.size > 0;

    if (orgExistiaInicial && !orgExisteFinal) {
      // CHURN: organização inteira parou de faturar
      clientesInicial!.forEach((cliente) => {
        const fat = mapInicial.get(cliente)!;
        churnClientes.push({ cliente, valor: fat.total, byTipo: { ...fat.byTipo } });
      });
    } else if (!orgExistiaInicial && orgExisteFinal) {
      // NOVAS VENDAS: organização inteira começou a faturar
      clientesFinal!.forEach((cliente) => {
        const fat = mapFinal.get(cliente)!;
        novasVendasClientes.push({ cliente, valor: fat.total, byTipo: { ...fat.byTipo } });
      });
    } else if (orgExistiaInicial && orgExisteFinal) {
      // Organização existia em ambos os meses - analisar por cliente
      // Clientes que estavam no inicial
      clientesInicial!.forEach((cliente) => {
        const fatI = mapInicial.get(cliente)!;
        const fatF = mapFinal.get(cliente);
        if (!fatF) {
          // Cliente saiu da org que continua faturando = RETRAÇÃO
          const diffByTipo: Record<string, number> = {};
          for (const [tipo, val] of Object.entries(fatI.byTipo)) {
            diffByTipo[tipo] = -val;
          }
          retracaoClientes.push({ cliente, valor: -fatI.total, byTipo: diffByTipo });
        } else {
          const diff = fatF.total - fatI.total;
          if (diff < -0.01) {
            // Redução de valor = RETRAÇÃO
            const diffByTipo: Record<string, number> = {};
            const allTipos = new Set([...Object.keys(fatI.byTipo), ...Object.keys(fatF.byTipo)]);
            allTipos.forEach((tipo) => {
              const vi = fatI.byTipo[tipo] || 0;
              const vf = fatF.byTipo[tipo] || 0;
              const d = vf - vi;
              if (d < -0.01) {
                diffByTipo[tipo] = d;
              }
            });
            retracaoClientes.push({ cliente, valor: diff, byTipo: diffByTipo });
          } else if (diff > 0.01) {
            // Aumento de valor = EXPANSÃO
            const diffByTipo: Record<string, number> = {};
            const allTipos = new Set([...Object.keys(fatI.byTipo), ...Object.keys(fatF.byTipo)]);
            allTipos.forEach((tipo) => {
              const vi = fatI.byTipo[tipo] || 0;
              const vf = fatF.byTipo[tipo] || 0;
              const d = vf - vi;
              if (d > 0.01) {
                diffByTipo[tipo] = d;
              }
            });
            expansaoClientes.push({ cliente, valor: diff, byTipo: diffByTipo });
          }
        }
      });
      // Clientes novos no final que não estavam no inicial (org já existia) = EXPANSÃO
      clientesFinal!.forEach((cliente) => {
        if (!clientesInicial!.has(cliente)) {
          const fat = mapFinal.get(cliente)!;
          expansaoClientes.push({ cliente, valor: fat.total, byTipo: { ...fat.byTipo } });
        }
      });
    }
  });

  // Aggregate breakdowns
  function aggregateBreakdown(items: { byTipo: Record<string, number> }[]): WaterfallTipoBreakdown[] {
    const agg: Record<string, number> = {};
    for (const item of items) {
      for (const [tipo, val] of Object.entries(item.byTipo)) {
        agg[tipo] = (agg[tipo] || 0) + val;
      }
    }
    return Object.entries(agg)
      .map(([tipoContrato, valor]) => ({ tipoContrato, valor }))
      .sort((a, b) => Math.abs(b.valor) - Math.abs(a.valor));
  }

  // MRR Inicial breakdown
  const mrrInicialBreakdown: Record<string, number> = {};
  Array.from(mapInicial.values()).forEach((fat) => {
    for (const [tipo, val] of Object.entries(fat.byTipo)) {
      mrrInicialBreakdown[tipo] = (mrrInicialBreakdown[tipo] || 0) + val;
    }
  });

  // MRR Final breakdown
  const mrrFinalBreakdown: Record<string, number> = {};
  Array.from(mapFinal.values()).forEach((fat) => {
    for (const [tipo, val] of Object.entries(fat.byTipo)) {
      mrrFinalBreakdown[tipo] = (mrrFinalBreakdown[tipo] || 0) + val;
    }
  });

  const mrrInicial = Array.from(mapInicial.values()).reduce((s, v) => s + v.total, 0);
  const mrrFinal = Array.from(mapFinal.values()).reduce((s, v) => s + v.total, 0);
  const churnTotal = churnClientes.reduce((s, v) => s + v.valor, 0);
  const novasVendasTotal = novasVendasClientes.reduce((s, v) => s + v.valor, 0);
  const retracaoTotal = retracaoClientes.reduce((s, v) => s + v.valor, 0);
  const expansaoTotal = expansaoClientes.reduce((s, v) => s + v.valor, 0);

  const components: WaterfallComponent[] = [
    {
      name: 'MRR Inicial',
      value: mrrInicial,
      clientCount: mapInicial.size,
      breakdown: Object.entries(mrrInicialBreakdown)
        .map(([tipoContrato, valor]) => ({ tipoContrato, valor }))
        .sort((a, b) => b.valor - a.valor),
    },
    {
      name: 'Churn',
      value: -churnTotal, // negative
      clientCount: churnClientes.length,
      breakdown: aggregateBreakdown(churnClientes).map(b => ({ ...b, valor: -Math.abs(b.valor) })),
    },
    {
      name: 'Novas Vendas',
      value: novasVendasTotal,
      clientCount: novasVendasClientes.length,
      breakdown: aggregateBreakdown(novasVendasClientes),
    },
    {
      name: 'Retração',
      value: retracaoTotal, // already negative
      clientCount: retracaoClientes.length,
      breakdown: aggregateBreakdown(retracaoClientes),
    },
    {
      name: 'Expansão',
      value: expansaoTotal,
      clientCount: expansaoClientes.length,
      breakdown: aggregateBreakdown(expansaoClientes),
    },
    {
      name: 'MRR Final',
      value: mrrFinal,
      clientCount: mapFinal.size,
      breakdown: Object.entries(mrrFinalBreakdown)
        .map(([tipoContrato, valor]) => ({ tipoContrato, valor }))
        .sort((a, b) => b.valor - a.valor),
    },
  ];

  return { components, mesInicial, mesFinal };
}

// ========== MRR WATERFALL DRILL-DOWN ==========

export interface WaterfallDrillDownItem {
  codigoT: string;
  nome: string;
  nomeFantasia: string | null;
  valorInicial: number;
  valorFinal: number;
  diferenca: number;
  tipoContrato: string;
  componente: string;
  /** Para Churn/Novas Vendas agrupados por org */
  organizacaoNome?: string | null;
  organizacaoId?: string | null;
  tiposContrato?: string[];
  clientesCount?: number;
}

/**
 * Retorna a lista detalhada para um componente específico do waterfall.
 * Para Churn e Novas Vendas: retorna agrupado por organização (1 linha por org).
 * Para Retração, Expansão, MRR Inicial, MRR Final: retorna por cliente individual.
 */
export async function getMrrWaterfallDrillDown(
  mesInicial: string,
  mesFinal: string,
  componente: 'churn' | 'novasVendas' | 'retracao' | 'expansao' | 'mrrInicial' | 'mrrFinal',
  tipoFaturamento: 'liquido' | 'bruto' = 'liquido'
): Promise<WaterfallDrillDownItem[]> {
  const db = await getDb();
  if (!db) return [];

  const competInicial = toCompetFormat(mesInicial);
  const competFinal = toCompetFormat(mesFinal);
  const fatorDd = tipoFaturamento === 'liquido' ? await getFatorLiquido() : 1;
  const excecoesSet = await getExcecoesCompetenciaSet();
  const competEfetiva = buildCompetenciaEfetivaSQL(excecoesSet);

  // Get faturamento per client per tipo for both months
  const fatInicialResult = await db.execute(sql.raw(`
    SELECT 
      tf.cliente_fatu,
      COALESCE(p.tipo_contrato, 'Não identificado') as tipo_contrato,
      COALESCE(SUM(CAST(tf.val_total AS DECIMAL(14,2)) * ${fatorDd}), 0) as valor
    FROM totvs_faturamento tf
    JOIN planos p ON p.codigo_produto = tf.produto
    WHERE (${competEfetiva}) = '${competInicial}'
    AND ${buildDuplicateExclusionSQL('tf')}
    GROUP BY tf.cliente_fatu, COALESCE(p.tipo_contrato, 'Não identificado')
  `));

  const fatFinalResult = await db.execute(sql.raw(`
    SELECT 
      tf.cliente_fatu,
      COALESCE(p.tipo_contrato, 'Não identificado') as tipo_contrato,
      COALESCE(SUM(CAST(tf.val_total AS DECIMAL(14,2)) * ${fatorDd}), 0) as valor
    FROM totvs_faturamento tf
    JOIN planos p ON p.codigo_produto = tf.produto
    WHERE (${competEfetiva}) = '${competFinal}'
    AND ${buildDuplicateExclusionSQL('tf')}
    GROUP BY tf.cliente_fatu, COALESCE(p.tipo_contrato, 'Não identificado')
  `));

  // Build maps
  interface ClienteFatDetail {
    total: number;
    byTipo: Record<string, number>;
    mainTipo: string;
  }

  function buildDetailMap(rows: any[]): Map<string, ClienteFatDetail> {
    const map = new Map<string, ClienteFatDetail>();
    for (const r of rows) {
      const cliente = r.cliente_fatu;
      const tipo = r.tipo_contrato || 'Não identificado';
      const valor = Number(r.valor || 0);
      if (!map.has(cliente)) {
        map.set(cliente, { total: 0, byTipo: {}, mainTipo: '' });
      }
      const entry = map.get(cliente)!;
      entry.total += valor;
      entry.byTipo[tipo] = (entry.byTipo[tipo] || 0) + valor;
    }
    Array.from(map.entries()).forEach(([, entry]) => {
      let maxVal = 0;
      for (const [tipo, val] of Object.entries(entry.byTipo)) {
        if (val > maxVal) {
          maxVal = val;
          entry.mainTipo = tipo;
        }
      }
    });
    return map;
  }

  const mapInicial = buildDetailMap((fatInicialResult as any)[0] || []);
  const mapFinal = buildDetailMap((fatFinalResult as any)[0] || []);

  // Buscar mapeamento cliente -> organização
  const allClientes = new Set<string>();
  Array.from(mapInicial.keys()).forEach(c => allClientes.add(c));
  Array.from(mapFinal.keys()).forEach(c => allClientes.add(c));

  const clienteToOrg = new Map<string, string | null>();
  const allClientesList = Array.from(allClientes);
  const batchSizeOrg = 500;
  for (let i = 0; i < allClientesList.length; i += batchSizeOrg) {
    const batch = allClientesList.slice(i, i + batchSizeOrg);
    const orgResult = await db.execute(sql`
      SELECT codigo_t, organizacao_id
      FROM organizacoes
      WHERE codigo_t IN (${sql.join(batch.map(c => sql`${c}`), sql`, `)})
    `);
    for (const r of (orgResult as any)[0] || []) {
      clienteToOrg.set(r.codigo_t, r.organizacao_id);
    }
  }
  for (const c of allClientesList) {
    if (!clienteToOrg.has(c)) clienteToOrg.set(c, null);
  }

  function getOrgKey(cliente: string): string {
    const orgId = clienteToOrg.get(cliente);
    return orgId ? orgId : `__solo__:${cliente}`;
  }

  // Org -> set de clientes por mês
  const orgClientesInicial = new Map<string, Set<string>>();
  const orgClientesFinal = new Map<string, Set<string>>();

  Array.from(mapInicial.keys()).forEach((cliente) => {
    const orgKey = getOrgKey(cliente);
    if (!orgClientesInicial.has(orgKey)) orgClientesInicial.set(orgKey, new Set());
    orgClientesInicial.get(orgKey)!.add(cliente);
  });

  Array.from(mapFinal.keys()).forEach((cliente) => {
    const orgKey = getOrgKey(cliente);
    if (!orgClientesFinal.has(orgKey)) orgClientesFinal.set(orgKey, new Set());
    orgClientesFinal.get(orgKey)!.add(cliente);
  });

  const allOrgKeys = new Set([...Array.from(orgClientesInicial.keys()), ...Array.from(orgClientesFinal.keys())]);

  // Buscar nomes das organizações
  const orgNomes = new Map<string, string>();
  const realOrgIds = Array.from(allOrgKeys).filter(k => !k.startsWith('__solo__:'));
  for (let i = 0; i < realOrgIds.length; i += batchSizeOrg) {
    const batch = realOrgIds.slice(i, i + batchSizeOrg);
    const orgNameResult = await db.execute(sql`
      SELECT organizacao_id, organizacao
      FROM organizacoes
      WHERE organizacao_id IN (${sql.join(batch.map(c => sql`${c}`), sql`, `)})
      GROUP BY organizacao_id, organizacao
    `);
    for (const r of (orgNameResult as any)[0] || []) {
      if (r.organizacao) {
        orgNomes.set(r.organizacao_id, r.organizacao);
      }
    }
  }

  // Para Churn e Novas Vendas: agrupar por organização
  if (componente === 'churn' || componente === 'novasVendas') {
    const items: WaterfallDrillDownItem[] = [];

    allOrgKeys.forEach((orgKey) => {
      const clientesInicial = orgClientesInicial.get(orgKey);
      const clientesFinalSet = orgClientesFinal.get(orgKey);
      const orgExistiaInicial = !!clientesInicial && clientesInicial.size > 0;
      const orgExisteFinal = !!clientesFinalSet && clientesFinalSet.size > 0;

      if (componente === 'churn' && orgExistiaInicial && !orgExisteFinal) {
        // Agregar todos os clientes da org
        let totalValor = 0;
        const tiposSet = new Set<string>();
        const clientesList = Array.from(clientesInicial!);
        
        for (const cliente of clientesList) {
          const fat = mapInicial.get(cliente)!;
          totalValor += fat.total;
          Object.keys(fat.byTipo).forEach(t => tiposSet.add(t));
        }

        const isSolo = orgKey.startsWith('__solo__:');
        const soloCliente = isSolo ? orgKey.replace('__solo__:', '') : clientesList[0];
        
        items.push({
          codigoT: isSolo ? soloCliente : orgKey,
          nome: isSolo ? '' : (orgNomes.get(orgKey) || orgKey),
          nomeFantasia: null,
          valorInicial: totalValor,
          valorFinal: 0,
          diferenca: -totalValor,
          tipoContrato: Array.from(tiposSet).join(', '),
          componente: 'Churn',
          organizacaoNome: isSolo ? null : (orgNomes.get(orgKey) || orgKey),
          organizacaoId: isSolo ? null : orgKey,
          tiposContrato: Array.from(tiposSet),
          clientesCount: clientesList.length,
        });
      } else if (componente === 'novasVendas' && !orgExistiaInicial && orgExisteFinal) {
        let totalValor = 0;
        const tiposSet = new Set<string>();
        const clientesList = Array.from(clientesFinalSet!);
        
        for (const cliente of clientesList) {
          const fat = mapFinal.get(cliente)!;
          totalValor += fat.total;
          Object.keys(fat.byTipo).forEach(t => tiposSet.add(t));
        }

        const isSolo = orgKey.startsWith('__solo__:');
        const soloCliente = isSolo ? orgKey.replace('__solo__:', '') : clientesList[0];
        
        items.push({
          codigoT: isSolo ? soloCliente : orgKey,
          nome: isSolo ? '' : (orgNomes.get(orgKey) || orgKey),
          nomeFantasia: null,
          valorInicial: 0,
          valorFinal: totalValor,
          diferenca: totalValor,
          tipoContrato: Array.from(tiposSet).join(', '),
          componente: 'Novas Vendas',
          organizacaoNome: isSolo ? null : (orgNomes.get(orgKey) || orgKey),
          organizacaoId: isSolo ? null : orgKey,
          tiposContrato: Array.from(tiposSet),
          clientesCount: clientesList.length,
        });
      }
    });

    // Para itens solo (sem org), buscar nome do cliente
    const soloItems = items.filter(i => !i.organizacaoId);
    const soloCodes = soloItems.map(i => i.codigoT);
    if (soloCodes.length > 0) {
      const clienteNomes = new Map<string, { nome: string; nomeFantasia: string | null }>();
      for (let i = 0; i < soloCodes.length; i += 500) {
        const batch = soloCodes.slice(i, i + 500);
        const result = await db.execute(sql`
          SELECT codigo_t, nome, nome_fantasia
          FROM clientes
          WHERE codigo_t IN (${sql.join(batch.map(c => sql`${c}`), sql`, `)})
        `);
        for (const r of (result as any)[0] || []) {
          clienteNomes.set(r.codigo_t, { nome: r.nome || r.codigo_t, nomeFantasia: r.nome_fantasia || null });
        }
      }
      for (const item of soloItems) {
        const nomes = clienteNomes.get(item.codigoT);
        if (nomes) {
          item.nome = nomes.nome;
          item.nomeFantasia = nomes.nomeFantasia;
        } else {
          item.nome = item.codigoT;
        }
      }
    }

    items.sort((a, b) => Math.abs(b.diferenca) - Math.abs(a.diferenca));
    return items;
  }

  // Para outros componentes: lógica por cliente individual
  const clientCodes: string[] = [];
  const clienteData: Map<string, { valorInicial: number; valorFinal: number; diferenca: number; tipoContrato: string; componenteLabel: string }> = new Map();

  if (componente === 'mrrInicial') {
    Array.from(mapInicial.entries()).forEach(([cliente, fat]) => {
      clientCodes.push(cliente);
      clienteData.set(cliente, {
        valorInicial: fat.total,
        valorFinal: mapFinal.get(cliente)?.total || 0,
        diferenca: (mapFinal.get(cliente)?.total || 0) - fat.total,
        tipoContrato: fat.mainTipo,
        componenteLabel: 'MRR Inicial',
      });
    });
  } else if (componente === 'mrrFinal') {
    Array.from(mapFinal.entries()).forEach(([cliente, fat]) => {
      clientCodes.push(cliente);
      clienteData.set(cliente, {
        valorInicial: mapInicial.get(cliente)?.total || 0,
        valorFinal: fat.total,
        diferenca: fat.total - (mapInicial.get(cliente)?.total || 0),
        tipoContrato: fat.mainTipo,
        componenteLabel: 'MRR Final',
      });
    });
  } else {
    // retracao / expansao - por cliente dentro de orgs que existem em ambos os meses
    allOrgKeys.forEach((orgKey) => {
      const clientesInicial = orgClientesInicial.get(orgKey);
      const clientesFinalSet = orgClientesFinal.get(orgKey);
      const orgExistiaInicial = !!clientesInicial && clientesInicial.size > 0;
      const orgExisteFinal = !!clientesFinalSet && clientesFinalSet.size > 0;

      if (orgExistiaInicial && orgExisteFinal) {
        if (componente === 'retracao') {
          clientesInicial!.forEach((cliente) => {
            const fatI = mapInicial.get(cliente)!;
            const fatF = mapFinal.get(cliente);
            if (!fatF) {
              clientCodes.push(cliente);
              clienteData.set(cliente, {
                valorInicial: fatI.total,
                valorFinal: 0,
                diferenca: -fatI.total,
                tipoContrato: fatI.mainTipo,
                componenteLabel: 'Retração',
              });
            } else if (fatF.total < fatI.total - 0.01) {
              clientCodes.push(cliente);
              clienteData.set(cliente, {
                valorInicial: fatI.total,
                valorFinal: fatF.total,
                diferenca: fatF.total - fatI.total,
                tipoContrato: fatI.mainTipo,
                componenteLabel: 'Retração',
              });
            }
          });
        } else if (componente === 'expansao') {
          clientesInicial!.forEach((cliente) => {
            const fatI = mapInicial.get(cliente)!;
            const fatF = mapFinal.get(cliente);
            if (fatF && fatF.total > fatI.total + 0.01) {
              clientCodes.push(cliente);
              clienteData.set(cliente, {
                valorInicial: fatI.total,
                valorFinal: fatF.total,
                diferenca: fatF.total - fatI.total,
                tipoContrato: fatF.mainTipo,
                componenteLabel: 'Expansão',
              });
            }
          });
          clientesFinalSet!.forEach((cliente) => {
            if (!clientesInicial!.has(cliente)) {
              const fat = mapFinal.get(cliente)!;
              clientCodes.push(cliente);
              clienteData.set(cliente, {
                valorInicial: 0,
                valorFinal: fat.total,
                diferenca: fat.total,
                tipoContrato: fat.mainTipo,
                componenteLabel: 'Expansão',
              });
            }
          });
        }
      }
    });
  }

  if (clientCodes.length === 0) return [];

  // Fetch client names
  const batchSize = 500;
  const clienteNomes: Map<string, { nome: string; nomeFantasia: string | null }> = new Map();
  for (let i = 0; i < clientCodes.length; i += batchSize) {
    const batch = clientCodes.slice(i, i + batchSize);
    const result = await db.execute(sql`
      SELECT codigo_t, nome, nome_fantasia
      FROM clientes
      WHERE codigo_t IN (${sql.join(batch.map(c => sql`${c}`), sql`, `)})
    `);
    for (const r of (result as any)[0] || []) {
      clienteNomes.set(r.codigo_t, { nome: r.nome || r.codigo_t, nomeFantasia: r.nome_fantasia || null });
    }
  }

  const items: WaterfallDrillDownItem[] = [];
  for (const cliente of clientCodes) {
    const data = clienteData.get(cliente);
    const nomes = clienteNomes.get(cliente);
    if (data) {
      items.push({
        codigoT: cliente,
        nome: nomes?.nome || cliente,
        nomeFantasia: nomes?.nomeFantasia || null,
        valorInicial: data.valorInicial,
        valorFinal: data.valorFinal,
        diferenca: data.diferenca,
        tipoContrato: data.tipoContrato,
        componente: data.componenteLabel,
      });
    }
  }

  items.sort((a, b) => Math.abs(b.diferenca) - Math.abs(a.diferenca));
  return items;
}

// ========== RECEITA CONTÁBIL VIEW HELPERS ==========

export async function getReceitaContabilList(params: {
  filter?: string;
  mesComparacao?: string; // formato "MES/ANO" ex: "ABR/2026"
  inconsistencia?: 'receitaSemFaturamento' | 'divergencia';
}): Promise<{
  meses: { mes: string; ano: number; label: string }[];
  clientes: { codigoT: string; nome: string | null; organizacao: string | null; valores: Record<string, number | null>; semAcessoFaturamento: boolean; faturamento?: number | null }[];
}> {
  const db = await getDb();
  if (!db) return { meses: [], clientes: [] };

  // Get all distinct months ordered chronologically
  const mesesResult = await db.execute(sql`
    SELECT DISTINCT mes, ano FROM receita_contabil ORDER BY ano ASC, 
      CASE mes 
        WHEN 'JAN' THEN 1 WHEN 'FEV' THEN 2 WHEN 'MAR' THEN 3 
        WHEN 'ABR' THEN 4 WHEN 'MAI' THEN 5 WHEN 'JUN' THEN 6 
        WHEN 'JUL' THEN 7 WHEN 'AGO' THEN 8 WHEN 'SET' THEN 9 
        WHEN 'OUT' THEN 10 WHEN 'NOV' THEN 11 WHEN 'DEZ' THEN 12 
      END ASC
  `);
  const meses = ((mesesResult as any)[0] || []).map((r: any) => ({
    mes: r.mes,
    ano: Number(r.ano),
    label: `${r.mes}/${String(r.ano).slice(-2)}`,
  }));

  // Build filter condition (search by code, name, or organization name)
  let filterCondition = sql`1=1`;
  if (params.filter && params.filter.trim()) {
    const term = `%${params.filter.trim()}%`;
    filterCondition = sql`(rc.codigo_t LIKE ${term} OR rc.cliente_nome LIKE ${term} OR COALESCE(org.organizacao, '') LIKE ${term})`;
  }

  // Get all receita data with organization (optionally filtered)
  const dataResult = await db.execute(sql`
    SELECT rc.codigo_t, rc.cliente_nome, rc.mes, rc.ano, rc.valor,
           org.organizacao AS org_nome,
           (SELECT COUNT(*) > 0 FROM client_inconsistencies ci 
            WHERE ci.codigo_t = rc.codigo_t AND ci.type = 'client_not_found' AND ci.resolved_at IS NULL
           ) as sem_acesso_faturamento
    FROM receita_contabil rc
    LEFT JOIN clientes c ON c.codigo_t = rc.codigo_t
    LEFT JOIN organizacoes org ON org.codigo_t = c.codigo_t
    WHERE ${filterCondition}
    ORDER BY rc.cliente_nome ASC, rc.codigo_t ASC
  `);
  const rows = (dataResult as any)[0] || [];

  // Pivot: group by codigoT
  const clienteMap = new Map<string, { nome: string | null; organizacao: string | null; valores: Record<string, number | null>; semAcessoFaturamento: boolean }>();
  for (const row of rows) {
    const key = row.codigo_t;
    if (!clienteMap.has(key)) {
      clienteMap.set(key, { nome: row.cliente_nome, organizacao: row.org_nome || null, valores: {}, semAcessoFaturamento: !!row.sem_acesso_faturamento });
    }
    const mesKey = `${row.mes}/${row.ano}`;
    clienteMap.get(key)!.valores[mesKey] = row.valor ? Number(row.valor) : null;
    // Keep first non-null org name
    if (row.org_nome && !clienteMap.get(key)!.organizacao) {
      clienteMap.get(key)!.organizacao = row.org_nome;
    }
  }

  // If comparison mode, fetch faturamento líquido for the selected month
  let fatMap = new Map<string, number>();
  if (params.mesComparacao) {
    // mesComparacao is in format "MES/ANO" e.g. "ABR/2026"
    // compet in totvs_faturamento is in format "MM/YYYY" e.g. "04/2026"
    const parts = params.mesComparacao.split('/');
    const mesAbrev = parts[0];
    const ano = parts[1];
    const mesMap: Record<string, string> = {
      'JAN': '01', 'FEV': '02', 'MAR': '03', 'ABR': '04',
      'MAI': '05', 'JUN': '06', 'JUL': '07', 'AGO': '08',
      'SET': '09', 'OUT': '10', 'NOV': '11', 'DEZ': '12'
    };
    const mesNum = mesMap[mesAbrev] || '01';
    const compet = `${mesNum}/${ano}`;

    const fatorRc = await getFatorLiquido();
    const excecoesSetRc = await getExcecoesCompetenciaSet();
    const competEfetivaRc = buildCompetenciaEfetivaSQL(excecoesSetRc);
    const fatResult = await db.execute(sql.raw(`
      SELECT tf.cliente_fatu, SUM(CAST(tf.val_total AS DECIMAL(15,2)) * ${fatorRc}) as total_liqd
      FROM totvs_faturamento tf
      JOIN planos p ON p.codigo_produto = tf.produto
      WHERE (${competEfetivaRc}) = '${compet}'
      AND ${buildDuplicateExclusionSQL('tf')}
      GROUP BY tf.cliente_fatu
    `));
    const fatRows = (fatResult as any)[0] || [];
    for (const r of fatRows) {
      fatMap.set(r.cliente_fatu, Number(r.total_liqd) || 0);
    }
  }

  let clientesList = Array.from(clienteMap.entries()).map(([codigoT, data]) => ({
    codigoT,
    nome: data.nome,
    organizacao: data.organizacao,
    valores: data.valores,
    semAcessoFaturamento: data.semAcessoFaturamento,
    ...(params.mesComparacao ? { faturamento: fatMap.get(codigoT) || null } : {}),
  }));

  // Apply inconsistency filter (only in comparison mode)
  if (params.mesComparacao && params.inconsistencia) {
    const mesKey = params.mesComparacao;
    if (params.inconsistencia === 'receitaSemFaturamento') {
      // Clientes com receita contábil no mês mas sem faturamento
      clientesList = clientesList.filter(c => {
        const receita = c.valores[mesKey];
        const fat = c.faturamento;
        return (receita !== null && receita !== undefined && receita > 0) && (!fat || fat === 0);
      });
    } else if (params.inconsistencia === 'divergencia') {
      // Clientes com divergência entre receita e faturamento (ambos existem mas diferem mais de 10%)
      clientesList = clientesList.filter(c => {
        const receita = c.valores[mesKey];
        const fat = c.faturamento;
        if (!receita || receita === 0 || !fat || fat === 0) return false;
        const diff = Math.abs(receita - fat);
        const base = Math.max(Math.abs(receita), Math.abs(fat));
        return base > 0 && (diff / base) > 0.10;
      });
    }
  }

  return { meses, clientes: clientesList };
}

// ==================== IMPOSTOS ====================

export async function getImpostos() {
  const db = await getDb();
  if (!db) return [];
  const result = await db.execute(sql`SELECT * FROM impostos ORDER BY nome ASC`);
  return ((result as any)[0] || []) as Array<{
    id: number;
    nome: string;
    aliquota: string;
    ativo: number;
    created_at: string;
    updated_at: string;
  }>;
}

export async function getImpostosAtivos() {
  const db = await getDb();
  if (!db) return [];
  const result = await db.execute(sql`SELECT * FROM impostos WHERE ativo = 1 ORDER BY nome ASC`);
  return ((result as any)[0] || []) as Array<{
    id: number;
    nome: string;
    aliquota: string;
    ativo: number;
  }>;
}

/**
 * Retorna a soma das alíquotas ativas (ex: 8.35 para PIS+COFINS+INSS+ISS)
 */
export async function getSomaAliquotas(): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const result = await db.execute(sql`SELECT COALESCE(SUM(aliquota), 0) as total FROM impostos WHERE ativo = 1`);
  return Number((result as any)[0]?.[0]?.total || 0);
}

export async function createImposto(nome: string, aliquota: number) {
  const db = await getDb();
  if (!db) return null;
  await db.execute(sql`INSERT INTO impostos (nome, aliquota) VALUES (${nome}, ${aliquota})`);
  return { success: true };
}

export async function updateImposto(id: number, data: { nome?: string; aliquota?: number; ativo?: boolean }) {
  const db = await getDb();
  if (!db) return null;
  const sets: string[] = [];
  if (data.nome !== undefined) sets.push(`nome = '${data.nome}'`);
  if (data.aliquota !== undefined) sets.push(`aliquota = ${data.aliquota}`);
  if (data.ativo !== undefined) sets.push(`ativo = ${data.ativo ? 1 : 0}`);
  if (sets.length === 0) return null;
  await db.execute(sql.raw(`UPDATE impostos SET ${sets.join(', ')} WHERE id = ${id}`));
  return { success: true };
}

export async function deleteImposto(id: number) {
  const db = await getDb();
  if (!db) return null;
  await db.execute(sql`DELETE FROM impostos WHERE id = ${id}`);
  return { success: true };
}

// ========== EXCEÇÕES DE COMPETÊNCIA ==========

export async function getExcecoesCompetencia() {
  const db = await getDb();
  if (!db) return [];
  const result = await db.execute(sql`SELECT * FROM excecoes_competencia ORDER BY ano ASC, mes ASC`);
  return ((result as any)[0] || []) as Array<{
    id: number;
    mes: string;
    ano: number;
    descricao: string | null;
    created_at: string;
  }>;
}

export async function createExcecaoCompetencia(mes: string, ano: number, descricao?: string) {
  const db = await getDb();
  if (!db) return null;
  await db.execute(sql`INSERT INTO excecoes_competencia (mes, ano, descricao) VALUES (${mes}, ${ano}, ${descricao || null})`);
  return { success: true };
}

export async function deleteExcecaoCompetencia(id: number) {
  const db = await getDb();
  if (!db) return null;
  await db.execute(sql`DELETE FROM excecoes_competencia WHERE id = ${id}`);
  return { success: true };
}

/**
 * Retorna a lista de exceções como um Set de strings "MM/YYYY" para lookup rápido.
 * Usado internamente pelas queries de faturamento.
 */
export async function getExcecoesCompetenciaSet(): Promise<Set<string>> {
  const excecoes = await getExcecoesCompetencia();
  const set = new Set<string>();
  for (const e of excecoes) {
    set.add(`${e.mes}/${e.ano}`);
  }
  return set;
}

/**
 * Gera a expressão SQL para "competência efetiva" que respeita exceções.
 * Quando a competência está vazia ou cai em um mês de exceção, usa a data de emissão.
 * 
 * Retorna uma expressão CASE WHEN que pode ser usada em SELECT/GROUP BY:
 * - Se compet vazio ou em mês de exceção → usa DATE_FORMAT(emissao, '%m/%Y')
 * - Caso contrário → usa compet original
 * 
 * @param excecoesSet - Set de strings "MM/YYYY" representando meses de exceção
 */
export function buildCompetenciaEfetivaSQL(excecoesSet: Set<string>): string {
  if (excecoesSet.size === 0) {
    // Sem exceções, apenas trata competência vazia
    return `CASE WHEN (tf.compet IS NULL OR tf.compet = '' OR TRIM(tf.compet) = '') THEN DATE_FORMAT(tf.emissao, '%m/%Y') ELSE tf.compet END`;
  }
  
  // Construir lista de valores de exceção para IN clause
  const excecaoValues = Array.from(excecoesSet).map(v => `'${v}'`).join(',');
  
  return `CASE WHEN (tf.compet IS NULL OR tf.compet = '' OR TRIM(tf.compet) = '') THEN DATE_FORMAT(tf.emissao, '%m/%Y') WHEN tf.compet IN (${excecaoValues}) THEN DATE_FORMAT(tf.emissao, '%m/%Y') ELSE tf.compet END`;
}

/**
 * Gera cláusula SQL para excluir registros duplicados de faturamento.
 * Duplicado = registro com competência vazia que tem outro registro com mesma NF + mesmo val_liqd + competência preenchida.
 * O prefixo permite usar em subqueries com alias diferente (ex: tf_fat, tf2, etc.)
 */
export function buildDuplicateExclusionSQL(prefix = 'tf'): string {
  return `NOT (
    (${prefix}.compet IS NULL OR ${prefix}.compet = '' OR TRIM(${prefix}.compet) = '')
    AND EXISTS (
      SELECT 1 FROM totvs_faturamento dup
      WHERE dup.nf_eletr = ${prefix}.nf_eletr
      AND dup.val_liqd = ${prefix}.val_liqd
      AND dup.nf_eletr != ''
      AND dup.val_liqd IS NOT NULL
      AND dup.val_liqd != ''
      AND (dup.compet IS NOT NULL AND dup.compet != '' AND TRIM(dup.compet) != '')
      AND dup.id != ${prefix}.id
    )
  )`;
}

/**
 * Gera cláusula SQL que identifica se um registro é duplicado (para marcar na listagem).
 * Retorna 1 se duplicado, 0 caso contrário.
 */
export function buildIsDuplicateSQL(prefix = 'tf'): string {
  return `CASE WHEN (
    (${prefix}.compet IS NULL OR ${prefix}.compet = '' OR TRIM(${prefix}.compet) = '')
    AND EXISTS (
      SELECT 1 FROM totvs_faturamento dup
      WHERE dup.nf_eletr = ${prefix}.nf_eletr
      AND dup.val_liqd = ${prefix}.val_liqd
      AND dup.nf_eletr != ''
      AND dup.val_liqd IS NOT NULL
      AND dup.val_liqd != ''
      AND (dup.compet IS NOT NULL AND dup.compet != '' AND TRIM(dup.compet) != '')
      AND dup.id != ${prefix}.id
    )
  ) THEN 1 ELSE 0 END`;
}

// ─── Test Tenants (Teste/Homologação) ───

export async function getTestTenants() {
  const db = await getDb();
  if (!db) return [];
  const result = await db.execute(sql`
    SELECT tt.id, tt.tenant_id, tt.nota, tt.created_at,
      (SELECT o.organizacao FROM organizacoes o WHERE o.tenant_id = tt.tenant_id LIMIT 1) as org_nome
    FROM test_tenants tt
    ORDER BY tt.created_at DESC
  `);
  return (result as any)[0] as any[];
}

export async function addTestTenant(tenantId: string, nota?: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.execute(sql`
    INSERT INTO test_tenants (tenant_id, nota) VALUES (${tenantId}, ${nota || null})
  `);
  return { success: true };
}

export async function removeTestTenant(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.execute(sql`DELETE FROM test_tenants WHERE id = ${id}`);
  return { success: true };
}

export async function getTestTenantIds(): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  const result = await db.execute(sql`SELECT tenant_id FROM test_tenants`);
  return ((result as any)[0] as any[]).map((r: any) => r.tenant_id);
}

// ─── Registrar Faturamento a partir da Receita Contábil ───

export async function registerFaturamentoFromReceita(params: {
  codigoT: string;
  mesComparacao: string; // formato "MES/ANO" ex: "JAN/2026"
  userId: number;
}): Promise<{ success: boolean; message: string }> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  // Parse mesComparacao (ex: "JAN/2026") to get the month number and year
  const parts = params.mesComparacao.split('/');
  const mesAbrev = parts[0]; // e.g. "JAN"
  const ano = parts[1]; // e.g. "2026"
  const mesMap: Record<string, string> = {
    'JAN': '01', 'FEV': '02', 'MAR': '03', 'ABR': '04',
    'MAI': '05', 'JUN': '06', 'JUL': '07', 'AGO': '08',
    'SET': '09', 'OUT': '10', 'NOV': '11', 'DEZ': '12'
  };
  const mesNum = mesMap[mesAbrev];
  if (!mesNum) throw new Error(`Mês inválido: ${mesAbrev}`);

  // 1. Get the receita contábil value for this client and month
  const receitaResult = await db.execute(sql`
    SELECT valor FROM receita_contabil 
    WHERE codigo_t = ${params.codigoT} AND mes = ${mesAbrev} AND ano = ${Number(ano)}
  `);
  const receitaRow = (receitaResult as any)[0]?.[0];
  if (!receitaRow || !receitaRow.valor) {
    throw new Error("Receita contábil não encontrada para este cliente e mês");
  }
  const valorLiquido = Number(receitaRow.valor);

  // 2. Calculate valor bruto using fator líquido (receita contábil is líquido)
  const fatorLiquido = await getFatorLiquido();
  const valorBruto = valorLiquido / fatorLiquido;

  // 3. Find the active "contrato pai" for this client
  const contratoPaiResult = await db.execute(sql`
    SELECT ct.numero_contrato, ct.codigo_produto, p.descricao_produto
    FROM contratos ct
    JOIN planos p ON p.codigo_produto = ct.codigo_produto
    WHERE ct.codigo_t = ${params.codigoT}
    AND ct.status_contrato = 'ATIVO'
    AND p.contrato_pai = 1
    ORDER BY ct.data_assinatura_item DESC
    LIMIT 1
  `);
  const contratoPai = (contratoPaiResult as any)[0]?.[0];
  
  const contrato = contratoPai?.numero_contrato || '';
  const produto = contratoPai?.codigo_produto || '';

  // 4. Build the competência in format "MM/YYYY"
  const compet = `${mesNum}/${ano}`;
  
  // 5. Build the emissão date (last day of the competência month)
  const emissaoDate = `${ano}-${mesNum}-01`;

  // 6. Check if a record already exists for this client/compet/contrato/produto with source 'rec_contabil'
  const existsResult = await db.execute(sql`
    SELECT id FROM totvs_faturamento 
    WHERE cliente_fatu = ${params.codigoT}
    AND compet = ${compet}
    AND contrato = ${contrato}
    AND produto = ${produto}
    AND source = 'rec_contabil'
    LIMIT 1
  `);
  const exists = (existsResult as any)[0]?.[0];
  if (exists) {
    throw new Error("Já existe um registro de faturamento (Receita Contábil) para este cliente e mês");
  }

  // 7. Insert the faturamento record
  await db.execute(sql`
    INSERT INTO totvs_faturamento (
      user_id, job_id, cliente_fatu, nome_clien, contrato, produto, descpro,
      quant, val_total, compet, nf_eletr, emissao, vencto, parcela, val_liqd, source
    ) VALUES (
      ${params.userId},
      'manual_receita',
      ${params.codigoT},
      ${null},
      ${contrato},
      ${produto},
      ${contratoPai?.descricao_produto || ''},
      '1',
      ${valorBruto.toFixed(2)},
      ${compet},
      '',
      ${emissaoDate},
      ${emissaoDate},
      '',
      ${valorLiquido.toFixed(2)},
      'rec_contabil'
    )
  `);

  return { success: true, message: `Faturamento registrado: R$ ${valorLiquido.toFixed(2)} (líquido) / R$ ${valorBruto.toFixed(2)} (bruto)` };
}

// ===== Tenant Usage History (Produtos/Anúncios) =====

export interface TenantUsageRow {
  tenantId: number;
  ultimaAtividade: string; // ISO datetime string from Management Studio
  anuncios: number;
  produtos: number;
}

export async function upsertTenantUsage(rows: TenantUsageRow[]): Promise<{
  inserted: number;
  updated: number;
  skipped: number;
  errors: { line: number; error: string }[];
}> {
  const db = await getDb();
  if (!db) return { inserted: 0, updated: 0, skipped: 0, errors: [] };

  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  const errors: { line: number; error: string }[] = [];

  const now = new Date();
  const currentMonth = now.getMonth() + 1; // 1-12
  const currentYear = now.getFullYear();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    try {
      if (!row.tenantId || isNaN(row.tenantId)) {
        errors.push({ line: i + 2, error: `TenantId inválido: ${row.tenantId}` });
        continue;
      }

      // Parse ultimaAtividade
      const ultimaAtividade = row.ultimaAtividade ? new Date(row.ultimaAtividade) : null;

      // Check if this tenant already has a record for the current month
      const existingResult = await db.execute(sql`
        SELECT id, imported_at, ultima_atividade
        FROM tenant_usage_history
        WHERE tenant_id = ${row.tenantId} AND mes = ${currentMonth} AND ano = ${currentYear}
        LIMIT 1
      `);
      const existing = ((existingResult as any)[0] || [])[0];

      if (existing) {
        // Record exists for this month - always overwrite (same month reimport)
        await db.execute(sql`
          UPDATE tenant_usage_history
          SET anuncios = ${row.anuncios}, produtos = ${row.produtos},
              ultima_atividade = ${ultimaAtividade}, updated_at = NOW()
          WHERE id = ${existing.id}
        `);
        updated++;
      } else {
        // No record for current month - check if tenant was imported before
        const lastImportResult = await db.execute(sql`
          SELECT id, imported_at, ultima_atividade
          FROM tenant_usage_history
          WHERE tenant_id = ${row.tenantId}
          ORDER BY ano DESC, mes DESC
          LIMIT 1
        `);
        const lastImport = ((lastImportResult as any)[0] || [])[0];

        if (lastImport) {
          // Tenant was imported before - check if still active
          const lastImportedAt = new Date(lastImport.imported_at);
          
          // If última atividade is before the last import date, skip (client inactive)
          if (ultimaAtividade && ultimaAtividade < lastImportedAt) {
            skipped++;
            continue;
          }
        }

        // Insert new record for current month
        await db.execute(sql`
          INSERT INTO tenant_usage_history (tenant_id, mes, ano, anuncios, produtos, ultima_atividade)
          VALUES (${row.tenantId}, ${currentMonth}, ${currentYear}, ${row.anuncios}, ${row.produtos}, ${ultimaAtividade})
        `);
        inserted++;
      }
    } catch (err: any) {
      errors.push({ line: i + 2, error: err.message || String(err) });
    }
  }

  return { inserted, updated, skipped, errors };
}

export async function getTenantUsageHistory(): Promise<{
  rows: { tenantId: number; mes: number; ano: number; anuncios: number; produtos: number; ultimaAtividade: string | null; importedAt: string }[];
  lastImport: string | null;
}> {
  const db = await getDb();
  if (!db) return { rows: [], lastImport: null };

  const result = await db.execute(sql`
    SELECT tenant_id, mes, ano, anuncios, produtos, ultima_atividade, imported_at
    FROM tenant_usage_history
    ORDER BY ano DESC, mes DESC, tenant_id ASC
    LIMIT 500
  `);
  const rows = ((result as any)[0] || []).map((r: any) => ({
    tenantId: r.tenant_id,
    mes: r.mes,
    ano: r.ano,
    anuncios: r.anuncios || 0,
    produtos: r.produtos || 0,
    ultimaAtividade: r.ultima_atividade ? new Date(r.ultima_atividade).toISOString() : null,
    importedAt: new Date(r.imported_at).toISOString(),
  }));

  const lastImportResult = await db.execute(sql`
    SELECT MAX(imported_at) as last_import FROM tenant_usage_history
  `);
  const lastImport = ((lastImportResult as any)[0] || [])[0]?.last_import
    ? new Date(((lastImportResult as any)[0])[0].last_import).toISOString()
    : null;

  return { rows, lastImport };
}


// ========== TENANT USAGE HISTORY BY TENANT ==========
export async function getTenantUsageHistoryByTenant(tenantId: number) {
  const db = await getDb();
  if (!db) return [];
  const releasedKeys = await getReleasedCompetenceKeys();

  const result = await db.execute(sql`
    SELECT mes, ano, anuncios, produtos, ultima_atividade, imported_at
    FROM tenant_usage_history
    WHERE tenant_id = ${tenantId}
    ORDER BY ano ASC, mes ASC
  `);
  return ((result as any)[0] || [])
    .filter((r: any) => releasedKeys.has(competenciaKey(Number(r.ano), Number(r.mes))))
    .map((r: any) => ({
    mes: r.mes,
    ano: r.ano,
    anuncios: Number(r.anuncios || 0),
    produtos: Number(r.produtos || 0),
    ultimaAtividade: r.ultima_atividade ? new Date(r.ultima_atividade).toISOString() : null,
    importedAt: new Date(r.imported_at).toISOString(),
  }));
}


// ============ HUB Analytics - Decil de Produtos e Anúncios ============

export interface HubDecilParams {
  dataContratoInicio?: string; // YYYY-MM-DD
  dataContratoFim?: string; // YYYY-MM-DD
}

export async function getHubDecilAnalytics(params: HubDecilParams) {
  const db = await getDb();
  if (!db) return { produtos: [], anuncios: [] };
  const releasedKeys = await getReleasedCompetenceKeys();
  const releasedListSql = Array.from(releasedKeys).map((key) => `'${key}'`).join(",") || "'__none__'";

  // Build the date filter for contrato pai
  let dateFilter = '';
  if (params.dataContratoInicio && params.dataContratoFim) {
    dateFilter = `
      AND EXISTS (
        SELECT 1 FROM contratos ct
        JOIN planos p ON p.codigo_produto = ct.codigo_produto AND p.contrato_pai = 1
        JOIN organizacoes o2 ON o2.codigo_t = ct.codigo_t AND o2.tenant_id = tuh.tenant_id
        WHERE ct.data_assinatura_item >= '${params.dataContratoInicio}'
        AND ct.data_assinatura_item <= '${params.dataContratoFim}'
      )
    `;
  } else if (params.dataContratoInicio) {
    dateFilter = `
      AND EXISTS (
        SELECT 1 FROM contratos ct
        JOIN planos p ON p.codigo_produto = ct.codigo_produto AND p.contrato_pai = 1
        JOIN organizacoes o2 ON o2.codigo_t = ct.codigo_t AND o2.tenant_id = tuh.tenant_id
        WHERE ct.data_assinatura_item >= '${params.dataContratoInicio}'
      )
    `;
  } else if (params.dataContratoFim) {
    dateFilter = `
      AND EXISTS (
        SELECT 1 FROM contratos ct
        JOIN planos p ON p.codigo_produto = ct.codigo_produto AND p.contrato_pai = 1
        JOIN organizacoes o2 ON o2.codigo_t = ct.codigo_t AND o2.tenant_id = tuh.tenant_id
        WHERE ct.data_assinatura_item <= '${params.dataContratoFim}'
      )
    `;
  }

  // Get latest usage per tenant (most recent month/year)
  const baseQuery = `
    SELECT tuh.tenant_id, tuh.produtos, tuh.anuncios
    FROM tenant_usage_history tuh
    INNER JOIN (
      SELECT tenant_id, MAX(CONCAT(LPAD(ano, 4, '0'), LPAD(mes, 2, '0'))) as max_period
      FROM tenant_usage_history
      WHERE CONCAT(ano, '-', LPAD(mes, 2, '0')) IN (${releasedListSql})
      GROUP BY tenant_id
    ) latest ON latest.tenant_id = tuh.tenant_id
      AND CONCAT(LPAD(tuh.ano, 4, '0'), LPAD(tuh.mes, 2, '0')) = latest.max_period
    WHERE tuh.tenant_id NOT IN (SELECT CAST(tenant_id AS UNSIGNED) FROM test_tenants)
    AND CONCAT(tuh.ano, '-', LPAD(tuh.mes, 2, '0')) IN (${releasedListSql})
    ${dateFilter}
  `;

  const [rows] = await db.execute(sql.raw(baseQuery)) as any;

  // Calculate deciles for produtos
  const produtosValues = rows.map((r: any) => Number(r.produtos || 0)).sort((a: number, b: number) => a - b);
  const anunciosValues = rows.map((r: any) => Number(r.anuncios || 0)).sort((a: number, b: number) => a - b);

  const totalClientes = rows.length;

  // Create decil ranges for produtos
  const produtosDecil = buildDecilTable(produtosValues, totalClientes);
  const anunciosDecil = buildDecilTable(anunciosValues, totalClientes);

  return { produtos: produtosDecil, anuncios: anunciosDecil, totalClientes };
}

function buildDecilTable(values: number[], total: number) {
  if (total === 0) return [];

  // Define ranges based on data distribution
  const max = values[values.length - 1] || 0;
  const min = values[0] || 0;

  // Create 10 faixas (decis)
  let ranges: { min: number; max: number; label: string }[] = [];

  if (max <= 10) {
    // Small numbers: use individual ranges
    for (let i = 0; i <= Math.min(max, 9); i++) {
      ranges.push({ min: i, max: i, label: String(i) });
    }
    if (max > 9) {
      ranges.push({ min: 10, max: max, label: `10+` });
    }
  } else {
    // Use percentile-based ranges (deciles)
    const percentiles: number[] = [];
    for (let i = 0; i <= 10; i++) {
      const idx = Math.min(Math.floor((i / 10) * total), total - 1);
      percentiles.push(values[idx]);
    }

    // Deduplicate and create ranges
    const uniqueBreaks: number[] = [...new Set(percentiles)].sort((a, b) => a - b);
    
    if (uniqueBreaks.length <= 2) {
      // All same value basically
      ranges.push({ min: min, max: max, label: `${min} - ${max}` });
    } else {
      for (let i = 0; i < uniqueBreaks.length - 1; i++) {
        const rMin = uniqueBreaks[i];
        const rMax = i === uniqueBreaks.length - 2 ? uniqueBreaks[i + 1] : uniqueBreaks[i + 1] - 1;
        if (rMin === rMax) {
          ranges.push({ min: rMin, max: rMax, label: String(rMin) });
        } else {
          ranges.push({ min: rMin, max: rMax, label: `${rMin} - ${rMax}` });
        }
      }
    }
  }

  // Count clients in each range
  const result = ranges.map(range => {
    const count = values.filter(v => v >= range.min && v <= range.max).length;
    return {
      faixa: range.label,
      clientes: count,
      percentual: total > 0 ? ((count / total) * 100).toFixed(1) : '0.0',
    };
  }).filter(r => r.clientes > 0);

  return result;
}

// ===== Pedidos por Plataforma (drill-down) =====
export async function getPedidosByPlataforma(tenantId: number, mes: string, ano: number) {
  const db = await getDb();
  if (!db) return [];
  // Convert mes (Jan/Fev/Mar...) + ano to YYYY-MM format
  const mesMap: Record<string, string> = {
    'Jan': '01', 'Fev': '02', 'Mar': '03', 'Abr': '04', 'Mai': '05', 'Jun': '06',
    'Jul': '07', 'Ago': '08', 'Set': '09', 'Out': '10', 'Nov': '11', 'Dez': '12'
  };
  const mesNum = mesMap[mes] || '01';
  const mesAno = `${ano}-${mesNum}`;
  const result = await db.execute(sql`
    SELECT plataforma_label, is_fulfillment, SUM(pedidos) as quantidade
    FROM vendas_diarias
    WHERE tenant_id = ${tenantId} AND DATE_FORMAT(dia, '%Y-%m') = ${mesAno} AND pedidos > 0
    GROUP BY plataforma_label, is_fulfillment
    ORDER BY quantidade DESC
  `);
  return ((result as any)[0] || []).map((r: any) => ({
    plataforma: r.plataforma_label || '',
    isFulfillment: Boolean(r.is_fulfillment),
    plataformaLabel: r.plataforma_label || '',
    quantidade: Number(r.quantidade || 0),
  }));
}
export async function getGmvByPlataforma(tenantId: number, mes: string, ano: number) {
  const db = await getDb();
  if (!db) return [];
  const mesMap2: Record<string, string> = {
    'Jan': '01', 'Fev': '02', 'Mar': '03', 'Abr': '04', 'Mai': '05', 'Jun': '06',
    'Jul': '07', 'Ago': '08', 'Set': '09', 'Out': '10', 'Nov': '11', 'Dez': '12'
  };
  const mesNum2 = mesMap2[mes] || '01';
  const mesAno2 = `${ano}-${mesNum2}`;
  const result = await db.execute(sql`
    SELECT plataforma_label, is_fulfillment, SUM(gmv_total_rateado) as valor
    FROM vendas_diarias
    WHERE tenant_id = ${tenantId} AND DATE_FORMAT(dia, '%Y-%m') = ${mesAno2} AND gmv_total_rateado > 0
    GROUP BY plataforma_label, is_fulfillment
    ORDER BY valor DESC
  `);
  return ((result as any)[0] || []).map((r: any) => ({
    plataforma: r.plataforma_label || '',
    isFulfillment: Boolean(r.is_fulfillment),
    plataformaLabel: r.plataforma_label || '',
    valor: Number(r.valor || 0),
  }));
}
// ========== ANALYTICS HUB - GRÁFICOS POR CANAL ==========
/**
 * GMV total por canal (agregado sem separação fulfillment/coleta)
 * Usa vendas_diarias
 */
export async function getGmvTotalByCanal() {
  const db = await getDb();
  if (!db) return [];
  const mesAnoCanal = (await getLatestReleasedCompetence())?.key;
  if (!mesAnoCanal) return [];
  const [yC, mC] = mesAnoCanal.split('-');
  const mesNamesCanal = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  const periodoLabel = `${mesNamesCanal[parseInt(mC) - 1]}/${yC}`;
  const result = await db.execute(sql`
    SELECT plataforma AS canal, SUM(gmv_total_rateado) AS gmv_total
    FROM vendas_diarias
    WHERE DATE_FORMAT(dia, '%Y-%m') = ${mesAnoCanal} AND plataforma != ''
    GROUP BY plataforma
    ORDER BY gmv_total DESC
  `);
  return {
    periodo: periodoLabel,
    data: ((result as any)[0] || []).map((r: any) => ({
      canal: r.canal || '',
      gmvTotal: Number(r.gmv_total || 0),
    })),
  };
}
/**
 * GMV por canal ao longo do tempo (mensal)
 * Usa vendas_diarias
 */
export async function getGmvByCanalTimeline() {
  const db = await getDb();
  if (!db) return [];
  const releasedKeys = await getReleasedCompetenceKeys();
  const result = await db.execute(sql`
    SELECT plataforma AS canal, DATE_FORMAT(dia, '%Y-%m') as mes_ano, SUM(gmv_total_rateado) AS gmv
    FROM vendas_diarias
    WHERE plataforma != '' AND gmv_total_rateado > 0
    GROUP BY plataforma, DATE_FORMAT(dia, '%Y-%m')
    ORDER BY mes_ano, plataforma
  `);
  const mesNamesTimeline = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  return ((result as any)[0] || []).filter((r: any) => releasedKeys.has(String(r.mes_ano || ""))).map((r: any) => {
    const [y, m] = (r.mes_ano || '').split('-');
    return {
      canal: r.canal || '',
      mes: mesNamesTimeline[parseInt(m) - 1] || m,
      ano: parseInt(y) || 0,
      gmv: Number(r.gmv || 0),
    };
  });
}
/**
 * % de clientes ativos que vendem em cada canal
 * Usa vendas_diarias
 */
export async function getClientesAtivosByCanal() {
  const db = await getDb();
  if (!db) return { periodo: '', totalAtivos: 0, data: [] };
  const excecoesSetCanal = await getExcecoesCompetenciaSet();
  const competEfetivaCanal = buildCompetenciaEfetivaSQL(excecoesSetCanal);
  const latestReleased = await getLatestReleasedCompetence();
  if (!latestReleased) return { periodo: '', totalAtivos: 0, data: [] };
  const vdMesAno = latestReleased.key;
  const [yVd, mVd] = vdMesAno.split('-');
  const mesNamesCA = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  const periodoCA = `${mesNamesCA[parseInt(mVd) - 1]}/${yVd}`;
  const latestCompetCanal = latestReleased.compet;
  const totalAtivosResult = await db.execute(sql.raw(`
    SELECT COUNT(DISTINCT active_tenants.tenant_id) AS total FROM (
      SELECT DISTINCT tuh.tenant_id
      FROM tenant_usage_history tuh
      WHERE tuh.ultima_atividade >= (
        SELECT DATE_SUB(MAX(tuh2.ultima_atividade), INTERVAL 30 DAY)
        FROM tenant_usage_history tuh2
      )
      AND tuh.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
      UNION
      SELECT DISTINCT o.tenant_id
      FROM organizacoes o
      JOIN totvs_faturamento tf ON tf.cliente_fatu = o.codigo_t
      JOIN planos p ON p.codigo_produto = tf.produto AND p.contrato_pai = 1
      WHERE o.tenant_id IS NOT NULL
      AND (${competEfetivaCanal}) = '${latestCompetCanal}'
      AND CAST(tf.val_total AS DECIMAL(14,2)) > 0
      AND ${buildDuplicateExclusionSQL('tf')}
      AND o.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
      UNION
      SELECT DISTINCT o.tenant_id
      FROM organizacoes o
      JOIN contratos ct ON ct.codigo_t = o.codigo_t AND ct.status_contrato = 'ATIVO'
      JOIN planos p ON p.codigo_produto = ct.codigo_produto AND p.contrato_pai = 1
      WHERE o.tenant_id IS NOT NULL
      AND o.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
    ) active_tenants
  `));
  const totalAtivos = Number((totalAtivosResult as any)[0]?.[0]?.total || 0);
  if (totalAtivos === 0) return { periodo: periodoCA, totalAtivos: 0, data: [] };
  // Clientes ativos por canal no último mês de vendas
  const result = await db.execute(sql`
    SELECT plataforma AS canal, COUNT(DISTINCT tenant_id) AS clientes
    FROM vendas_diarias
    WHERE DATE_FORMAT(dia, '%Y-%m') = ${vdMesAno} AND pedidos > 0 AND plataforma != ''
    AND tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
    GROUP BY plataforma
    ORDER BY clientes DESC
  `);
  return {
    periodo: periodoCA,
    totalAtivos,
    data: ((result as any)[0] || []).map((r: any) => ({
      canal: r.canal || '',
      clientes: Number(r.clientes || 0),
      percentual: totalAtivos > 0 ? Number(((Number(r.clientes || 0) / totalAtivos) * 100).toFixed(1)) : 0,
    })),
  };
}

/**
 * Clientes ativos Hub por mês (a partir de Jan/2026)
 * Definição padronizada de "ativo no mês M":
 * - Pedidos no mês M (vendas_diarias)
 * - OU faturamento no mês M ou meses subsequentes (totvs_faturamento com plano vinculado)
 * - OU contrato pai ativo no mês M (data_assinatura_item <= fim do mês M e status ativo ou cancelado após o mês M)
 * Considera apenas clientes do produto Hub (tenants com organizacao vinculada)
 * Retorna: [{ mes: string, ano: number, ativos: number }]
 */
export async function getClientesAtivosHubPorMes() {
  const db = await getDb();
  if (!db) return [];
  const releasedKeys = await getReleasedCompetenceKeys();

  // Competência efetiva para faturamento
  const excecoesSetMes = await getExcecoesCompetenciaSet();
  const competEfetivaMes = buildCompetenciaEfetivaSQL(excecoesSetMes);

  const meses = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  const periods = Array.from(releasedKeys)
    .filter((key) => key >= COMPETENCIA_START_KEY)
    .sort()
    .map((key) => {
      const [ano, mesNum] = key.split("-").map(Number);
      return { mes: meses[mesNum - 1], ano, mesNum };
    });

  if (periods.length === 0) return [];

  // Para cada mês, contar tenants ativos distintos usando os 3 critérios
  const results: { mes: string; ano: number; ativos: number }[] = [];

  for (const period of periods) {
    const { mes, ano, mesNum } = period;
    const startOfMonth = `${ano}-${String(mesNum).padStart(2, '0')}-01`;
    const endOfMonth = mesNum === 12 
      ? `${ano + 1}-01-01` 
      : `${ano}-${String(mesNum + 1).padStart(2, '0')}-01`;

    // Competência no formato MM/YYYY
    const competMes = `${String(mesNum).padStart(2, '0')}/${ano}`;

    const countResult = await db.execute(sql.raw(`
      SELECT COUNT(*) as total FROM (
        -- Critério 1: Teve pedidos no mês (vendas_diarias)
        SELECT DISTINCT vd.tenant_id
        FROM vendas_diarias vd
        WHERE DATE_FORMAT(vd.dia, '%Y-%m') = '${ano}-${String(mesNum).padStart(2, '0')}' AND vd.pedidos > 0
        AND vd.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
        UNION
        -- Critério 2: Teve faturamento de contrato pai no mês OU em meses subsequentes (competência efetiva)
        -- Validação: só conta se já tinha faturamento anterior OU contrato pai assinado antes do mês
        SELECT DISTINCT o.tenant_id
        FROM organizacoes o
        JOIN totvs_faturamento tf ON tf.cliente_fatu = o.codigo_t
        JOIN planos p ON p.codigo_produto = tf.produto AND p.contrato_pai = 1
        WHERE o.tenant_id IS NOT NULL
        AND CAST(tf.val_total AS DECIMAL(14,2)) > 0
        AND ${buildDuplicateExclusionSQL('tf')}
        AND (
          (${competEfetivaMes}) = '${competMes}'
          OR ((${competEfetivaMes}) != '' AND CONCAT(SUBSTRING((${competEfetivaMes}), 4, 4), SUBSTRING((${competEfetivaMes}), 1, 2)) >= '${ano}${String(mesNum).padStart(2, '0')}')
        )
        AND (
          -- Já teve faturamento de contrato pai em mês <= referência
          EXISTS (
            SELECT 1 FROM totvs_faturamento tf2
            JOIN planos p2 ON p2.codigo_produto = tf2.produto AND p2.contrato_pai = 1
            WHERE tf2.cliente_fatu = o.codigo_t
            AND CAST(tf2.val_total AS DECIMAL(14,2)) > 0
            AND CONCAT(SUBSTRING((${competEfetivaMes.replace(/tf\./g, 'tf2.')}), 4, 4), SUBSTRING((${competEfetivaMes.replace(/tf\./g, 'tf2.')}), 1, 2)) <= '${ano}${String(mesNum).padStart(2, '0')}'
          )
          OR
          -- OU contrato pai com data_assinatura_item anterior ao mês de referência
          EXISTS (
            SELECT 1 FROM contratos ct2
            JOIN planos p3 ON p3.codigo_produto = ct2.codigo_produto AND p3.contrato_pai = 1
            WHERE ct2.codigo_t = o.codigo_t
            AND ct2.data_assinatura_item < '${endOfMonth}'
          )
        )
        AND o.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
        UNION
        -- Critério 3: Contrato pai ativo no mês (assinado antes do fim do mês e ativo ou cancelado após o mês)
        SELECT DISTINCT o.tenant_id
        FROM organizacoes o
        JOIN contratos ct ON ct.codigo_t = o.codigo_t
        JOIN planos p ON p.codigo_produto = ct.codigo_produto AND p.contrato_pai = 1
        WHERE o.tenant_id IS NOT NULL
        AND ct.data_assinatura_item < '${endOfMonth}'
        AND (ct.status_contrato = 'ATIVO' OR (ct.status_contrato != 'ATIVO' AND ct.data_situacao >= '${startOfMonth}'))
        AND o.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
      ) active_tenants
    `));

    const total = Number((countResult as any)[0]?.[0]?.total || 0);
    results.push({ mes, ano, ativos: total });
  }

  return results;
}

/**
 * Variação de organizações ativas Hub entre dois meses consecutivos.
 * Retorna a lista de tenants que entraram (novos) e que saíram (churns).
 * Usa os mesmos 3 critérios de "ativo no mês" do gráfico de ativos por mês.
 */
export async function getVariacaoAtivosHubMensal(mesRef: string, anoRef: number) {
  const db = await getDb();
  if (!db) return { entraram: [], sairam: [] };

  const excecoesSet = await getExcecoesCompetenciaSet();
  const competEfetiva = buildCompetenciaEfetivaSQL(excecoesSet);

  const meses = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  const mesIdx = meses.indexOf(mesRef);
  if (mesIdx < 0) return { entraram: [], sairam: [] };

  const mesNum = mesIdx + 1;

  // Mês anterior
  let mesAntNum: number, anoAnt: number;
  if (mesNum === 1) {
    mesAntNum = 12;
    anoAnt = anoRef - 1;
  } else {
    mesAntNum = mesNum - 1;
    anoAnt = anoRef;
  }
  const mesAntNome = meses[mesAntNum - 1];

  // Helper para gerar a query de tenants ativos em um mês
  function buildActiveTenantQuery(mes: string, ano: number, mNum: number): string {
    const startOfMonth = `${ano}-${String(mNum).padStart(2, '0')}-01`;
    const endOfMonth = mNum === 12
      ? `${ano + 1}-01-01`
      : `${ano}-${String(mNum + 1).padStart(2, '0')}-01`;
    const competMes = `${String(mNum).padStart(2, '0')}/${ano}`;
    const anoMes = `${ano}${String(mNum).padStart(2, '0')}`;
    const competEfetivaTf2 = competEfetiva.replace(/tf\./g, 'tf2.');

    return `
      SELECT DISTINCT active_t.tenant_id FROM (
        -- Critério 1: Pedidos no mês (vendas_diarias)
        SELECT DISTINCT vd.tenant_id
        FROM vendas_diarias vd
        WHERE DATE_FORMAT(vd.dia, '%Y-%m') = '${ano}-${String(mNum).padStart(2, '0')}' AND vd.pedidos > 0
        AND vd.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
        UNION
        -- Critério 2: Faturamento contrato pai >= mês (com validação)
        SELECT DISTINCT o.tenant_id
        FROM organizacoes o
        JOIN totvs_faturamento tf ON tf.cliente_fatu = o.codigo_t
        JOIN planos p ON p.codigo_produto = tf.produto AND p.contrato_pai = 1
        WHERE o.tenant_id IS NOT NULL
        AND CAST(tf.val_total AS DECIMAL(14,2)) > 0
        AND ${buildDuplicateExclusionSQL('tf')}
        AND (
          (${competEfetiva}) = '${competMes}'
          OR ((${competEfetiva}) != '' AND CONCAT(SUBSTRING((${competEfetiva}), 4, 4), SUBSTRING((${competEfetiva}), 1, 2)) >= '${anoMes}')
        )
        AND (
          EXISTS (
            SELECT 1 FROM totvs_faturamento tf2
            JOIN planos p2 ON p2.codigo_produto = tf2.produto AND p2.contrato_pai = 1
            WHERE tf2.cliente_fatu = o.codigo_t
            AND CAST(tf2.val_total AS DECIMAL(14,2)) > 0
            AND CONCAT(SUBSTRING((${competEfetivaTf2}), 4, 4), SUBSTRING((${competEfetivaTf2}), 1, 2)) <= '${anoMes}'
          )
          OR
          EXISTS (
            SELECT 1 FROM contratos ct2
            JOIN planos p3 ON p3.codigo_produto = ct2.codigo_produto AND p3.contrato_pai = 1
            WHERE ct2.codigo_t = o.codigo_t
            AND ct2.data_assinatura_item < '${endOfMonth}'
          )
        )
        AND o.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
        UNION
        -- Critério 3: Contrato pai ativo no mês
        SELECT DISTINCT o.tenant_id
        FROM organizacoes o
        JOIN contratos ct ON ct.codigo_t = o.codigo_t
        JOIN planos p ON p.codigo_produto = ct.codigo_produto AND p.contrato_pai = 1
        WHERE o.tenant_id IS NOT NULL
        AND ct.data_assinatura_item < '${endOfMonth}'
        AND (ct.status_contrato = 'ATIVO' OR (ct.status_contrato != 'ATIVO' AND ct.data_situacao >= '${startOfMonth}'))
        AND o.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
      ) active_t
    `;
  }

  const queryMesAtual = buildActiveTenantQuery(mesRef, anoRef, mesNum);
  const queryMesAnterior = buildActiveTenantQuery(mesAntNome, anoAnt, mesAntNum);

  // Entraram: ativos no mês atual que NÃO estavam no mês anterior
  const entraramResult = await db.execute(sql.raw(`
    SELECT tenant_id FROM (${queryMesAtual}) atual
    WHERE tenant_id NOT IN (SELECT tenant_id FROM (${queryMesAnterior}) anterior)
  `));
  const entraramIds = ((entraramResult as any)[0] || []).map((r: any) => String(r.tenant_id));

  // Saíram: ativos no mês anterior que NÃO estão no mês atual
  const sairamResult = await db.execute(sql.raw(`
    SELECT tenant_id FROM (${queryMesAnterior}) anterior
    WHERE tenant_id NOT IN (SELECT tenant_id FROM (${queryMesAtual}) atual)
  `));
  const sairamIds = ((sairamResult as any)[0] || []).map((r: any) => String(r.tenant_id));

  // Buscar dados das organizações para enriquecer
  async function enrichTenants(tenantIds: string[]) {
    if (tenantIds.length === 0) return [];
    const placeholders = tenantIds.map(id => `'${id}'`).join(',');
    const orgResult = await db!.execute(sql.raw(`
      SELECT 
        o.tenant_id,
        o.organizacao as nome_organizacao,
        GROUP_CONCAT(DISTINCT o.codigo_t) as codigos_t,
        GROUP_CONCAT(DISTINCT c.nome SEPARATOR ' | ') as nomes_clientes
      FROM organizacoes o
      LEFT JOIN clientes c ON c.codigo_t = o.codigo_t
      WHERE o.tenant_id IN (${placeholders})
      GROUP BY o.tenant_id, o.organizacao
    `));
    const orgMap = new Map<string, { nome_organizacao: string; codigos_t: string; nomes_clientes: string }>();
    for (const r of (orgResult as any)[0] || []) {
      orgMap.set(String(r.tenant_id), {
        nome_organizacao: r.nome_organizacao || '',
        codigos_t: r.codigos_t || '',
        nomes_clientes: r.nomes_clientes || '',
      });
    }
    return tenantIds.map(tid => ({
      tenant_id: tid,
      nome_organizacao: orgMap.get(tid)?.nome_organizacao || `Tenant ${tid}`,
      codigos_t: orgMap.get(tid)?.codigos_t || '',
      nomes_clientes: orgMap.get(tid)?.nomes_clientes || '',
    }));
  }

  const entraram = await enrichTenants(entraramIds);
  const sairam = await enrichTenants(sairamIds);

  return {
    mesAtual: `${mesRef}/${anoRef}`,
    mesAnterior: `${mesAntNome}/${anoAnt}`,
    entraram,
    sairam,
  };
}

// ==================== STATUS DE ATUALIZAÇÃO ====================

/**
 * Retorna contagem de indicadores de dados pendentes de atualização.
 */
export async function getStatusAtualizacaoCounts() {
  const db = await getDb();
  if (!db) return { tenantsSemOrganizacao: 0 };
  // Tenant IDs que existem em vendas_diarias ou tenant_usage_history mas NÃO têm organização cadastrada
  // Tenant IDs que existem em vendas_diarias ou tenant_usage_history mas NÃO têm organização cadastrada
  const [result] = await db.execute(sql.raw(`
    SELECT COUNT(DISTINCT t.tenant_id) as total
    FROM (
      SELECT DISTINCT tenant_id FROM vendas_diarias
      UNION
      SELECT DISTINCT tenant_id FROM tenant_usage_history
    ) t
    LEFT JOIN organizacoes o ON o.tenant_id = t.tenant_id
    WHERE o.tenant_id IS NULL
    AND t.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
  `));
  const tenantsSemOrganizacao = Number((result as any)[0]?.total || 0);

  // Clientes com contrato/faturamento/receita Hub que não estão associados a organização
  const [resultHub] = await db.execute(sql.raw(`
    SELECT COUNT(DISTINCT c.codigo_t) as total
    FROM clientes c
    LEFT JOIN organizacoes o ON c.codigo_t = o.codigo_t
    INNER JOIN (
      SELECT DISTINCT ct.codigo_t FROM contratos ct
      JOIN planos p ON ct.codigo_produto = p.codigo_produto WHERE p.produto = 'HUB'
      UNION
      SELECT DISTINCT tf.cliente_fatu FROM totvs_faturamento tf
      JOIN planos p ON tf.produto = p.codigo_produto WHERE p.produto = 'HUB'
      UNION
      SELECT DISTINCT rc.codigo_t FROM receita_contabil rc
    ) src ON c.codigo_t = src.codigo_t
    WHERE o.id IS NULL
  `));
  const clientesHubSemOrganizacao = Number((resultHub as any)[0]?.total || 0);

  // Produtos não cadastrados (Lexos/mkpt)
  const [resultProdutos] = await db.execute(sql.raw(`
    SELECT COUNT(DISTINCT codigo_produto) as total
    FROM (
      SELECT ct.codigo_produto
      FROM contratos ct
      WHERE ct.codigo_produto IS NOT NULL AND ct.codigo_produto != ''
      AND NOT EXISTS (SELECT 1 FROM planos p WHERE p.codigo_produto = ct.codigo_produto)
      AND (LOWER(ct.descricao_produto) LIKE '%lexos%' OR LOWER(ct.descricao_produto) LIKE '%mkpt%')
      UNION ALL
      SELECT tf.produto as codigo_produto
      FROM totvs_faturamento tf
      WHERE tf.produto IS NOT NULL AND tf.produto != ''
      AND NOT EXISTS (SELECT 1 FROM planos p WHERE p.codigo_produto = tf.produto)
      AND (LOWER(tf.descpro) LIKE '%lexos%' OR LOWER(tf.descpro) LIKE '%mkpt%')
    ) combined
  `));
  const produtosNaoCadastradosLexosMkpt = Number((resultProdutos as any)[0]?.total || 0);

  // Clientes com contrato/faturamento ERP que não estão associados a organização
  const [resultErp] = await db.execute(sql.raw(`
    SELECT COUNT(DISTINCT c.codigo_t) as total
    FROM clientes c
    LEFT JOIN organizacoes o ON c.codigo_t = o.codigo_t
    INNER JOIN (
      SELECT DISTINCT ct.codigo_t FROM contratos ct
      JOIN planos p ON ct.codigo_produto = p.codigo_produto WHERE p.produto = 'ERP'
      UNION
      SELECT DISTINCT tf.cliente_fatu FROM totvs_faturamento tf
      JOIN planos p ON tf.produto = p.codigo_produto WHERE p.produto = 'ERP'
    ) src ON c.codigo_t = src.codigo_t
    WHERE o.id IS NULL
  `));
  const clientesErpSemOrganizacao = Number((resultErp as any)[0]?.total || 0);

  return { tenantsSemOrganizacao, clientesHubSemOrganizacao, clientesErpSemOrganizacao, produtosNaoCadastradosLexosMkpt };
}

/**
 * Retorna lista detalhada de tenant_ids que existem em pedidos/GMV/anúncios
 * mas não têm organização cadastrada.
 */
export async function getTenantsSemOrganizacao() {
  const db = await getDb();
  if (!db) return [];
  const [result] = await db.execute(sql.raw(`
    SELECT 
      t.tenant_id,
      MAX(CASE WHEN t.fonte = 'vendas' THEN 1 ELSE 0 END) as tem_pedidos,
      MAX(CASE WHEN t.fonte = 'vendas' THEN 1 ELSE 0 END) as tem_gmv,
      MAX(CASE WHEN t.fonte = 'tenant_usage_history' THEN 1 ELSE 0 END) as tem_usage,
      MAX(t.ultimo_registro) as ultimo_registro
    FROM (
      SELECT tenant_id, 'vendas' as fonte, MAX(DATE_FORMAT(dia, '%Y-%m-01')) as ultimo_registro
      FROM vendas_diarias
      GROUP BY tenant_id
      UNION ALL
      SELECT tenant_id, 'tenant_usage_history' as fonte, MAX(CONCAT(ano, '-', LPAD(mes, 2, '0'), '-01')) as ultimo_registro
      FROM tenant_usage_history
      GROUP BY tenant_id
    ) t
    LEFT JOIN organizacoes o ON o.tenant_id = t.tenant_id
    WHERE o.tenant_id IS NULL
    AND t.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
    GROUP BY t.tenant_id
    ORDER BY ultimo_registro DESC
  `));

  return ((result as any) || []).map((r: any) => ({
    tenant_id: Number(r.tenant_id),
    tem_pedidos: Number(r.tem_pedidos) === 1,
    tem_gmv: Number(r.tem_gmv) === 1,
    tem_usage: Number(r.tem_usage) === 1,
    ultimo_registro: r.ultimo_registro || '',
  }));
}

/**
 * Retorna a data da última importação/atualização de cada tipo de dado.
 */
export async function getUltimasImportacoes() {
  const db = await getDb();
  if (!db) return [];

  const [result] = await db.execute(sql.raw(`
    SELECT 'Clientes' as tipo, MAX(updated_at) as ultima_atualizacao, COUNT(*) as total_registros, NULL as ultimo_mes FROM clientes
    UNION ALL
    SELECT 'Organizações' as tipo, MAX(updated_at) as ultima_atualizacao, COUNT(*) as total_registros, NULL as ultimo_mes FROM organizacoes
    UNION ALL
    SELECT 'Contratos' as tipo, MAX(updated_at) as ultima_atualizacao, COUNT(*) as total_registros, NULL as ultimo_mes FROM contratos
    UNION ALL
    SELECT 'Planos (Tipo Contrato)' as tipo, MAX(updated_at) as ultima_atualizacao, COUNT(*) as total_registros, NULL as ultimo_mes FROM planos
    UNION ALL
    SELECT 'Vendas Diárias' as tipo, MAX(created_at) as ultima_atualizacao, COUNT(*) as total_registros,
      (SELECT DATE_FORMAT(MAX(dia), '%m/%Y') FROM vendas_diarias) as ultimo_mes
    FROM vendas_diarias
    UNION ALL
    SELECT 'Anúncios/Produtos (Usage)' as tipo, MAX(updated_at) as ultima_atualizacao, COUNT(*) as total_registros,
      (SELECT CONCAT(LPAD(mes, 2, '0'), '/', ano) FROM tenant_usage_history ORDER BY ano DESC, mes DESC LIMIT 1) as ultimo_mes
    FROM tenant_usage_history
    UNION ALL
    SELECT 'Faturamento TOTVS' as tipo, MAX(updated_at) as ultima_atualizacao, COUNT(*) as total_registros,
      (SELECT compet FROM totvs_faturamento ORDER BY STR_TO_DATE(CONCAT('01/', compet), '%d/%m/%Y') DESC LIMIT 1) as ultimo_mes
    FROM totvs_faturamento
    UNION ALL
    SELECT 'Receita Contábil' as tipo, MAX(updated_at) as ultima_atualizacao, COUNT(*) as total_registros,
      (SELECT CONCAT(mes, '/', ano) FROM receita_contabil ORDER BY ano DESC, FIELD(mes,'JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ') DESC LIMIT 1) as ultimo_mes
    FROM receita_contabil
    UNION ALL
    SELECT 'Integrações ERP' as tipo, MAX(updated_at) as ultima_atualizacao, COUNT(*) as total_registros, NULL as ultimo_mes FROM erp_integracoes
  `));

  return ((result as any) || []).map((r: any) => ({
    tipo: r.tipo as string,
    ultima_atualizacao: r.ultima_atualizacao ? new Date(r.ultima_atualizacao).toISOString() : null,
    total_registros: Number(r.total_registros || 0),
    ultimo_mes: r.ultimo_mes || null,
  }));
}

/**
 * Retorna clientes que têm contrato/faturamento/receita do produto Hub mas não estão associados a organização.
 */
export async function getClientesHubSemOrganizacao() {
  const db = await getDb();
  if (!db) return [];

  const [result] = await db.execute(sql.raw(`
    SELECT 
      c.codigo_t,
      c.nome,
      c.nome_fantasia,
      c.cnpj,
      MAX(CASE WHEN src.fonte = 'contrato' THEN 1 ELSE 0 END) as tem_contrato_hub,
      MAX(CASE WHEN src.fonte = 'faturamento' THEN 1 ELSE 0 END) as tem_faturamento_hub,
      MAX(CASE WHEN src.fonte = 'receita' THEN 1 ELSE 0 END) as tem_receita_hub
    FROM clientes c
    LEFT JOIN organizacoes o ON c.codigo_t = o.codigo_t
    INNER JOIN (
      SELECT DISTINCT ct.codigo_t, 'contrato' as fonte
      FROM contratos ct
      JOIN planos p ON ct.codigo_produto = p.codigo_produto
      WHERE p.produto = 'HUB'
      UNION ALL
      SELECT DISTINCT tf.cliente_fatu as codigo_t, 'faturamento' as fonte
      FROM totvs_faturamento tf
      JOIN planos p ON tf.produto = p.codigo_produto
      WHERE p.produto = 'HUB'
      UNION ALL
      SELECT DISTINCT rc.codigo_t, 'receita' as fonte
      FROM receita_contabil rc
    ) src ON c.codigo_t = src.codigo_t
    WHERE o.id IS NULL
    GROUP BY c.codigo_t, c.nome, c.nome_fantasia, c.cnpj
    ORDER BY c.nome
  `));

  return ((result as any) || []).map((r: any) => ({
    codigo_t: r.codigo_t as string,
    nome: (r.nome || r.nome_fantasia || r.codigo_t) as string,
    nome_fantasia: r.nome_fantasia as string | null,
    cnpj: (r.cnpj || null) as string | null,
    tem_contrato_hub: Number(r.tem_contrato_hub) === 1,
    tem_faturamento_hub: Number(r.tem_faturamento_hub) === 1,
    tem_receita_hub: Number(r.tem_receita_hub) === 1,
  }));
}

/**
 * Retorna lista detalhada de clientes com produto ERP (contrato ou faturamento)
 * que não têm organização vinculada.
 */
export async function getClientesErpSemOrganizacao() {
  const db = await getDb();
  if (!db) return [];

  const [result] = await db.execute(sql.raw(`
    SELECT 
      c.codigo_t,
      c.nome,
      c.nome_fantasia,
      c.cnpj,
      MAX(CASE WHEN src.fonte = 'contrato' THEN 1 ELSE 0 END) as tem_contrato_erp,
      MAX(CASE WHEN src.fonte = 'faturamento' THEN 1 ELSE 0 END) as tem_faturamento_erp
    FROM clientes c
    LEFT JOIN organizacoes o ON c.codigo_t = o.codigo_t
    INNER JOIN (
      SELECT DISTINCT ct.codigo_t, 'contrato' as fonte
      FROM contratos ct
      JOIN planos p ON ct.codigo_produto = p.codigo_produto
      WHERE p.produto = 'ERP'
      UNION ALL
      SELECT DISTINCT tf.cliente_fatu as codigo_t, 'faturamento' as fonte
      FROM totvs_faturamento tf
      JOIN planos p ON tf.produto = p.codigo_produto
      WHERE p.produto = 'ERP'
    ) src ON c.codigo_t = src.codigo_t
    WHERE o.id IS NULL
    GROUP BY c.codigo_t, c.nome, c.nome_fantasia, c.cnpj
    ORDER BY c.nome
  `));

  return ((result as any) || []).map((r: any) => ({
    codigo_t: r.codigo_t as string,
    nome: (r.nome || r.nome_fantasia || r.codigo_t) as string,
    nome_fantasia: r.nome_fantasia as string | null,
    cnpj: (r.cnpj || null) as string | null,
    tem_contrato_erp: Number(r.tem_contrato_erp) === 1,
    tem_faturamento_erp: Number(r.tem_faturamento_erp) === 1,
  }));
}

/**
 * Retorna produtos não cadastrados na tabela de planos que contêm "Lexos" ou "mkpt" na descrição.
 * Busca em contratos e faturamento.
 */
export async function getProdutosNaoCadastradosLexosMkpt() {
  const db = await getDb();
  if (!db) return [];

  const [result] = await db.execute(sql.raw(`
    SELECT codigo_produto, MAX(descricao) as descricao, GROUP_CONCAT(DISTINCT fonte) as fontes
    FROM (
      SELECT ct.codigo_produto, ct.descricao_produto as descricao, 'Contratos' as fonte
      FROM contratos ct
      WHERE ct.codigo_produto IS NOT NULL AND ct.codigo_produto != ''
      AND NOT EXISTS (SELECT 1 FROM planos p WHERE p.codigo_produto = ct.codigo_produto)
      AND (LOWER(ct.descricao_produto) LIKE '%lexos%' OR LOWER(ct.descricao_produto) LIKE '%mkpt%')
      UNION ALL
      SELECT tf.produto as codigo_produto, tf.descpro as descricao, 'Faturamento' as fonte
      FROM totvs_faturamento tf
      WHERE tf.produto IS NOT NULL AND tf.produto != ''
      AND NOT EXISTS (SELECT 1 FROM planos p WHERE p.codigo_produto = tf.produto)
      AND (LOWER(tf.descpro) LIKE '%lexos%' OR LOWER(tf.descpro) LIKE '%mkpt%')
    ) combined
    GROUP BY codigo_produto
    ORDER BY descricao
  `));

  return ((result as any) || []).map((r: any) => ({
    codigoProduto: r.codigo_produto as string,
    descricao: r.descricao as string || '',
    fontes: r.fontes as string || '',
  }));
}


// ========== CATEGORIAS DE PRODUTOS POR ORGANIZAÇÃO ==========

export interface CategoriaOrganizacaoRow {
  tenantId: number;
  categoriaRaiz: string;
  vendas: number;
  percentualVendas: number;
}

export async function upsertCategoriasOrganizacao(rows: CategoriaOrganizacaoRow[]): Promise<{
  inserted: number;
  updated: number;
  errors: { line: number; error: string }[];
}> {
  const db = await getDb();
  if (!db) return { inserted: 0, updated: 0, errors: [] };

  let inserted = 0;
  let updated = 0;
  const errors: { line: number; error: string }[] = [];

  // Group by tenantId to calculate posicao
  const byTenant = new Map<number, CategoriaOrganizacaoRow[]>();
  for (const row of rows) {
    if (!byTenant.has(row.tenantId)) byTenant.set(row.tenantId, []);
    byTenant.get(row.tenantId)!.push(row);
  }

  // Process in batches of 100 rows
  const batchSize = 100;
  const allRows: (CategoriaOrganizacaoRow & { posicao: number })[] = [];

  for (const [tenantId, tenantRows] of byTenant) {
    // Sort by vendas DESC to assign posicao
    const sorted = tenantRows.sort((a, b) => b.vendas - a.vendas);
    sorted.forEach((row, idx) => {
      allRows.push({ ...row, posicao: idx + 1 });
    });
  }

  for (let i = 0; i < allRows.length; i += batchSize) {
    const batch = allRows.slice(i, i + batchSize);
    for (let j = 0; j < batch.length; j++) {
      const row = batch[j];
      try {
        if (!row.tenantId || !row.categoriaRaiz) {
          errors.push({ line: i + j + 2, error: `TenantId ou CategoriaRaiz inválido` });
          continue;
        }

        const result = await db.execute(sql`
          INSERT INTO categorias_organizacao (tenant_id, categoria_raiz, vendas, percentual_vendas, posicao)
          VALUES (${row.tenantId}, ${row.categoriaRaiz}, ${row.vendas}, ${row.percentualVendas}, ${row.posicao})
          ON DUPLICATE KEY UPDATE
            vendas = VALUES(vendas),
            percentual_vendas = VALUES(percentual_vendas),
            posicao = VALUES(posicao),
            updated_at = NOW()
        `);

        const affectedRows = (result as any)[0]?.affectedRows || 0;
        if (affectedRows === 1) inserted++;
        else if (affectedRows === 2) updated++;
      } catch (err: any) {
        errors.push({ line: i + j + 2, error: err.message || String(err) });
      }
    }
  }

  return { inserted, updated, errors };
}

export async function getCategoriasTopByTenant(tenantId: number, limit = 3) {
  const db = await getDb();
  if (!db) return [];

  const result = await db.execute(sql`
    SELECT categoria_raiz, vendas, percentual_vendas, posicao
    FROM categorias_organizacao
    WHERE tenant_id = ${tenantId}
    ORDER BY posicao ASC
    LIMIT ${limit}
  `);

  return ((result as any)[0] || []).map((r: any) => ({
    categoriaRaiz: r.categoria_raiz,
    vendas: Number(r.vendas || 0),
    percentualVendas: Number(r.percentual_vendas || 0),
    posicao: Number(r.posicao || 1),
  }));
}

export async function getDistribuicaoCategoriasPrincipais() {
  const db = await getDb();
  if (!db) return { total: 0, categorias: [] };

  // Primeiro tenta usar categorias_organizacao (importação manual)
  // Se vazio, calcula a partir de vendas_diarias (últimos 30 dias)
  const catOrgResult = await db.execute(sql`
    SELECT COUNT(*) as cnt FROM categorias_organizacao LIMIT 1
  `);
  const hasCatOrg = Number(((catOrgResult as any)[0] || [])[0]?.cnt || 0) > 0;

  if (hasCatOrg) {
    const result = await db.execute(sql`
      SELECT 
        co.categoria_raiz,
        COUNT(DISTINCT co.tenant_id) AS clientes
      FROM categorias_organizacao co
      WHERE co.posicao = 1
      AND co.tenant_id NOT IN (SELECT CAST(tenant_id AS UNSIGNED) FROM test_tenants)
      GROUP BY co.categoria_raiz
      ORDER BY clientes DESC
    `);
    const rows = ((result as any)[0] || []) as any[];
    const total = rows.reduce((sum: number, r: any) => sum + Number(r.clientes || 0), 0);
    return {
      total,
      categorias: rows.map((r: any) => ({
        categoriaRaiz: r.categoria_raiz,
        clientes: Number(r.clientes || 0),
        percentual: total > 0 ? Number(((Number(r.clientes || 0) / total) * 100).toFixed(1)) : 0,
      })),
    };
  }

  // Fallback: calcular a partir de vendas_diarias
  // Para cada tenant, a categoria com mais vendas (GMV) é a principal
  const result = await db.execute(sql`
    SELECT categoria_principal, COUNT(*) as clientes
    FROM (
      SELECT tenant_id, categoria_raiz as categoria_principal
      FROM (
        SELECT tenant_id, categoria_raiz, SUM(gmv_total_rateado) as total_gmv,
          ROW_NUMBER() OVER (PARTITION BY tenant_id ORDER BY SUM(gmv_total_rateado) DESC) as rn
        FROM vendas_diarias
        WHERE categoria_raiz IS NOT NULL AND categoria_raiz != '' AND categoria_raiz != 'NULL'
        AND tenant_id NOT IN (SELECT CAST(tenant_id AS UNSIGNED) FROM test_tenants)
        GROUP BY tenant_id, categoria_raiz
      ) ranked
      WHERE rn = 1
    ) top_cats
    GROUP BY categoria_principal
    ORDER BY clientes DESC
  `);

  const rows = ((result as any)[0] || []) as any[];
  const total = rows.reduce((sum: number, r: any) => sum + Number(r.clientes || 0), 0);

  return {
    total,
    categorias: rows.map((r: any) => ({
      categoriaRaiz: r.categoria_principal,
      clientes: Number(r.clientes || 0),
      percentual: total > 0 ? Number(((Number(r.clientes || 0) / total) * 100).toFixed(1)) : 0,
    })),
  };
}


// ========== VENDAS DIÁRIAS (IMPORTAÇÃO UNIFICADA) ==========

/**
 * Upsert vendas diárias em lote.
 * Cada registro = combinação única de tenant_id + dia + categoria_raiz + plataforma + is_fulfillment
 */
export async function upsertVendasDiarias(rows: {
  tenantId: number;
  dia: string; // YYYY-MM-DD
  categoriaRaiz: string | null;
  plataforma: string;
  isFulfillment: number;
  plataformaLabel: string;
  itens: number;
  pedidos: number;
  unidades: number;
  gmvTotalRateado: number;
}[]): Promise<{ inserted: number; updated: number; errors: { line: number; error: string }[] }> {
  const db = await getDb();
  if (!db) return { inserted: 0, updated: 0, errors: [{ line: 0, error: 'Database not available' }] };

  let inserted = 0;
  let updated = 0;
  const errors: { line: number; error: string }[] = [];

  // Process in batches of 200 for efficiency
  const BATCH_SIZE = 200;
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const batch = rows.slice(i, i + BATCH_SIZE);
    try {
      // Build multi-row INSERT ... ON DUPLICATE KEY UPDATE
      const values = batch.map(r => {
        const cat = r.categoriaRaiz ? `'${r.categoriaRaiz.replace(/'/g, "''")}'` : 'NULL';
        const plat = r.plataforma.replace(/'/g, "''");
        const platLabel = r.plataformaLabel.replace(/'/g, "''");
        return `(${r.tenantId}, '${r.dia}', ${cat}, '${plat}', ${r.isFulfillment}, '${platLabel}', ${r.itens}, ${r.pedidos}, ${r.unidades}, ${r.gmvTotalRateado})`;
      }).join(',\n');

      await db.execute(sql.raw(`
        INSERT INTO vendas_diarias (tenant_id, dia, categoria_raiz, plataforma, is_fulfillment, plataforma_label, itens, pedidos, unidades, gmv_total_rateado)
        VALUES ${values}
        ON DUPLICATE KEY UPDATE
          plataforma_label = VALUES(plataforma_label),
          itens = VALUES(itens),
          pedidos = VALUES(pedidos),
          unidades = VALUES(unidades),
          gmv_total_rateado = VALUES(gmv_total_rateado)
      `));
      inserted += batch.length;
    } catch (err: any) {
      errors.push({ line: i + 1, error: err.message || String(err) });
    }
  }

  return { inserted, updated, errors };
}

/**
 * Retorna meses disponíveis na tabela vendas_diarias (formato "Mmm/YYYY")
 */
export async function getVendasDiariasMesesDisponiveis() {
  const db = await getDb();
  if (!db) return [];
  const result = await db.execute(sql`
    SELECT DISTINCT DATE_FORMAT(dia, '%Y-%m') as mes_ano
    FROM vendas_diarias
    ORDER BY mes_ano DESC
  `);
  return ((result as any)[0] || []).map((r: any) => r.mes_ano as string);
}

/**
 * GMV total por tenant para um mês específico (formato YYYY-MM).
 * Substitui a antiga tabela gmv_hub para a query de organizações.
 */
export async function getGmvPorTenantMes(mesAno: string) {
  const db = await getDb();
  if (!db) return [];
  const result = await db.execute(sql`
    SELECT tenant_id, SUM(gmv_total_rateado) as valor
    FROM vendas_diarias
    WHERE DATE_FORMAT(dia, '%Y-%m') = ${mesAno}
    GROUP BY tenant_id
  `);
  return ((result as any)[0] || []).map((r: any) => ({
    tenantId: Number(r.tenant_id),
    valor: Number(r.valor || 0),
  }));
}

/**
 * Pedidos totais por tenant para um mês específico (formato YYYY-MM).
 * Substitui a antiga tabela pedidos_hub para a query de organizações.
 * NOTA: Pedidos não devem ser somados por categoria (ver regras de agregação).
 * Aqui somamos sem categoria, então o total é correto.
 */
export async function getPedidosPorTenantMes(mesAno: string) {
  const db = await getDb();
  if (!db) return [];
  // Para obter pedidos corretos, precisamos somar sem agrupar por categoria
  // Cada combinação tenant+dia+plataforma+fulfillment tem pedidos corretos
  // Cada linha em vendas_diarias tem pedidos distintos por categoria, somar diretamente
  const result = await db.execute(sql`
    SELECT tenant_id, SUM(pedidos) as total_pedidos
    FROM vendas_diarias
    WHERE DATE_FORMAT(dia, '%Y-%m') = ${mesAno}
    GROUP BY tenant_id
  `);
  return ((result as any)[0] || []).map((r: any) => ({
    tenantId: Number(r.tenant_id),
    totalPedidos: Number(r.total_pedidos || 0),
  }));
}

/**
 * Retorna o último mês com dados na tabela vendas_diarias (formato YYYY-MM)
 */
export async function getUltimoMesVendas(): Promise<string | null> {
  const db = await getDb();
  if (!db) return null;
  const result = await db.execute(sql`
    SELECT DATE_FORMAT(MAX(dia), '%Y-%m') as ultimo_mes FROM vendas_diarias
  `);
  return ((result as any)[0] || [])[0]?.ultimo_mes || null;
}

/**
 * GMV por canal (plataforma) no último mês disponível
 * Substitui getGmvTotalByCanal que usava gmv_hub
 */
export async function getGmvTotalByCanalVendas() {
  const db = await getDb();
  if (!db) return { periodo: '', data: [] };
  
  const ultimoMes = (await getLatestReleasedCompetence())?.key || null;
  if (!ultimoMes) return { periodo: '', data: [] };

  const result = await db.execute(sql`
    SELECT plataforma as canal, SUM(gmv_total_rateado) as gmv_total
    FROM vendas_diarias
    WHERE DATE_FORMAT(dia, '%Y-%m') = ${ultimoMes}
    GROUP BY plataforma
    ORDER BY gmv_total DESC
  `);
  
  // Format period as "Mmm/YYYY"
  const [y, m] = ultimoMes.split('-');
  const mesNames = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  const periodo = `${mesNames[parseInt(m) - 1]}/${y}`;

  return {
    periodo,
    data: ((result as any)[0] || []).map((r: any) => ({
      canal: r.canal || '',
      gmvTotal: Number(r.gmv_total || 0),
    })),
  };
}

/**
 * GMV por canal ao longo do tempo (mensal)
 * Substitui getGmvByCanalTimeline que usava gmv_hub
 */
export async function getGmvByCanalTimelineVendas() {
  const db = await getDb();
  if (!db) return [];
  const releasedKeys = await getReleasedCompetenceKeys();
  const result = await db.execute(sql`
    SELECT plataforma as canal, DATE_FORMAT(dia, '%Y-%m') as mes_ano, SUM(gmv_total_rateado) as gmv
    FROM vendas_diarias
    GROUP BY plataforma, DATE_FORMAT(dia, '%Y-%m')
    ORDER BY mes_ano, plataforma
  `);
  
  const mesNames = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  return ((result as any)[0] || []).filter((r: any) => releasedKeys.has(String(r.mes_ano || ""))).map((r: any) => {
    const [y, m] = (r.mes_ano || '').split('-');
    return {
      canal: r.canal || '',
      mes: mesNames[parseInt(m) - 1] || m,
      ano: parseInt(y) || 0,
      gmv: Number(r.gmv || 0),
    };
  });
}

/**
 * % de clientes ativos que vendem em cada canal (usando vendas_diarias)
 * Substitui getClientesAtivosByCanal que usava pedidos_hub
 */
export async function getClientesAtivosByCanalVendas() {
  const db = await getDb();
  if (!db) return { periodo: '', totalAtivos: 0, data: [] };

  const ultimoMes = (await getLatestReleasedCompetence())?.key || null;
  if (!ultimoMes) return { periodo: '', totalAtivos: 0, data: [] };

  // Total de tenants ativos no último mês (que tiveram vendas)
  const totalResult = await db.execute(sql`
    SELECT COUNT(DISTINCT tenant_id) as total
    FROM vendas_diarias
    WHERE DATE_FORMAT(dia, '%Y-%m') = ${ultimoMes}
    AND tenant_id NOT IN (SELECT CAST(tenant_id AS UNSIGNED) FROM test_tenants)
  `);
  const totalAtivos = Number(((totalResult as any)[0] || [])[0]?.total || 0);

  // Clientes por canal
  const result = await db.execute(sql`
    SELECT plataforma as canal, COUNT(DISTINCT tenant_id) as clientes
    FROM vendas_diarias
    WHERE DATE_FORMAT(dia, '%Y-%m') = ${ultimoMes}
    AND tenant_id NOT IN (SELECT CAST(tenant_id AS UNSIGNED) FROM test_tenants)
    GROUP BY plataforma
    ORDER BY clientes DESC
  `);

  const [y, m] = ultimoMes.split('-');
  const mesNames = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  const periodo = `${mesNames[parseInt(m) - 1]}/${y}`;

  return {
    periodo,
    totalAtivos,
    data: ((result as any)[0] || []).map((r: any) => ({
      canal: r.canal || '',
      clientes: Number(r.clientes || 0),
      percentual: totalAtivos > 0 ? ((Number(r.clientes || 0) / totalAtivos) * 100).toFixed(1) : '0.0',
    })),
  };
}

/**
 * Pedidos por plataforma para um tenant em um mês (usando vendas_diarias)
 * Substitui getPedidosByPlataforma que usava pedidos_hub
 */
export async function getPedidosByPlataformaVendas(tenantId: number, mesAno: string) {
  const db = await getDb();
  if (!db) return [];
  // Cada linha em vendas_diarias tem pedidos distintos por categoria, somar diretamente por plataforma
  const result = await db.execute(sql`
    SELECT plataforma, is_fulfillment, plataforma_label, SUM(pedidos) as quantidade
    FROM vendas_diarias
    WHERE tenant_id = ${tenantId} AND DATE_FORMAT(dia, '%Y-%m') = ${mesAno}
    GROUP BY plataforma, is_fulfillment, plataforma_label
    ORDER BY quantidade DESC
  `);
  return ((result as any)[0] || []).map((r: any) => ({
    plataforma: r.plataforma || '',
    isFulfillment: Boolean(r.is_fulfillment),
    plataformaLabel: r.plataforma_label || r.plataforma || '',
    quantidade: Number(r.quantidade || 0),
  }));
}

/**
 * GMV por plataforma para um tenant em um mês (usando vendas_diarias)
 * Substitui getGmvByPlataforma que usava gmv_hub
 */
export async function getGmvByPlataformaVendas(tenantId: number, mesAno: string) {
  const db = await getDb();
  if (!db) return [];
  const result = await db.execute(sql`
    SELECT plataforma, is_fulfillment, plataforma_label,
      SUM(gmv_total_rateado) as valor
    FROM vendas_diarias
    WHERE tenant_id = ${tenantId} AND DATE_FORMAT(dia, '%Y-%m') = ${mesAno}
    GROUP BY plataforma, is_fulfillment, plataforma_label
    ORDER BY valor DESC
  `);
  return ((result as any)[0] || []).map((r: any) => ({
    plataforma: r.plataforma || '',
    isFulfillment: Boolean(r.is_fulfillment),
    plataformaLabel: r.plataforma_label || r.plataforma || '',
    valor: Number(r.valor || 0),
  }));
}

/**
 * Contagem de registros e meses na tabela vendas_diarias
 */
export async function getVendasDiariasStats() {
  const db = await getDb();
  if (!db) return { totalRegistros: 0, meses: [], tenants: 0 };
  const result = await db.execute(sql`
    SELECT 
      COUNT(*) as total,
      COUNT(DISTINCT tenant_id) as tenants,
      COUNT(DISTINCT DATE_FORMAT(dia, '%Y-%m')) as meses_count
    FROM vendas_diarias
  `);
  const stats = ((result as any)[0] || [])[0] || {};
  const meses = await getVendasDiariasMesesDisponiveis();
  return {
    totalRegistros: Number(stats.total || 0),
    meses,
    tenants: Number(stats.tenants || 0),
  };
}

/**
 * Deleta todos os registros de um mês específico (para reimportação)
 */
export async function deleteVendasDiariasMes(mesAno: string) {
  const db = await getDb();
  if (!db) return { deleted: 0 };
  const result = await db.execute(sql`
    DELETE FROM vendas_diarias WHERE DATE_FORMAT(dia, '%Y-%m') = ${mesAno}
  `);
  return { deleted: (result as any)[0]?.affectedRows || 0 };
}


/**
 * GMV mensal segmentado por maturidade de contrato + YoY Same Store Sales
 * Faixas: novo (<3 meses), médio (3-11 meses), maduro (12+ meses)
 * YoY SSS: crescimento % dos tenants que faturaram no mesmo mês do ano anterior
 */
export async function getGmvMensalSegmentado() {
  const db = await getDb();
  if (!db) return { barras: [], yoy: [] };
  const releasedKeys = await getReleasedCompetenceKeys();
  const releasedListSql = Array.from(releasedKeys).map((key) => `'${key}'`).join(",") || "'__none__'";

  // Passo 1: Calcular "primeira venda real" por tenant
  // Ignora meses de implantação/teste nos primeiros 3 meses:
  // Se GMV do mês < 30% do mês seguinte, considera como teste e avança
  const [primeiraVendaResult] = await db.execute(sql.raw(`
    SELECT tenant_id, MIN(mes_real) as primeira_venda_real
    FROM (
      SELECT 
        wf.tenant_id,
        wf.mes,
        CASE
          WHEN wf.rn <= 3 
            AND wf.gmv_proximo > 0
            AND wf.gmv / wf.gmv_proximo < 0.3
          THEN NULL
          ELSE CONCAT(wf.mes, '-01')
        END as mes_real
      FROM (
        SELECT 
          tenant_id,
          mes,
          gmv,
          ROW_NUMBER() OVER (PARTITION BY tenant_id ORDER BY mes) as rn,
          LEAD(gmv) OVER (PARTITION BY tenant_id ORDER BY mes) as gmv_proximo
        FROM (
          SELECT 
            tenant_id,
            DATE_FORMAT(dia, '%Y-%m') as mes,
            SUM(gmv_total_rateado) as gmv
          FROM vendas_diarias
          WHERE DATE_FORMAT(dia, '%Y-%m') IN (${releasedListSql})
          GROUP BY tenant_id, DATE_FORMAT(dia, '%Y-%m')
        ) agrupado
      ) wf
    ) calc
    WHERE mes_real IS NOT NULL
    GROUP BY tenant_id
  `));

  // Criar mapa de primeira venda real
  const primeiraVendaMap = new Map<number, string>();
  for (const row of (primeiraVendaResult as unknown as any[])) {
    primeiraVendaMap.set(Number(row.tenant_id), row.primeira_venda_real);
  }

  // Passo 2: GMV por mês segmentado por maturidade (usando primeira venda real)
  const [barrasResult] = await db.execute(sql.raw(`
    SELECT 
      sub.mes,
      sub.tenant_id,
      sub.gmv
    FROM (
      SELECT 
        DATE_FORMAT(vd.dia, '%Y-%m') as mes,
        vd.tenant_id,
        SUM(vd.gmv_total_rateado) as gmv
      FROM vendas_diarias vd
      WHERE DATE_FORMAT(vd.dia, '%Y-%m') IN (${releasedListSql})
      GROUP BY DATE_FORMAT(vd.dia, '%Y-%m'), vd.tenant_id
    ) sub
    ORDER BY sub.mes
  `));

  // Classificar cada registro no JS usando o mapa de primeira venda real
  const barrasMap = new Map<string, { novo: number; medio: number; maduro: number }>();
  for (const row of (barrasResult as unknown as any[])) {
    const mes = row.mes as string;
    const tenantId = Number(row.tenant_id);
    const gmv = Number(row.gmv) || 0;
    const primeiraVenda = primeiraVendaMap.get(tenantId);
    
    if (!barrasMap.has(mes)) {
      barrasMap.set(mes, { novo: 0, medio: 0, maduro: 0 });
    }
    const entry = barrasMap.get(mes)!;
    
    if (!primeiraVenda) {
      // Sem primeira venda real (todos os meses foram teste) - classificar como novo
      entry.novo += gmv;
    } else {
      const mesDate = new Date(mes + '-01');
      const pvDate = new Date(primeiraVenda);
      const diffMonths = (mesDate.getFullYear() - pvDate.getFullYear()) * 12 + (mesDate.getMonth() - pvDate.getMonth());
      
      if (diffMonths < 3) {
        entry.novo += gmv;
      } else if (diffMonths < 12) {
        entry.medio += gmv;
      } else {
        entry.maduro += gmv;
      }
    }
  }

  const barras: { mes: string; faixa: 'novo' | 'medio' | 'maduro'; gmv: number }[] = [];
  for (const [mes, vals] of Array.from(barrasMap.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
    if (vals.novo > 0) barras.push({ mes, faixa: 'novo', gmv: vals.novo });
    if (vals.medio > 0) barras.push({ mes, faixa: 'medio', gmv: vals.medio });
    if (vals.maduro > 0) barras.push({ mes, faixa: 'maduro', gmv: vals.maduro });
  }

  // Passo 3: YoY Same Store Sales (usa primeira venda real para filtrar meses de teste)
  // Apenas conta GMV de meses onde o tenant já estava "operacional"
  const [yoyResult] = await db.execute(sql.raw(`
    SELECT 
      curr.mes as mes,
      SUM(curr.gmv) as gmv_atual,
      SUM(prev.gmv) as gmv_anterior,
      ROUND((SUM(curr.gmv) - SUM(prev.gmv)) / NULLIF(SUM(prev.gmv), 0) * 100, 1) as yoy_pct
    FROM (
      SELECT DATE_FORMAT(dia, '%Y-%m') as mes, tenant_id, SUM(gmv_total_rateado) as gmv
      FROM vendas_diarias
      WHERE DATE_FORMAT(dia, '%Y-%m') IN (${releasedListSql})
      GROUP BY DATE_FORMAT(dia, '%Y-%m'), tenant_id
    ) curr
    INNER JOIN (
      SELECT DATE_FORMAT(dia, '%Y-%m') as mes, tenant_id, SUM(gmv_total_rateado) as gmv
      FROM vendas_diarias
      WHERE DATE_FORMAT(dia, '%Y-%m') IN (${releasedListSql})
      GROUP BY DATE_FORMAT(dia, '%Y-%m'), tenant_id
    ) prev ON prev.tenant_id = curr.tenant_id
      AND prev.mes = DATE_FORMAT(DATE_SUB(CONCAT(curr.mes, '-01'), INTERVAL 12 MONTH), '%Y-%m')
    GROUP BY curr.mes
    ORDER BY curr.mes
  `));

  const yoy = (yoyResult as unknown as any[]).map((r: any) => ({
    mes: r.mes,
    gmvAtual: Number(r.gmv_atual) || 0,
    gmvAnterior: Number(r.gmv_anterior) || 0,
    yoyPct: Number(r.yoy_pct) || 0,
  }));

  return { barras, yoy };
}


// ========== Import Jobs ==========

export async function createImportJob(type: string, totalRows: number, createdBy?: number): Promise<number | null> {
  const db = await getDb();
  if (!db) return null;
  const result = await db.execute(sql`
    INSERT INTO import_jobs (type, status, total_rows, created_by, started_at)
    VALUES (${type}, 'processing', ${totalRows}, ${createdBy || null}, NOW())
  `);
  return (result as any)[0]?.insertId || null;
}

export async function updateImportJobProgress(jobId: number, processedRows: number, errorCount: number): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.execute(sql`
    UPDATE import_jobs SET processed_rows = ${processedRows}, error_count = ${errorCount}
    WHERE id = ${jobId}
  `);
}

export async function completeImportJob(jobId: number, processedRows: number, errorCount: number, errors: { line: number; error: string }[]): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const errorsJson = errors.length > 0 ? JSON.stringify(errors.slice(0, 50)) : null;
  await db.execute(sql`
    UPDATE import_jobs SET status = 'completed', processed_rows = ${processedRows}, error_count = ${errorCount}, errors = ${errorsJson}, completed_at = NOW()
    WHERE id = ${jobId}
  `);
}

export async function failImportJob(jobId: number, error: string): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.execute(sql`
    UPDATE import_jobs SET status = 'failed', errors = ${JSON.stringify([{ line: 0, error }])}, completed_at = NOW()
    WHERE id = ${jobId}
  `);
}

export async function getImportJob(jobId: number): Promise<any | null> {
  const db = await getDb();
  if (!db) return null;
  const result = await db.execute(sql`
    SELECT * FROM import_jobs WHERE id = ${jobId}
  `);
  const rows = (result as any)[0] || [];
  return rows[0] || null;
}

export async function getActiveImportJob(type: string): Promise<any | null> {
  const db = await getDb();
  if (!db) return null;
  const result = await db.execute(sql`
    SELECT * FROM import_jobs WHERE type = ${type} AND status IN ('pending', 'processing')
    ORDER BY created_at DESC LIMIT 1
  `);
  const rows = (result as any)[0] || [];
  return rows[0] || null;
}

export async function getLatestImportJob(type: string): Promise<any | null> {
  const db = await getDb();
  if (!db) return null;
  const result = await db.execute(sql`
    SELECT * FROM import_jobs WHERE type = ${type}
    ORDER BY created_at DESC LIMIT 1
  `);
  const rows = (result as any)[0] || [];
  return rows[0] || null;
}


/**
 * GMV Organizações Mensal - retorna GMV e pedidos por organização/mês
 * Agrupa por organizacao_id, traz nome da organização e meses desde Jan/25
 */
export async function getGmvOrganizacoesMensal(): Promise<{
  organizacoes: Array<{
    organizacaoId: string;
    nome: string;
    tenantId: number;
    meses: Record<string, { gmv: number; pedidos: number }>;
  }>;
  mesesDisponiveis: string[];
}> {
  const db = await getDb();
  if (!db) return { organizacoes: [], mesesDisponiveis: [] };
  const releasedKeys = await getReleasedCompetenceKeys();

  // Buscar GMV e pedidos por tenant/mês
  const [rows] = await db.execute(sql.raw(`
    SELECT 
      vd.tenant_id,
      DATE_FORMAT(vd.dia, '%Y-%m') as mes,
      SUM(vd.gmv_total_rateado) as gmv,
      SUM(vd.pedidos) as pedidos
    FROM vendas_diarias vd
    WHERE vd.dia >= '2025-01-01'
    GROUP BY vd.tenant_id, DATE_FORMAT(vd.dia, '%Y-%m')
    ORDER BY vd.tenant_id, mes
  `));

  // Buscar mapeamento tenant_id -> organização
  const [orgRows] = await db.execute(sql.raw(`
    SELECT 
      o.tenant_id,
      o.organizacao_id,
      o.organizacao as nome
    FROM organizacoes o
    WHERE o.tenant_id IS NOT NULL
    GROUP BY o.tenant_id, o.organizacao_id, o.organizacao
  `));

  // Montar mapa tenant_id -> org info
  const tenantOrgMap = new Map<number, { organizacaoId: string; nome: string }>();
  for (const row of (orgRows as unknown as any[])) {
    if (!tenantOrgMap.has(row.tenant_id)) {
      tenantOrgMap.set(row.tenant_id, {
        organizacaoId: row.organizacao_id,
        nome: row.nome || `Tenant ${row.tenant_id}`,
      });
    }
  }

  // Agrupar dados por tenant
  const tenantData = new Map<number, Record<string, { gmv: number; pedidos: number }>>();
  const mesesSet = new Set<string>();

  for (const row of (rows as unknown as any[])) {
    const tid = row.tenant_id as number;
    const mes = row.mes as string;
    if (!releasedKeys.has(mes)) continue;
    const gmv = Number(row.gmv); // já em reais
    const pedidos = Number(row.pedidos);

    mesesSet.add(mes);
    if (!tenantData.has(tid)) tenantData.set(tid, {});
    tenantData.get(tid)![mes] = { gmv, pedidos };
  }

  // Montar resultado
  const mesesDisponiveis = Array.from(mesesSet).sort();
  const organizacoes: Array<{
    organizacaoId: string;
    nome: string;
    tenantId: number;
    meses: Record<string, { gmv: number; pedidos: number }>;
  }> = [];

  for (const [tid, meses] of tenantData.entries()) {
    const orgInfo = tenantOrgMap.get(tid);
    organizacoes.push({
      organizacaoId: orgInfo?.organizacaoId || `t-${tid}`,
      nome: orgInfo?.nome || `Tenant ${tid}`,
      tenantId: tid,
      meses,
    });
  }

  // Ordenar por GMV total desc
  organizacoes.sort((a, b) => {
    const totalA = Object.values(a.meses).reduce((s, m) => s + m.gmv, 0);
    const totalB = Object.values(b.meses).reduce((s, m) => s + m.gmv, 0);
    return totalB - totalA;
  });

  return { organizacoes, mesesDisponiveis };
}


// ========== PEDIDOS POR MÊS HUB ==========
export async function getPedidosPorMesHub(): Promise<Array<{ mes: string; pedidos: number }>> {
  const db = await getDb();
  if (!db) return [];
  const releasedKeys = await getReleasedCompetenceKeys();

  const [rows] = await db.execute(sql.raw(`
    SELECT 
      DATE_FORMAT(vd.dia, '%Y-%m') as mes,
      SUM(vd.pedidos) as pedidos
    FROM vendas_diarias vd
    WHERE vd.dia >= '2025-01-01'
    GROUP BY DATE_FORMAT(vd.dia, '%Y-%m')
    HAVING SUM(vd.pedidos) > 0
    ORDER BY mes
  `));

  return (rows as unknown as any[]).filter((r: any) => releasedKeys.has(String(r.mes || ""))).map((r: any) => ({
    mes: r.mes as string,
    pedidos: Number(r.pedidos),
  }));
}


// ========== GMV POR MARKETPLACE ==========
export async function getGmvByMarketplace(mes: string): Promise<{
  organizacoes: Array<{
    organizacaoId: string;
    nome: string;
    tenantId: number;
    marketplaces: Record<string, { gmv: number; pedidos: number }>;
    total: { gmv: number; pedidos: number };
  }>;
  marketplaces: string[];
  mesesDisponiveis: string[];
}> {
  const db = await getDb();
  if (!db) return { organizacoes: [], marketplaces: [], mesesDisponiveis: [] };
  const releasedKeys = await getReleasedCompetenceKeys();
  const requestedMonth = releasedKeys.has(mes) ? mes : Array.from(releasedKeys).sort().at(-1) || "";

  // Buscar meses disponíveis
  const [mesesRows] = await db.execute(sql.raw(`
    SELECT DISTINCT DATE_FORMAT(dia, '%Y-%m') as mes
    FROM vendas_diarias
    WHERE dia >= '2025-01-01'
    ORDER BY mes
  `));
  const mesesDisponiveis = (mesesRows as unknown as any[]).map((r: any) => r.mes).filter((key: string) => releasedKeys.has(key));

  // Buscar GMV e pedidos por tenant/plataforma para o mês selecionado
  const [rows] = await db.execute(sql.raw(`
    SELECT 
      vd.tenant_id,
      vd.plataforma_label as marketplace,
      SUM(vd.gmv_total_rateado) as gmv,
      SUM(vd.pedidos) as pedidos
    FROM vendas_diarias vd
    WHERE DATE_FORMAT(vd.dia, '%Y-%m') = '${requestedMonth}'
      AND vd.plataforma_label IS NOT NULL
      AND vd.plataforma_label != ''
    GROUP BY vd.tenant_id, vd.plataforma_label
    ORDER BY vd.tenant_id
  `));

  // Buscar mapeamento tenant_id -> organização
  const [orgRows] = await db.execute(sql.raw(`
    SELECT 
      o.tenant_id,
      o.organizacao_id,
      o.organizacao as nome
    FROM organizacoes o
    WHERE o.tenant_id IS NOT NULL
    GROUP BY o.tenant_id, o.organizacao_id, o.organizacao
  `));

  const tenantOrgMap = new Map<number, { organizacaoId: string; nome: string }>();
  for (const row of (orgRows as unknown as any[])) {
    if (!tenantOrgMap.has(row.tenant_id)) {
      tenantOrgMap.set(row.tenant_id, {
        organizacaoId: row.organizacao_id,
        nome: row.nome || `Tenant ${row.tenant_id}`,
      });
    }
  }

  // Agrupar dados por tenant
  const tenantData = new Map<number, Record<string, { gmv: number; pedidos: number }>>();
  const marketplacesSet = new Set<string>();

  for (const row of (rows as unknown as any[])) {
    const tid = row.tenant_id as number;
    const mkt = row.marketplace as string;
    const gmv = Number(row.gmv);
    const pedidos = Number(row.pedidos);

    marketplacesSet.add(mkt);
    if (!tenantData.has(tid)) tenantData.set(tid, {});
    tenantData.get(tid)![mkt] = { gmv, pedidos };
  }

  // Montar resultado
  const marketplaces = Array.from(marketplacesSet).sort();
  const organizacoes: Array<{
    organizacaoId: string;
    nome: string;
    tenantId: number;
    marketplaces: Record<string, { gmv: number; pedidos: number }>;
    total: { gmv: number; pedidos: number };
  }> = [];

  for (const [tid, mkts] of tenantData.entries()) {
    const orgInfo = tenantOrgMap.get(tid);
    const totalGmv = Object.values(mkts).reduce((s, m) => s + m.gmv, 0);
    const totalPedidos = Object.values(mkts).reduce((s, m) => s + m.pedidos, 0);
    organizacoes.push({
      organizacaoId: orgInfo?.organizacaoId || `t-${tid}`,
      nome: orgInfo?.nome || `Tenant ${tid}`,
      tenantId: tid,
      marketplaces: mkts,
      total: { gmv: totalGmv, pedidos: totalPedidos },
    });
  }

  // Ordenar por GMV total desc
  organizacoes.sort((a, b) => b.total.gmv - a.total.gmv);

  return { organizacoes, marketplaces, mesesDisponiveis };
}


// ========== CONTATOS ==========
import { contatos } from "../drizzle/schema";
import { buildEmailsByClientCode } from "../shared/clientEmailExport";

export async function getContatosByCodigoT(codigoT: string) {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.execute(sql`SELECT * FROM contatos WHERE codigo_t = ${codigoT} ORDER BY nome ASC, email ASC`);
  return (rows as any)[0] || [];
}

export async function getContatosByOrganizacao(organizacaoId: string) {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.execute(sql`
    SELECT c.* FROM contatos c
    JOIN organizacoes o ON o.codigo_t = c.codigo_t
    WHERE o.organizacao_id = ${organizacaoId}
    ORDER BY c.nome ASC, c.email ASC
  `);
  return (rows as any)[0] || [];
}

export async function createContato(data: { codigoT: string; nome?: string; email?: string; telefone?: string }) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.execute(sql`
    INSERT INTO contatos (codigo_t, nome, email, telefone)
    VALUES (${data.codigoT}, ${data.nome || null}, ${data.email || null}, ${data.telefone || null})
  `);
  return { success: true };
}

export async function updateContato(id: number, data: { nome?: string; email?: string; telefone?: string }) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.execute(sql`
    UPDATE contatos SET
      nome = ${data.nome !== undefined ? (data.nome || null) : sql.raw('nome')},
      email = ${data.email !== undefined ? (data.email || null) : sql.raw('email')},
      telefone = ${data.telefone !== undefined ? (data.telefone || null) : sql.raw('telefone')}
    WHERE id = ${id}
  `);
  return { success: true };
}

export async function deleteContato(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.execute(sql`DELETE FROM contatos WHERE id = ${id}`);
  return { success: true };
}

export async function upsertContatosBatch(rows: Array<{ codigoT: string; nome?: string; email?: string; telefone?: string }>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  let inserted = 0;
  let skipped = 0;
  const BATCH_SIZE = 200;
  
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const batch = rows.slice(i, i + BATCH_SIZE);
    const values: string[] = [];
    const params: any[] = [];
    
    for (const row of batch) {
      if (!row.codigoT || (!row.nome && !row.email && !row.telefone)) {
        skipped++;
        continue;
      }
      values.push("(?, ?, ?, ?)");
      params.push(row.codigoT, row.nome || null, row.email || null, row.telefone || null);
    }
    
    if (values.length > 0) {
      // Build escaped values for raw SQL
      const escapedValues: string[] = [];
      for (let j = 0; j < params.length; j += 4) {
        const codigoT = params[j] ? `'${String(params[j]).replace(/'/g, "''")}'` : 'NULL';
        const nome = params[j+1] ? `'${String(params[j+1]).replace(/'/g, "''")}'` : 'NULL';
        const email = params[j+2] ? `'${String(params[j+2]).replace(/'/g, "''")}'` : 'NULL';
        const telefone = params[j+3] ? `'${String(params[j+3]).replace(/'/g, "''")}'` : 'NULL';
        escapedValues.push(`(${codigoT}, ${nome}, ${email}, ${telefone})`);
      }
      const query = `INSERT INTO contatos (codigo_t, nome, email, telefone) VALUES ${escapedValues.join(", ")}`;
      await db.execute(sql.raw(query));
      inserted += escapedValues.length;
    }
  }
  
  return { inserted, skipped };
}

export async function getAllContatosForExport() {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.execute(sql`
    SELECT c.codigo_t, c.nome, c.email, c.telefone
    FROM contatos c
    ORDER BY c.codigo_t, c.nome
  `);
  return (rows as any)[0] || [];
}

export async function getEmailsByOrganizacao(organizacaoId: string): Promise<string> {
  const db = await getDb();
  if (!db) return "";
  const rows = await db.execute(sql`
    SELECT c.email FROM contatos c
    JOIN organizacoes o ON o.codigo_t = c.codigo_t
    WHERE o.organizacao_id = ${organizacaoId} AND c.email IS NOT NULL AND c.email != ''
    ORDER BY c.email
  `);
  const emails = ((rows as any)[0] || []).map((r: any) => r.email).filter(Boolean);
  return emails.join(";");
}

/**
 * E-mails dos contatos agrupados por Código T, para o copiar da tela Clientes.
 * Retorna { [codigo_t]: ["email1", "email2"] }.
 */
export async function getAllEmailsByCodigoTMap(): Promise<Record<string, string[]>> {
  const db = await getDb();
  if (!db) return {};
  const rows = await db.execute(sql`
    SELECT c.codigo_t, c.email
    FROM contatos c
    WHERE c.email IS NOT NULL AND TRIM(c.email) != ''
  `);
  return buildEmailsByClientCode((rows as any)[0] || []);
}

/**
 * Get all emails grouped by organizacao_id for bulk export.
 * Returns a map: { [organizacao_id]: "email1;email2;..." }
 */
export async function getAllEmailsByOrganizacaoMap(): Promise<Record<string, string>> {
  const db = await getDb();
  if (!db) return {};
  const rows = await db.execute(sql`
    SELECT o.organizacao_id, GROUP_CONCAT(DISTINCT c.email ORDER BY c.email SEPARATOR ';') as emails
    FROM contatos c
    JOIN organizacoes o ON o.codigo_t = c.codigo_t
    WHERE c.email IS NOT NULL AND c.email != ''
    GROUP BY o.organizacao_id
  `);
  const result: Record<string, string> = {};
  for (const row of (rows as any)[0] || []) {
    if (row.organizacao_id && row.emails) {
      result[row.organizacao_id] = row.emails;
    }
  }
  return result;
}

export async function getAllExternalContactsByOrganizacaoMap() {
  const db = await getDb();
  if (!db) return {};
  const rows = await db.execute(sql`
    SELECT
      o.organizacao_id as organizacaoId,
      c.nome,
      c.telefone,
      c.email
    FROM contatos c
    INNER JOIN organizacoes o ON o.codigo_t = c.codigo_t
    WHERE
      (c.nome IS NOT NULL AND TRIM(c.nome) != '')
      OR (c.telefone IS NOT NULL AND TRIM(c.telefone) != '')
      OR (c.email IS NOT NULL AND TRIM(c.email) != '')
    ORDER BY o.organizacao_id, c.nome, c.email, c.telefone
  `);
  return buildOrganizationExternalContactsMap((rows as any)[0] || []);
}


// ========== CONTATOS EMPODERA IMPORT ==========

interface EmpoderaContact {
  name?: string;
  email?: string;
  cellPhone?: string;
  phones?: Array<{ number?: string }>;
  category?: string;
  label?: { name?: string; description?: string };
  department?: string;
}

interface EmpoderaCustomerBatch {
  codT: string;
  saleUnit?: { code: string; name: string };
  contacts: EmpoderaContact[];
  executives?: Array<{ name?: string; email?: string; phone?: string }>;
  dsn?: Array<{ name?: string; email?: string; phone?: string }>;
  gsn?: Array<{ name?: string; email?: string; phone?: string }>;
  gesn?: Array<{ name?: string; email?: string; phone?: string }>;
  desn?: Array<{ name?: string; email?: string; phone?: string }>;
}

export async function upsertContatosFromEmpodera(customers: EmpoderaCustomerBatch[]) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  let contatosExternosCount = 0;
  let contatosInternosCount = 0;
  let unidadesVendaCount = 0;

  for (const customer of customers) {
    const codT = customer.codT;
    if (!codT) continue;

    try {
    // 1. Upsert Unidade de Venda
    if (customer.saleUnit?.code && customer.saleUnit?.name) {
      await db.execute(sql`
        INSERT INTO unidades_venda (code, name)
        VALUES (${customer.saleUnit.code}, ${customer.saleUnit.name})
        ON DUPLICATE KEY UPDATE name = VALUES(name)
      `);
      // Update cliente with unidade_venda_code
      await db.execute(sql`
        UPDATE clientes SET unidade_venda_code = ${customer.saleUnit.code}
        WHERE codigo_t = ${codT}
      `);
      unidadesVendaCount++;
    }

    // 2. Process contacts
    for (const contact of customer.contacts || []) {
      const email = contact.email?.trim()?.toLowerCase();
      if (!email) continue;

      const phone = contact.cellPhone || contact.phones?.[0]?.number || '';
      const name = contact.name || '';
      const category = contact.category || '';
      const tipo = contact.label?.name || '';

      if (category === 'INTERNO') {
        // Upsert into contatos_internos
        await db.execute(sql`
          INSERT INTO contatos_internos (email, nome, telefone, tipo, cargo, unidade_venda_code)
          VALUES (${email}, ${name}, ${phone}, ${tipo}, ${contact.department || ''}, ${customer.saleUnit?.code || ''})
          ON DUPLICATE KEY UPDATE
            nome = IF(VALUES(nome) != '' AND VALUES(nome) IS NOT NULL, VALUES(nome), nome),
            telefone = IF(VALUES(telefone) != '' AND VALUES(telefone) IS NOT NULL, VALUES(telefone), telefone),
            tipo = IF(VALUES(tipo) != '' AND VALUES(tipo) IS NOT NULL, VALUES(tipo), tipo),
            cargo = IF(VALUES(cargo) != '' AND VALUES(cargo) IS NOT NULL, VALUES(cargo), cargo),
            unidade_venda_code = IF(VALUES(unidade_venda_code) != '' AND VALUES(unidade_venda_code) IS NOT NULL, VALUES(unidade_venda_code), unidade_venda_code)
        `);
        // Get the contato_interno id
        const [rows] = await db.execute(sql`
          SELECT id FROM contatos_internos WHERE email = ${email} LIMIT 1
        `) as any;
        const ciId = rows?.[0]?.id;
        if (ciId) {
          await db.execute(sql`
            INSERT IGNORE INTO contatos_internos_clientes (contato_interno_id, codigo_t)
            VALUES (${ciId}, ${codT})
          `);
        }
        contatosInternosCount++;
      } else {
        // Non-INTERNO → upsert into contatos table (by email + codigo_t)
        await db.execute(sql`
          INSERT INTO contatos (codigo_t, email, nome, telefone)
          VALUES (${codT}, ${email}, ${name}, ${phone})
          ON DUPLICATE KEY UPDATE
            nome = IF(VALUES(nome) != '' AND VALUES(nome) IS NOT NULL, VALUES(nome), nome),
            telefone = IF(VALUES(telefone) != '' AND VALUES(telefone) IS NOT NULL, VALUES(telefone), telefone)
        `);
        contatosExternosCount++;
      }
    }

    // 3. Process internal hierarchy contacts (executives, dsn, gsn, gesn, desn)
    const hierarchyMap: Record<string, Array<{ name?: string; email?: string; phone?: string }>> = {
      ESN: customer.executives || [],
      DSN: customer.dsn || [],
      GSN: customer.gsn || [],
      GESN: customer.gesn || [],
      DESN: customer.desn || [],
    };

    for (const [tipo, contacts] of Object.entries(hierarchyMap)) {
      for (const c of contacts) {
        const email = c.email?.trim()?.toLowerCase();
        if (!email) continue;
        const name = c.name || '';
        const phone = c.phone || '';

        await db.execute(sql`
          INSERT INTO contatos_internos (email, nome, telefone, tipo, cargo, unidade_venda_code)
          VALUES (${email}, ${name}, ${phone}, ${tipo}, '', ${customer.saleUnit?.code || ''})
          ON DUPLICATE KEY UPDATE
            nome = IF(VALUES(nome) != '' AND VALUES(nome) IS NOT NULL, VALUES(nome), nome),
            telefone = IF(VALUES(telefone) != '' AND VALUES(telefone) IS NOT NULL, VALUES(telefone), telefone),
            tipo = IF(VALUES(tipo) != '' AND VALUES(tipo) IS NOT NULL, VALUES(tipo), tipo),
            unidade_venda_code = IF(VALUES(unidade_venda_code) != '' AND VALUES(unidade_venda_code) IS NOT NULL, VALUES(unidade_venda_code), unidade_venda_code)
        `);
        // Link to client
        const [rows] = await db.execute(sql`
          SELECT id FROM contatos_internos WHERE email = ${email} LIMIT 1
        `) as any;
        const ciId = rows?.[0]?.id;
        if (ciId) {
          await db.execute(sql`
            INSERT IGNORE INTO contatos_internos_clientes (contato_interno_id, codigo_t)
            VALUES (${ciId}, ${codT})
          `);
        }
        contatosInternosCount++;
      }
    }
    } catch (customerErr: any) {
      console.error(`[upsertContatosFromEmpodera] Error processing ${codT}:`, customerErr?.message || customerErr);
      // Continue with next customer instead of failing the entire batch
    }
  }

  return { contatosExternos: contatosExternosCount, contatosInternos: contatosInternosCount, unidadesVenda: unidadesVendaCount };
}

// ─── Unidades de Venda & Contatos Internos queries ───

export async function getUnidadesVenda() {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select().from(unidadesVenda).orderBy(unidadesVenda.name);
  return rows;
}

export async function getContatosInternosByCodigoT(codigoT: string) {
  const db = await getDb();
  if (!db) return [];
  const { eq } = await import("drizzle-orm");
  const rows = await db
    .select({
      id: contatosInternos.id,
      email: contatosInternos.email,
      nome: contatosInternos.nome,
      telefone: contatosInternos.telefone,
      tipo: contatosInternos.tipo,
      cargo: contatosInternos.cargo,
      unidadeVendaCode: contatosInternos.unidadeVendaCode,
    })
    .from(contatosInternosClientes)
    .innerJoin(contatosInternos, eq(contatosInternosClientes.contatoInternoId, contatosInternos.id))
    .where(eq(contatosInternosClientes.codigoT, codigoT));
  return rows;
}

export async function getContatosInternosByCodigosT(codigosT: string[]) {
  const db = await getDb();
  if (!db || codigosT.length === 0) return [];
  const { inArray } = await import("drizzle-orm");
  const { eq } = await import("drizzle-orm");
  const rows = await db
    .select({
      id: contatosInternos.id,
      email: contatosInternos.email,
      nome: contatosInternos.nome,
      telefone: contatosInternos.telefone,
      tipo: contatosInternos.tipo,
      cargo: contatosInternos.cargo,
      unidadeVendaCode: contatosInternos.unidadeVendaCode,
    })
    .from(contatosInternosClientes)
    .innerJoin(contatosInternos, eq(contatosInternosClientes.contatoInternoId, contatosInternos.id))
    .where(inArray(contatosInternosClientes.codigoT, codigosT));
  // Deduplicate by id (same person may be linked to multiple codigos_t)
  const seen = new Set<number>();
  return rows.filter(r => {
    if (seen.has(r.id)) return false;
    seen.add(r.id);
    return true;
  });
}

export async function getContatosInternosByUnidade(unidadeCode: string) {
  const db = await getDb();
  if (!db) return [];
  const { eq } = await import("drizzle-orm");
  const rows = await db
    .select()
    .from(contatosInternos)
    .where(eq(contatosInternos.unidadeVendaCode, unidadeCode));
  return rows;
}

export async function getAllContatosInternos() {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select().from(contatosInternos).orderBy(contatosInternos.nome);
  return rows;
}

// ─── Unidades TOTVS - Tela dedicada ───

export async function getUnidadesVendaWithStats() {
  const db = await getDb();
  if (!db) return { unidades: [], ultimoMes: null };
  const { sql } = await import("drizzle-orm");

  const latestReleased = await getLatestReleasedCompetence();
  const lastMonth = latestReleased ? { ano: latestReleased.ano, mes: MESES_ABREV[latestReleased.mes - 1] } : null;

  // Only count clientes that are "Lexos ativas" = have contrato ativo OR receita OR GMV
  // Also count organizações ativas
  const [rows] = await db.execute(sql`
    SELECT 
      uv.code,
      uv.name,
      COUNT(DISTINCT CASE WHEN (
        EXISTS (SELECT 1 FROM contratos ct WHERE ct.codigo_t = c.codigo_t AND ct.status_contrato = 'Ativo')
        OR EXISTS (SELECT 1 FROM receita_contabil rc WHERE rc.codigo_t = c.codigo_t)
        OR EXISTS (SELECT 1 FROM gmv_hub g INNER JOIN organizacoes o ON CAST(o.tenant_id AS CHAR) = CAST(g.tenant_id AS CHAR) WHERE o.codigo_t = c.codigo_t)
      ) THEN c.codigo_t END) as num_clientes,
      COUNT(DISTINCT CASE WHEN (
        EXISTS (SELECT 1 FROM contratos ct WHERE ct.codigo_t = c.codigo_t AND ct.status_contrato = 'Ativo')
        OR EXISTS (SELECT 1 FROM receita_contabil rc WHERE rc.codigo_t = c.codigo_t)
        OR EXISTS (SELECT 1 FROM gmv_hub g INNER JOIN organizacoes o ON CAST(o.tenant_id AS CHAR) = CAST(g.tenant_id AS CHAR) WHERE o.codigo_t = c.codigo_t)
      ) THEN (SELECT o2.organizacao_id FROM organizacoes o2 WHERE o2.codigo_t = c.codigo_t LIMIT 1) END) as num_organizacoes,
      COALESCE((SELECT SUM(rc2.valor) FROM receita_contabil rc2 INNER JOIN clientes c3 ON c3.codigo_t = rc2.codigo_t WHERE c3.unidade_venda_code = uv.code AND rc2.ano = ${lastMonth?.ano || 2026} AND rc2.mes = ${lastMonth?.mes || 'ABR'}), 0) as faturamento_ultimo_mes
    FROM unidades_venda uv
    LEFT JOIN clientes c ON c.unidade_venda_code = uv.code
    GROUP BY uv.code, uv.name
    HAVING num_clientes > 0
    ORDER BY num_clientes DESC
  `) as any;

  return {
    unidades: rows.map((r: any) => ({
      code: r.code,
      name: r.name,
      numClientes: Number(r.num_clientes),
      numOrganizacoes: Number(r.num_organizacoes),
      faturamentoUltimoMes: Number(r.faturamento_ultimo_mes),
    })),
    ultimoMes: lastMonth ? { ano: lastMonth.ano, mes: lastMonth.mes } : null,
  };
}

export async function getOrgsAtivasPorMesByUnidade(unidadeCode: string) {
  const db = await getDb();
  if (!db) return [];
  const { sql } = await import("drizzle-orm");
  const releasedKeys = await getReleasedCompetenceKeys();

  // Count distinct organizacoes with receita_contabil per month for this unidade
  const [rows] = await db.execute(sql`
    SELECT rc.ano, rc.mes, COUNT(DISTINCT o.organizacao_id) as num_orgs
    FROM receita_contabil rc
    INNER JOIN clientes c ON c.codigo_t = rc.codigo_t
    INNER JOIN organizacoes o ON o.codigo_t = rc.codigo_t
    WHERE c.unidade_venda_code = ${unidadeCode}
    GROUP BY rc.ano, rc.mes
    ORDER BY rc.ano ASC, 
      CASE rc.mes
        WHEN 'JAN' THEN 1 WHEN 'FEV' THEN 2 WHEN 'MAR' THEN 3
        WHEN 'ABR' THEN 4 WHEN 'MAI' THEN 5 WHEN 'JUN' THEN 6
        WHEN 'JUL' THEN 7 WHEN 'AGO' THEN 8 WHEN 'SET' THEN 9
        WHEN 'OUT' THEN 10 WHEN 'NOV' THEN 11 WHEN 'DEZ' THEN 12
      END ASC
  `) as any;

  return rows
    .filter((r: any) => releasedKeys.has(competenciaMesAnoToKey(r.mes, r.ano) || ""))
    .map((r: any) => ({
    ano: r.ano,
    mes: r.mes,
    numOrgs: Number(r.num_orgs),
  }));
}

export async function getOrgsByUnidadeAndMonth(unidadeCode: string, ano: number, mes: string) {
  const db = await getDb();
  if (!db) return [];
  const { sql } = await import("drizzle-orm");
  const releasedKeys = await getReleasedCompetenceKeys();
  if (!releasedKeys.has(competenciaMesAnoToKey(mes, ano) || "")) return [];

  // Get orgs with receita, GMV and ESN for this unidade/month
  const [rows] = await db.execute(sql`
    SELECT 
      o.organizacao_id,
      o.organizacao as nome,
      COALESCE(SUM(rc.valor), 0) as faturamento,
      (
        SELECT COALESCE(SUM(g.valor), 0)
        FROM gmv_hub g
        WHERE g.tenant_id = o.tenant_id
          AND g.ano = ${ano} AND g.mes = ${mes}
      ) as gmv,
      (
        SELECT ci.nome
        FROM contatos_internos ci
        INNER JOIN contatos_internos_clientes cic ON cic.contato_interno_id = ci.id
        WHERE cic.codigo_t = o.codigo_t AND ci.cargo = 'ESN'
        LIMIT 1
      ) as esn_nome
    FROM receita_contabil rc
    INNER JOIN clientes c ON c.codigo_t = rc.codigo_t
    INNER JOIN organizacoes o ON o.codigo_t = rc.codigo_t
    WHERE c.unidade_venda_code = ${unidadeCode}
      AND rc.ano = ${ano} AND rc.mes = ${mes}
    GROUP BY o.organizacao_id, o.organizacao, o.tenant_id, o.codigo_t
    ORDER BY faturamento DESC
  `) as any;

  return rows.map((r: any) => ({
    organizacaoId: r.organizacao_id,
    nome: r.nome,
    faturamento: Number(r.faturamento) || 0,
    gmv: Number(r.gmv) || 0,
    esnNome: r.esn_nome || null,
  }));
}

export async function getContatosInternosComClientesByUnidade(unidadeCode: string) {
  const db = await getDb();
  if (!db) return [];
  const { sql } = await import("drizzle-orm");

  // Only show contatos that have at least one org ativa (contrato/receita/GMV)
  const [rows] = await db.execute(sql`
    SELECT 
      ci.id,
      ci.email,
      ci.nome,
      ci.telefone,
      ci.tipo,
      ci.cargo,
      COUNT(DISTINCT CASE WHEN (
        EXISTS (SELECT 1 FROM contratos ct WHERE ct.codigo_t = cic.codigo_t AND ct.status_contrato = 'Ativo')
        OR EXISTS (SELECT 1 FROM receita_contabil rc WHERE rc.codigo_t = cic.codigo_t)
        OR EXISTS (SELECT 1 FROM gmv_hub g INNER JOIN organizacoes o ON CAST(o.tenant_id AS CHAR) = CAST(g.tenant_id AS CHAR) WHERE o.codigo_t = cic.codigo_t)
      ) THEN cic.codigo_t END) as num_clientes,
      COUNT(DISTINCT CASE WHEN (
        EXISTS (SELECT 1 FROM contratos ct WHERE ct.codigo_t = cic.codigo_t AND ct.status_contrato = 'Ativo')
        OR EXISTS (SELECT 1 FROM receita_contabil rc WHERE rc.codigo_t = cic.codigo_t)
        OR EXISTS (SELECT 1 FROM gmv_hub g INNER JOIN organizacoes o ON CAST(o.tenant_id AS CHAR) = CAST(g.tenant_id AS CHAR) WHERE o.codigo_t = cic.codigo_t)
      ) THEN (SELECT o2.organizacao_id FROM organizacoes o2 WHERE o2.codigo_t = cic.codigo_t LIMIT 1) END) as num_organizacoes
    FROM contatos_internos ci
    LEFT JOIN contatos_internos_clientes cic ON cic.contato_interno_id = ci.id
    WHERE ci.unidade_venda_code = ${unidadeCode}
    GROUP BY ci.id, ci.email, ci.nome, ci.telefone, ci.tipo, ci.cargo
    HAVING num_clientes > 0
    ORDER BY num_clientes DESC, ci.nome ASC
  `) as any;

  return rows.map((r: any) => ({
    id: r.id,
    email: r.email,
    nome: r.nome,
    telefone: r.telefone,
    tipo: r.tipo,
    cargo: r.cargo,
    numClientes: Number(r.num_clientes),
    numOrganizacoes: Number(r.num_organizacoes),
  }));
}

export async function searchUnidadesByContatoOrName(query: string) {
  const db = await getDb();
  if (!db) return [];
  const { sql } = await import("drizzle-orm");

  if (!query || query.trim().length < 2) return [];

  const searchTerm = `%${query.trim()}%`;

  // Search unidades by name OR by contato interno name/email
  const [rows] = await db.execute(sql`
    SELECT DISTINCT uv.code, uv.name
    FROM unidades_venda uv
    WHERE uv.name LIKE ${searchTerm}
       OR uv.code IN (
         SELECT ci.unidade_venda_code 
         FROM contatos_internos ci 
         WHERE ci.nome LIKE ${searchTerm} OR ci.email LIKE ${searchTerm}
       )
    ORDER BY uv.name
  `) as any;

  return rows.map((r: any) => ({
    code: r.code,
    name: r.name,
  }));
}


// ==================== ORGANIZAÇÕES ATIVAS POR MÊS (RECEITA OU FATURAMENTO) ====================

/**
 * Organizações ativas por mês baseado em receita contábil, faturamento ou GMV no período.
 * Filtra APENAS clientes que possuem contratos/faturamento com produto "HUB" (via tabela planos).
 * Critério: organização vinculada a cliente que teve receita_contabil.valor > 0 no mês
 *           OU faturamento (totvs_faturamento) com competência efetiva no mês
 *           OU, opcionalmente, GMV > 0 no mês (via vendas_diarias pelo tenant_id da organização).
 * Retorna: [{ mes: string, ano: number, ativos: number }]
 */
export async function getOrgsAtivasPorMesReceitaFat(includeGmv = true) {
  const db = await getDb();
  if (!db) return [];

  const excecoesSet = await getExcecoesCompetenciaSet();
  const competEfetiva = buildCompetenciaEfetivaSQL(excecoesSet);

  // Gerar lista de meses de Jan/2026 até o mês atual
  const mesesNomes = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  const mesesUpper = ['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  const periods: { mes: string; ano: number; mesNum: number }[] = [];
  for (let ano = 2026; ano <= currentYear; ano++) {
    const endMonth = ano === currentYear ? currentMonth : 12;
    for (let m = 1; m <= endMonth; m++) {
      periods.push({ mes: mesesNomes[m - 1], ano, mesNum: m });
    }
  }

  if (periods.length === 0) return [];

  const results: { mes: string; ano: number; ativos: number }[] = [];

  for (const period of periods) {
    const { mes, ano, mesNum } = period;
    const competMes = `${String(mesNum).padStart(2, '0')}/${ano}`;
    const mesUpperStr = mesesUpper[mesNum - 1];
    const gmvUnion = includeGmv ? `
        UNION
        -- Critério 3: GMV > 0 no mês (via vendas_diarias pelo tenant_id da organização)
        SELECT DISTINCT o2.organizacao_id as org_id
        FROM vendas_diarias vd
        JOIN organizacoes o2 ON o2.tenant_id = vd.tenant_id
        WHERE DATE_FORMAT(vd.dia, '%Y-%m') = '${ano}-${String(mesNum).padStart(2, '0')}'
        AND vd.gmv_total_rateado > 0
        AND o2.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
    ` : '';

    const countResult = await db.execute(sql.raw(`
      SELECT COUNT(DISTINCT org_id) as total FROM (
        -- Via clientes com receita/faturamento HUB
        SELECT DISTINCT o.organizacao_id as org_id
        FROM (
          -- Critério 1: Receita contábil no mês (cliente com contrato/faturamento de produto HUB)
          SELECT DISTINCT rc.codigo_t
          FROM receita_contabil rc
          WHERE rc.mes = '${mesUpperStr}' AND rc.ano = ${ano}
          AND CAST(rc.valor AS DECIMAL(14,2)) > 0
          AND (
            EXISTS (SELECT 1 FROM contratos ct JOIN planos p ON p.codigo_produto = ct.codigo_produto WHERE ct.codigo_t = rc.codigo_t AND p.produto = 'HUB')
            OR EXISTS (SELECT 1 FROM totvs_faturamento tf2 JOIN planos p2 ON p2.codigo_produto = tf2.produto WHERE tf2.cliente_fatu = rc.codigo_t AND p2.produto = 'HUB')
          )
          UNION
          -- Critério 2: Faturamento com competência efetiva no mês (produto HUB)
          SELECT DISTINCT tf.cliente_fatu as codigo_t
          FROM totvs_faturamento tf
          JOIN planos p ON p.codigo_produto = tf.produto AND p.produto = 'HUB'
          WHERE CAST(tf.val_total AS DECIMAL(14,2)) > 0
          AND ${buildDuplicateExclusionSQL('tf')}
          AND (${competEfetiva}) = '${competMes}'
        ) clientes_ativos
        JOIN organizacoes o ON o.codigo_t = clientes_ativos.codigo_t
        WHERE o.tenant_id IS NOT NULL
        AND o.tenant_id NOT IN (SELECT tenant_id FROM test_tenants)
        ${gmvUnion}
      ) all_orgs
    `));

    const total = Number((countResult as any)[0]?.[0]?.total || 0);
    results.push({ mes, ano, ativos: total });
  }

  return results;
}

// ==================== ERPs ATIVOS POR MÊS (CLIENTES COM RECEITA OU FATURAMENTO) ====================

/**
 * ERPs ativos por mês = número de clientes distintos (codigo_t / cliente_fatu)
 * que tiveram receita contábil > 0 OU faturamento com competência efetiva no mês.
 * Filtra APENAS clientes com contratos/faturamento de produto "ERP" (via tabela planos).
 * NÃO depende de ter organização vinculada.
 * Retorna: [{ mes: string, ano: number, ativos: number }]
 */
export async function getErpsAtivosPorMes() {
  const db = await getDb();
  if (!db) return [];

  const excecoesSet = await getExcecoesCompetenciaSet();
  const competEfetiva = buildCompetenciaEfetivaSQL(excecoesSet);

  const mesesNomes = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  const mesesUpper = ['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  const periods: { mes: string; ano: number; mesNum: number }[] = [];
  for (let ano = 2026; ano <= currentYear; ano++) {
    const endMonth = ano === currentYear ? currentMonth : 12;
    for (let m = 1; m <= endMonth; m++) {
      periods.push({ mes: mesesNomes[m - 1], ano, mesNum: m });
    }
  }

  if (periods.length === 0) return [];

  const results: { mes: string; ano: number; ativos: number }[] = [];

  for (const period of periods) {
    const { mes, ano, mesNum } = period;
    const competMes = `${String(mesNum).padStart(2, '0')}/${ano}`;
    const mesUpperStr = mesesUpper[mesNum - 1];

    const countResult = await db.execute(sql.raw(`
      SELECT COUNT(*) as total FROM (
        -- Critério 1: Receita contábil no mês (cliente com contrato/faturamento de produto ERP)
        SELECT DISTINCT rc.codigo_t
        FROM receita_contabil rc
        WHERE rc.mes = '${mesUpperStr}' AND rc.ano = ${ano}
        AND CAST(rc.valor AS DECIMAL(14,2)) > 0
        AND (
          EXISTS (SELECT 1 FROM contratos ct JOIN planos p ON p.codigo_produto = ct.codigo_produto WHERE ct.codigo_t = rc.codigo_t AND p.produto = 'ERP')
          OR EXISTS (SELECT 1 FROM totvs_faturamento tf2 JOIN planos p2 ON p2.codigo_produto = tf2.produto WHERE tf2.cliente_fatu = rc.codigo_t AND p2.produto = 'ERP')
        )
        UNION
        -- Critério 2: Faturamento com competência efetiva no mês (produto ERP)
        SELECT DISTINCT tf.cliente_fatu as codigo_t
        FROM totvs_faturamento tf
        JOIN planos p ON p.codigo_produto = tf.produto AND p.produto = 'ERP'
        WHERE CAST(tf.val_total AS DECIMAL(14,2)) > 0
        AND ${buildDuplicateExclusionSQL('tf')}
        AND (${competEfetiva}) = '${competMes}'
      ) clientes_ativos
    `));

    const total = Number((countResult as any)[0]?.[0]?.total || 0);
    results.push({ mes, ano, ativos: total });
  }

  return results;
}
