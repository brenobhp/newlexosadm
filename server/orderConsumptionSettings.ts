import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import {
  organizacoes,
  organizationConsumptionSettings as settings,
} from "../drizzle/schema";
import { getDefaultCycle, type Cycle } from "../shared/orderConsumptionCycle";
import {
  normalizeOrganizationChannel,
  type OrganizationChannel,
} from "../shared/organizationChannel";
import { canManageOrderPackages } from "../shared/orderPackages";
import { protectedProcedure, router } from "./_core/trpc";
import { getDb } from "./db";
import type { IntegrationAuthenticatedRequest } from "./integrationApiAuth";
import { INTEGRATION_TOKEN_PREFIX } from "./integrationKeys";

type Database = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Executor = Pick<Database, "select" | "insert" | "update" | "delete">;
export type ConsumptionSettingsRecord = typeof settings.$inferSelect;
export type ConsumptionOrganizationLink = {
  organizacaoId: string;
  canal: string;
};
export type EffectiveConsumptionSettings = {
  organizacaoId: string;
  channel: OrganizationChannel;
  cycle: Cycle;
  defaultCycle: Cycle;
  isCustom: boolean;
  /** Opaque CAS token; null means there is no override row. */
  expectedRevision: string | null;
  userId: number | null;
  updatedAt: Date | null;
};

export interface OrderConsumptionSettingsRepository {
  findLinks(id: string, lock?: boolean): Promise<ConsumptionOrganizationLink[]>;
  findOverride(
    id: string,
    lock?: boolean
  ): Promise<ConsumptionSettingsRecord | null>;
  insert(record: ConsumptionSettingsRecord): Promise<void>;
  replace(
    record: ConsumptionSettingsRecord,
    expectedRevision: string
  ): Promise<boolean>;
  remove(id: string, expectedRevision: string): Promise<boolean>;
}

export function createOrderConsumptionSettingsRepository(
  db: Executor
): OrderConsumptionSettingsRepository {
  return {
    async findLinks(id, lock = false) {
      const query = db
        .select({
          organizacaoId: organizacoes.organizacaoId,
          canal: organizacoes.canal,
        })
        .from(organizacoes)
        // Resolve every Código T of the same logical organization, including legacy casing/spaces.
        .where(
          sql`lower(trim(${organizacoes.organizacaoId})) = ${id.trim().toLowerCase()}`
        )
        .orderBy(asc(organizacoes.id));
      return lock ? query.for("update") : query;
    },
    async findOverride(id, lock = false) {
      const query = db
        .select()
        .from(settings)
        .where(eq(settings.organizacaoId, id))
        .limit(1);
      const rows = await (lock ? query.for("update") : query);
      return rows[0] ?? null;
    },
    async insert(record) {
      await db.insert(settings).values(record);
    },
    async replace(record, expectedRevision) {
      const [result] = await db
        .update(settings)
        .set({
          startDay: record.startDay,
          endDay: record.endDay,
          revision: record.revision,
          userId: record.userId,
          updatedAt: record.updatedAt,
        })
        .where(
          and(
            eq(settings.organizacaoId, record.organizacaoId),
            eq(settings.revision, expectedRevision)
          )
        );
      return result.affectedRows === 1;
    },
    async remove(id, expectedRevision) {
      const [result] = await db
        .delete(settings)
        .where(
          and(
            eq(settings.organizacaoId, id),
            eq(settings.revision, expectedRevision)
          )
        );
      return result.affectedRows === 1;
    },
  };
}

export async function withOrderConsumptionSettingsRepository<T>(
  work: (repo: OrderConsumptionSettingsRepository) => Promise<T>
): Promise<T> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return work(createOrderConsumptionSettingsRepository(db));
}

export async function withOrderConsumptionSettingsTransaction<T>(
  work: (repo: OrderConsumptionSettingsRepository) => Promise<T>
): Promise<T> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.transaction(tx =>
    work(createOrderConsumptionSettingsRepository(tx))
  );
}

const organizationId = z
  .string()
  .trim()
  .min(1)
  .max(36)
  .transform(id => id.toLowerCase());
const cycleSchema = z
  .object({
    startDay: z.number().int().min(1).max(31),
    endDay: z.number().int().min(1).max(31),
  })
  .strict();
const currentInput = z.object({ organizacaoId: organizationId }).strict();
const saveInput = currentInput
  .extend({
    expectedRevision: z.string().uuid().nullable(),
    /** null is an explicit, reversible request to restore the current channel default. */
    cycle: cycleSchema.nullable(),
  })
  .strict();
