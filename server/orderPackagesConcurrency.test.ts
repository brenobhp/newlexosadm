import { describe, expect, it, vi } from "vitest";
import {
  appendOrderPackage,
  commitOrderPackageImport,
} from "./orderPackagesService";
import type {
  OrderPackageRepository,
  NewOrderPackageRecord,
} from "./orderPackagesRepository";
import type { OrderPackageRecord } from "../shared/orderPackages";

const actor = { id: 7, name: "Autor fake", email: null };
const links = [
  {
    id: 1,
    organizacaoId: "ORG1",
    codigoT: "T001",
    organizationName: "Organização fake",
  },
  {
    id: 2,
    organizacaoId: "ORG1",
    codigoT: "T002",
    organizationName: "Organização fake",
  },
];

/** Simulates real row locks and REPEATABLE READ snapshots, never opens a DB. */
function database() {
  const committed: OrderPackageRecord[] = [];
  const locks = new Map<number, Promise<void>>();
  const events: {
    type: string;
    tx: number;
    orgIds?: string[];
    codes?: string[];
    lock?: boolean;
  }[] = [];
  let transactionId = 0;
  let revisionId = 0;
  async function transaction<T>(
    work: (repo: OrderPackageRepository) => Promise<T>
  ): Promise<T> {
    const tx = ++transactionId;
    let snapshot: OrderPackageRecord[] | undefined;
    const staged: OrderPackageRecord[] = [];
    const releases: Array<() => void> = [];
    const acquired = new Set<number>();
    const repo: OrderPackageRepository = {
      findLinks: vi.fn(async (orgIds, codes, lock = false) => {
        const matching = links.filter(
          link =>
            orgIds.includes(link.organizacaoId) || codes.includes(link.codigoT)
        );
        events.push({ type: "links", tx, orgIds, codes, lock });
        if (lock) {
          for (const link of matching) {
            if (acquired.has(link.id)) continue;
            const previous = locks.get(link.id) ?? Promise.resolve();
            let release!: () => void;
            const own = new Promise<void>(resolve => {
              release = resolve;
            });
            locks.set(
              link.id,
              previous.then(() => own)
            );
            await previous;
            acquired.add(link.id);
            releases.push(release);
          }
        } else if (snapshot === undefined) {
          snapshot = committed.map(row => ({ ...row }));
        }
        return matching.map(({ id: _id, ...link }) => link);
      }),
      latest: vi.fn(async (orgIds, lock = false) => {
        events.push({ type: "latest", tx, orgIds, lock });
        const rows = [
          ...(lock ? committed : (snapshot ?? committed)),
          ...staged,
        ]
          .filter(row => orgIds.includes(row.organizacaoId))
          .sort((a, b) => b.id - a.id);
        const result = new Map<string, OrderPackageRecord>();
        for (const row of rows)
          if (!result.has(row.organizacaoId.toLowerCase()))
            result.set(row.organizacaoId.toLowerCase(), row);
        return result;
      }),
      history: vi.fn(async () => ({ items: [], nextCursor: null })),
      insert: vi.fn(async (rows: NewOrderPackageRecord[]) => {
        events.push({ type: "insert", tx });
        staged.push(...rows.map(row => ({ ...row, id: ++revisionId })));
      }),
    };
    try {
      const result = await work(repo);
      committed.push(...staged);
      return result;
    } finally {
      for (const release of releases.reverse()) release();
    }
  }
  const input = (text: string, revision: number | null = null) => ({
    text,
    expectedRevisions: [{ organizacaoId: "ORG1", revisionId: revision }],
  });
  const importText = (text: string, revision: number | null = null) =>
    transaction(repo =>
      commitOrderPackageImport(repo, input(text, revision), actor)
    );
  return { committed, events, transaction, importText };
}

