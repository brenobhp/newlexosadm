import {
  asc,
  desc,
  eq,
  getTableColumns,
  inArray,
  lt,
  or,
  sql,
  and,
} from "drizzle-orm";
import {
  organizacoes,
  organizationOrderPackageHistory as history,
} from "../drizzle/schema";
import type {
  OrderPackageOrganizationLink,
  OrderPackageRecord,
} from "../shared/orderPackages";
import { getDb } from "./db";

type Database = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Executor = Pick<Database, "select" | "insert">;
export type NewOrderPackageRecord = Omit<OrderPackageRecord, "id">;

export interface OrderPackageRepository {
  findLinks(
    organizationIds: string[],
    clientCodes: string[],
    lock?: boolean
  ): Promise<OrderPackageOrganizationLink[]>;
  latest(
    organizationIds: string[],
    lock?: boolean
  ): Promise<Map<string, OrderPackageRecord>>;
  history(
    organizacaoId: string,
    cursor: number | undefined,
    limit: number
  ): Promise<{ items: OrderPackageRecord[]; nextCursor: number | null }>;
  insert(records: NewOrderPackageRecord[]): Promise<void>;
}

export function createOrderPackageRepository(
  db: Executor
): OrderPackageRepository {
  return {
    async findLinks(organizationIds, clientCodes, lock = false) {
      const conditions = [];
      if (organizationIds.length)
        conditions.push(inArray(organizacoes.organizacaoId, organizationIds));
      if (clientCodes.length)
        conditions.push(inArray(organizacoes.codigoT, clientCodes));
      if (!conditions.length) return [];
      const query = db
        .select({
          organizacaoId: organizacoes.organizacaoId,
          codigoT: organizacoes.codigoT,
          organizationName: organizacoes.organizacao,
        })
        .from(organizacoes)
        .where(or(...conditions))
        .orderBy(asc(organizacoes.id));
      // Lock existing organization links, including organizations with no history yet.
      // This does not update links or financial data; all writes are new history rows.
      return lock ? query.for("update") : query;
    },
    async latest(organizationIds, lock = false) {
      if (!organizationIds.length) return new Map();
      if (lock) {
        // Locking reads see the latest committed revision, not an earlier transaction
        // snapshot opened by identifier resolution. Organization links are locked first.
        const rows = await db
          .select()
          .from(history)
          .where(inArray(history.organizacaoId, organizationIds))
          .orderBy(desc(history.id))
          .for("update");
        const result = new Map<string, OrderPackageRecord>();
        for (const row of rows) {
          const id = row.organizacaoId.toLowerCase();
          if (!result.has(id)) result.set(id, row);
        }
        return result;
      }
      const latest = db
        .select({ id: sql<number>`MAX(${history.id})`.as("max_id") })
        .from(history)
        .where(inArray(history.organizacaoId, organizationIds))
        .groupBy(history.organizacaoId)
        .as("latest_package");
      const rows = await db
        .select(getTableColumns(history))
        .from(history)
        .innerJoin(latest, eq(history.id, latest.id));
      return new Map(rows.map(row => [row.organizacaoId.toLowerCase(), row]));
    },
    async history(organizacaoId, cursor, limit) {
      const rows = await db
        .select()
        .from(history)
        .where(
          and(
            eq(history.organizacaoId, organizacaoId),
            cursor === undefined ? undefined : lt(history.id, cursor)
          )
        )
        .orderBy(desc(history.id))
        .limit(limit + 1);
      const items = rows.slice(0, limit);
      return {
        items,
        nextCursor: rows.length > limit ? items[items.length - 1].id : null,
      };
    },
    async insert(records) {
      if (records.length) await db.insert(history).values(records);
    },
  };
}

export async function withOrderPackageRepository<T>(
  work: (repo: OrderPackageRepository) => Promise<T>
): Promise<T> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return work(createOrderPackageRepository(db));
}

export async function withOrderPackageTransaction<T>(
  work: (repo: OrderPackageRepository) => Promise<T>
): Promise<T> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.transaction(tx => work(createOrderPackageRepository(tx)));
}
