import type { AnyRouter } from "@trpc/server";
import { createExpressMiddleware } from "@trpc/server/adapters/express";

type TrpcHttpOptions = Parameters<typeof createExpressMiddleware<AnyRouter>>[0];

export function createTrpcHttpMiddleware(options: TrpcHttpOptions) {
  return createExpressMiddleware({
    ...options,
    // Permite consultas por POST, usado quando a entrada não cabe na URL.
    // Mutations continuam aceitas somente por POST.
    allowMethodOverride: true,
  });
}
