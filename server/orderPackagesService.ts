import { TRPCError } from "@trpc/server";
import {
  buildOrderPackagePreview,
  parseOrderPackageImport,
  type OrderPackageImportRow,
  type OrderPackagePreview,
} from "../shared/orderPackages";
import type {
  OrderPackageRepository,
  NewOrderPackageRecord,
} from "./orderPackagesRepository";

export type OrderPackageActor = {
  id: number;
  name: string | null;
  email: string | null;
};
export type OrderPackageExpectedRevision = {
  organizacaoId: string;
  revisionId: number | null;
};

const conflict = () =>
  new TRPCError({
    code: "CONFLICT",
    message:
      "O pacote ou vínculo foi alterado desde a consulta. Atualize os dados e confira novamente antes de salvar.",
  });
const audit = (actor: OrderPackageActor) => ({
  actorUserId: actor.id,
  actorName: actor.name || actor.email || `Usuário #${actor.id}`,
  actorEmail: actor.email,
});

async function previewParsed(
  repo: OrderPackageRepository,
  rows: OrderPackageImportRow[],
  lock = false
): Promise<OrderPackagePreview> {
  const valid = rows.filter(row => !row.error);
  const links = await repo.findLinks(
    [
      ...new Set(
        valid.flatMap(row => (row.organizacaoId ? [row.organizacaoId] : []))
      ),
    ].sort(),
    [
      ...new Set(valid.flatMap(row => (row.codigoT ? [row.codigoT] : []))),
    ].sort(),
    lock
  );
  const latest = await repo.latest([
    ...new Set(links.map(link => link.organizacaoId)),
  ]);
  return buildOrderPackagePreview(rows, links, latest);
}

export async function previewOrderPackageImport(
  repo: OrderPackageRepository,
  text: string
) {
  return previewParsed(repo, parseOrderPackageImport(text));
}

/** Must execute inside withOrderPackageTransaction. No UPDATE/DELETE to history. */
export async function appendOrderPackage(
  repo: OrderPackageRepository,
  input: {
    organizacaoId: string;
    orders: number;
    expectedRevisionId: number | null;
  },
  actor: OrderPackageActor
) {
  const links = await repo.findLinks([input.organizacaoId], [], true);
  if (!links.length)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Organização não encontrada.",
    });
  const organizacaoId = links[0].organizacaoId;
  const current =
    (await repo.latest([organizacaoId])).get(organizacaoId.toLowerCase()) ??
    null;
  // Idempotent repeated save: no duplicate version and no forged audit event.
  if (current?.orders === input.orders) return { changed: false, current };
  if ((current?.id ?? null) !== input.expectedRevisionId) throw conflict();
  await repo.insert([
    {
      organizacaoId,
      orders: input.orders,
      previousOrders: current?.orders ?? null,
      ...audit(actor),
      source: "manual",
      createdAt: Date.now(),
    },
  ]);
  return {
    changed: true,
    current:
      (await repo.latest([organizacaoId])).get(organizacaoId.toLowerCase()) ??
      null,
  };
}

/** Re-resolve identifiers under lock; stale preview can never overwrite newer history. */
export async function commitOrderPackageImport(
  repo: OrderPackageRepository,
  input: { text: string; expectedRevisions: OrderPackageExpectedRevision[] },
  actor: OrderPackageActor
) {
  const preview = await previewParsed(
    repo,
    parseOrderPackageImport(input.text),
    true
  );
  const expected = new Map<string, number | null>();
  for (const row of input.expectedRevisions) {
    const id = row.organizacaoId.toLowerCase();
    if (expected.has(id))
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Organização repetida na lista de revisões.",
      });
    expected.set(id, row.revisionId);
  }
  const additions: NewOrderPackageRecord[] = [];
  const now = Date.now();
  for (const row of preview.rows) {
    if (row.status !== "ready") continue;
    const organizacaoId = row.organizacaoId!;
    const id = organizacaoId.toLowerCase();
    if (!expected.has(id) || expected.get(id) !== row.expectedRevisionId)
      throw conflict();
    additions.push({
      organizacaoId,
      orders: row.orders!,
      previousOrders: row.previousOrders,
      ...audit(actor),
      source: "import",
      createdAt: now,
    });
  }
  // A single insert in the transaction: any persistence failure rolls back ALL additions.
  await repo.insert(additions);
  return {
    inserted: additions.length,
    unchanged: preview.unchangedCount,
    duplicates: preview.duplicateCount,
    errors: preview.rows
      .filter(row => row.status === "error")
      .map(row => ({ line: row.line, message: row.message })),
    total: preview.rows.length,
  };
}
