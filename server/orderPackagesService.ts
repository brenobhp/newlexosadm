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
  const orgIds = [
    ...new Set(
      valid.flatMap(row => (row.organizacaoId ? [row.organizacaoId] : []))
    ),
  ].sort();
  const codes = [
    ...new Set(valid.flatMap(row => (row.codigoT ? [row.codigoT] : []))),
  ].sort();
  let links = await repo.findLinks(orgIds, codes, false);
  if (lock) {
    // Different client codes can resolve to different link rows for the SAME org.
    // Lock all its links by logical orgId, never only the submitted client code.
    const canonicalIds = [
      ...new Set(links.map(link => link.organizacaoId)),
    ].sort();
    await repo.findLinks(canonicalIds, [], true);
    // Re-read submitted identifiers too: a code may have gained another org since
    // resolution. Never silently narrow ambiguity to only the initially found orgs.
    links = await repo.findLinks(orgIds, codes, true);
    const known = new Set(canonicalIds.map(id => id.toLowerCase()));
    if (links.some(link => !known.has(link.organizacaoId.toLowerCase())))
      throw conflict();
  }
  const latest = await repo.latest(
    [...new Set(links.map(link => link.organizacaoId))],
    lock
  );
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
    orders: number | null;
    fullOrders?: number | null;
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
    (await repo.latest([organizacaoId], true)).get(
      organizacaoId.toLowerCase()
    ) ?? null;
  // Legacy callers that do not send Full must never erase an existing allowance.
  const fullOrders =
    input.fullOrders === undefined
      ? (current?.fullOrders ?? null)
      : input.fullOrders;
  if (input.orders === null && fullOrders === null)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Informe ao menos um pacote: Coleta ou Full.",
    });
  // Idempotent repeated save: no duplicate version and no forged audit event.
  if (
    current &&
    current.orders === input.orders &&
    current.fullOrders === fullOrders
  )
    return { changed: false, current };
  if ((current?.id ?? null) !== input.expectedRevisionId) throw conflict();
  await repo.insert([
    {
      organizacaoId,
      orders: input.orders,
      previousOrders: current?.orders ?? null,
      fullOrders,
      previousFullOrders: current?.fullOrders ?? null,
      ...audit(actor),
      source: "manual",
      createdAt: Date.now(),
    },
  ]);
  return {
    changed: true,
    current:
      (await repo.latest([organizacaoId], true)).get(
        organizacaoId.toLowerCase()
      ) ?? null,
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
      orders: row.orders,
      previousOrders: row.previousOrders,
      fullOrders: row.fullOrders,
      previousFullOrders: row.previousFullOrders,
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