export type SaveConsumptionSettingsInput = z.input<typeof saveInput>;

function effective(
  id: string,
  links: ConsumptionOrganizationLink[],
  record: ConsumptionSettingsRecord | null
): EffectiveConsumptionSettings {
  if (!links.length)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Organização não encontrada.",
    });
  // Existing canonical organization channel: ANY AR link wins, never whichever row came first.
  const channel: OrganizationChannel = links.some(
    link => normalizeOrganizationChannel(link.canal) === "AR"
  )
    ? "AR"
    : "INBOUND";
  const defaultCycle = getDefaultCycle(channel);
  return {
    organizacaoId: id,
    channel,
    cycle: record
      ? { startDay: record.startDay, endDay: record.endDay }
      : { ...defaultCycle },
    defaultCycle,
    isCustom: record !== null,
    expectedRevision: record?.revision ?? null,
    userId: record?.userId ?? null,
    updatedAt: record?.updatedAt ?? null,
  };
}

export async function getCurrentConsumptionSettings(
  repo: OrderConsumptionSettingsRepository,
  organizacaoId: string
): Promise<EffectiveConsumptionSettings> {
  const id = organizationId.parse(organizacaoId);
  // Always reread links. Defaults must follow channel changes, even after a prior save/reset.
  const links = await repo.findLinks(id);
  if (!links.length) return effective(id, links, null);
  return effective(id, links, await repo.findOverride(id));
}

function conflict(): never {
  throw new TRPCError({
    code: "CONFLICT",
    message:
      "O ciclo foi alterado por outra pessoa. Recarregue e revise antes de salvar.",
  });
}

/** Must run within withOrderConsumptionSettingsTransaction. No organization links are changed. */
export async function saveConsumptionSettings(
  repo: OrderConsumptionSettingsRepository,
  rawInput: SaveConsumptionSettingsInput,
  userId: number
): Promise<EffectiveConsumptionSettings> {
  const input = saveInput.parse(rawInput);
  const id = input.organizacaoId;
  // Lock existing organization links FIRST, serializing even the first override or a reset.
  // A locking read also avoids stale snapshots under MySQL REPEATABLE READ.
  const links = await repo.findLinks(id, true);
  if (!links.length) return effective(id, links, null);
  const previous = await repo.findOverride(id, true);
  if ((previous?.revision ?? null) !== input.expectedRevision) conflict();
  if (input.cycle === null) {
    if (previous && !(await repo.remove(id, previous.revision))) conflict();
    return effective(id, links, null);
  }
  if (
    previous &&
    previous.startDay === input.cycle.startDay &&
    previous.endDay === input.cycle.endDay
  )
    return effective(id, links, previous);
  const record: ConsumptionSettingsRecord = {
    organizacaoId: id,
    ...input.cycle,
    // UUID instead of resetting numeric revision to 1: prevents ABA after delete/recreate.
    revision: randomUUID(),
    userId,
    updatedAt: new Date(),
  };
  if (previous) {
    if (!(await repo.replace(record, previous.revision))) conflict();
  } else {
    await repo.insert(record);
  }
  return effective(id, links, record);
}

const sessionProcedure = protectedProcedure.use(({ ctx, next }) => {
  // Defense in depth; the external integration middleware also rejects all tRPC paths.
  const bearer = ctx.req.headers.authorization ?? "";
  const token = /^Bearer\s+(\S+)$/i.exec(bearer)?.[1];
  if (
    (ctx.req as IntegrationAuthenticatedRequest).integrationPrincipal ||
    token?.startsWith(INTEGRATION_TOKEN_PREFIX)
  )
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        "Credenciais de integração não acessam configurações de consumo.",
    });
  return next({ ctx });
});
const manageProcedure = sessionProcedure.use(({ ctx, next }) => {
  if (!canManageOrderPackages(ctx.user.role))
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        "Somente Administrador de Contratos ou Administrador pode alterar o ciclo de consumo.",
    });
  return next({ ctx });
});

export const orderConsumptionSettingsRouter = router({
  current: sessionProcedure
    .input(currentInput)
    .query(({ input }) =>
      withOrderConsumptionSettingsRepository(repo =>
        getCurrentConsumptionSettings(repo, input.organizacaoId)
      )
    ),
  save: manageProcedure
    .input(saveInput)
    .mutation(({ input, ctx }) =>
      withOrderConsumptionSettingsTransaction(repo =>
        saveConsumptionSettings(repo, input, ctx.user.id)
      )
    ),
});
