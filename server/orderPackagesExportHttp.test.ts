import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createTRPCClient } from "@trpc/client";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTrpcLinks } from "../client/src/lib/trpcLinks";
import { MAX_PACKAGE_EXPORT_BATCH_ROWS } from "../shared/orderPackages";
import type { AppRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import { router } from "./_core/trpc";
import { createTrpcHttpMiddleware } from "./_core/trpcHttp";

const calls = vi.hoisted(() => ({ latest: vi.fn(), transaction: vi.fn() }));
vi.mock("./orderPackagesRepository", () => ({
  withOrderPackageRepository: (work: (repo: unknown) => unknown) =>
    work({ latest: calls.latest }),
  withOrderPackageTransaction: calls.transaction,
}));
import { orderPackagesRouter } from "./orderPackagesRouter";

// Usa os links reais do cliente e o middleware real da API sobre um servidor
// HTTP, porque o limite de cabeçalho (431) só existe nessa camada.
describe("pacotes: Copiar tudo pela camada HTTP", () => {
  let server: Server;
  let url: string;
  let role: "admin" | "viewer";
  const requests: { method?: string; path: string; urlLength: number }[] = [];

  beforeAll(async () => {
    const app = express();
    app.use(express.json({ limit: "50mb" }));
    app.use((req, _res, next) => {
      requests.push({ method: req.method, path: req.path, urlLength: req.originalUrl.length });
      next();
    });
    app.use(
      "/api/trpc",
      createTrpcHttpMiddleware({
        router: router({ orderPackages: orderPackagesRouter }),
        createContext: ({ req, res }) =>
          ({ req, res, user: { id: 2, role } }) as TrpcContext,
      })
    );
    server = createServer(app);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/trpc`;
  });
  afterAll(() => new Promise(resolve => server.close(resolve)));
  beforeEach(() => {
    vi.resetAllMocks();
    requests.length = 0;
    role = "admin";
    calls.latest.mockResolvedValue(new Map());
  });

  const client = () => createTRPCClient<AppRouter>({ links: createTrpcLinks(url) });

  it("aceita um lote completo de UUIDs sem estourar o limite de cabeçalho", async () => {
    const ids = Array.from({ length: MAX_PACKAGE_EXPORT_BATCH_ROWS }, () => randomUUID());
    calls.latest.mockResolvedValue(new Map([[ids[999], { orders: 1500, fullOrders: 0 }]]));

    const result = await client().orderPackages.currentForExport.query({ organizacaoIds: ids });

    expect(calls.latest.mock.calls).toEqual([[ids]]);
    expect(Object.keys(result)).toHaveLength(1000);
    expect(result[ids[999]]).toEqual({ orders: 1500, fullOrders: 0 });
    expect(result[ids[0]]).toEqual({ orders: null, fullOrders: null });
    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe("POST");
    expect(requests[0].urlLength).toBeLessThan(200);
  });

  it("mantém viewer bloqueado também por POST", async () => {
    role = "viewer";
    await expect(
      client().orderPackages.currentForExport.query({ organizacaoIds: [randomUUID()] })
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    expect(calls.latest).not.toHaveBeenCalled();
  });

  it("mantém as demais consultas em GET", async () => {
    await client().orderPackages.current.query({ organizacaoId: "org-1" }).catch(() => {});
    expect(requests.map(request => request.method)).toEqual(["GET"]);
  });
});