describe("pacotes: concorrência por organização lógica sem banco real", () => {
  it("Códigos T distintos disputam lock comum; par diferente exige nova prévia", async () => {
    const db = database();
    const results = await Promise.allSettled([
      db.importText("T001\t\t100\t500"),
      db.importText("T002\t\t100\t600"),
    ]);
    expect(
      results.filter(result => result.status === "fulfilled")
    ).toHaveLength(1);
    expect(
      results.filter(result => result.status === "rejected")
    ).toMatchObject([{ reason: { code: "CONFLICT" } }]);
    expect(db.committed).toHaveLength(1);
    expect(db.committed[0]).toMatchObject({
      previousOrders: null,
      previousFullOrders: null,
    });
    expect(
      db.events.filter(
        event =>
          event.type === "links" && event.lock && event.codes?.length === 0
      )
    ).toEqual([
      { type: "links", tx: 1, orgIds: ["ORG1"], codes: [], lock: true },
      { type: "links", tx: 2, orgIds: ["ORG1"], codes: [], lock: true },
    ]);
    expect(
      db.events
        .filter(event => event.type === "latest")
        .every(event => event.lock)
    ).toBe(true);
  });
  it("par igual por dois códigos gera somente uma versão, segunda tentativa é idempotente", async () => {
    const db = database();
    const results = await Promise.all([
      db.importText("T001\t\t\t0"),
      db.importText("T002\t\t\t0"),
    ]);
    expect(results.map(result => result.inserted).sort()).toEqual([0, 1]);
    expect(results.map(result => result.unchanged).sort()).toEqual([0, 1]);
    expect(db.committed).toHaveLength(1);
    expect(db.committed[0]).toMatchObject({ orders: null, fullOrders: 0 });
  });
  it("snapshot aberto na resolução não permite ignorar versão confirmada por outra transação", async () => {
    const db = database();
    const results = await Promise.allSettled([
      db.importText("T001\t\t100"),
      db.importText("T002\t\t200"),
    ]);
    expect(
      results.filter(result => result.status === "fulfilled")
    ).toHaveLength(1);
    expect(db.committed).toHaveLength(1);
    expect(db.events.filter(event => event.type === "latest")).toMatchObject([
      { lock: true },
      { lock: true },
    ]);
  });
  it("edição manual e importação por código compartilham bloqueio", async () => {
    const db = database();
    const results = await Promise.allSettled([
      db.importText("T002\t\t100\t500"),
      db.transaction(repo =>
        appendOrderPackage(
          repo,
          {
            organizacaoId: "ORG1",
            orders: 100,
            fullOrders: 600,
            expectedRevisionId: null,
          },
          actor
        )
      ),
    ]);
    expect(
      results.filter(result => result.status === "fulfilled")
    ).toHaveLength(1);
    expect(
      results.filter(result => result.status === "rejected")
    ).toMatchObject([{ reason: { code: "CONFLICT" } }]);
    expect(db.committed).toHaveLength(1);
  });
  it("salvar após nova prévia registra anterior real em ambos os campos", async () => {
    const db = database();
    await db.importText("T001\t\t100\t500");
    await db.importText("T002\t\t\t600", db.committed[0].id);
    expect(db.committed).toHaveLength(2);
    expect(db.committed[1]).toMatchObject({
      orders: null,
      fullOrders: 600,
      previousOrders: 100,
      previousFullOrders: 500,
    });
  });
});

describe("pacotes: revalidação de vínculos em leitura atual", () => {
  const original = {
    organizacaoId: "ORG1",
    codigoT: "T001",
    organizationName: "Org inicial",
  };
  const extra = {
    organizacaoId: "ORG2",
    codigoT: "T001",
    organizationName: "Org nova",
  };
  function moving(currentLinks: (typeof original)[], firstLinks = [original]) {
    const repo: OrderPackageRepository = {
      findLinks: vi
        .fn()
        .mockResolvedValueOnce(firstLinks)
        .mockResolvedValueOnce([original])
        .mockResolvedValueOnce(currentLinks),
      latest: vi.fn(async () => new Map()),
      history: vi.fn(async () => ({ items: [], nextCursor: null })),
      insert: vi.fn(async () => undefined),
    };
    return repo;
  }
  it("novo vínculo em outra organização depois da resolução invalida todo commit", async () => {
    const repo = moving([original, extra]);
    await expect(
      commitOrderPackageImport(
        repo,
        {
          text: "T001\t\t100\t500",
          expectedRevisions: [{ organizacaoId: "ORG1", revisionId: null }],
        },
        actor
      )
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(repo.findLinks).toHaveBeenNthCalledWith(2, ["ORG1"], [], true);
    expect(repo.findLinks).toHaveBeenNthCalledWith(3, [], ["T001"], true);
    expect(repo.insert).not.toHaveBeenCalled();
    expect(repo.latest).not.toHaveBeenCalled();
  });
  it("código transferido a organização não bloqueada exige nova prévia", async () => {
    const repo = moving([extra]);
    await expect(
      commitOrderPackageImport(
        repo,
        {
          text: "T001\t\t\t500",
          expectedRevisions: [{ organizacaoId: "ORG1", revisionId: null }],
        },
        actor
      )
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(repo.insert).not.toHaveBeenCalled();
  });
  it("vínculo removido não grava no org inicialmente encontrado", async () => {
    const repo = moving([]);
    const result = await commitOrderPackageImport(
      repo,
      {
        text: "T001\t\t\t500",
        expectedRevisions: [{ organizacaoId: "ORG1", revisionId: null }],
      },
      actor
    );
    expect(result).toMatchObject({
      inserted: 0,
      errors: [
        { line: 1, message: expect.stringContaining("sem organização") },
      ],
    });
    expect(repo.insert).toHaveBeenCalledWith([]);
  });
});
