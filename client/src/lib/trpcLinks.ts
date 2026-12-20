import { httpBatchLink, httpLink, splitLink, type TRPCLink } from "@trpc/client";
import superjson from "superjson";
import type { AppRouter } from "../../../server/routers";

// Consultas com entrada grande demais para a URL: em GET, um lote de 1000 IDs
// passa do limite de cabeçalho do Node (16 KB) e o servidor responde 431.
const POST_QUERY_PATHS = new Set(["orderPackages.currentForExport"]);

function fetchWithCredentials(input: RequestInfo | URL, init?: RequestInit) {
  return globalThis.fetch(input, { ...(init ?? {}), credentials: "include" });
}

export function createTrpcLinks(url = "/api/trpc"): TRPCLink<AppRouter>[] {
  const options = { url, transformer: superjson, fetch: fetchWithCredentials };
  return [
    splitLink({
      condition(op) {
        // Use non-batched link for import mutations (large payloads)
        return op.type === "mutation" && op.path.startsWith("importacao.");
      },
      true: httpLink(options),
      false: splitLink({
        condition(op) {
          return op.type === "query" && POST_QUERY_PATHS.has(op.path);
        },
        true: httpLink({ ...options, methodOverride: "POST" }),
        false: httpBatchLink(options),
      }),
    }),
  ];
}
