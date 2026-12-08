import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  canManageOrderPackages,
  MAX_PACKAGE_EXPORT_BATCH_ROWS,
  MAX_PACKAGE_IMPORT_CHARS,
  MAX_PACKAGE_IMPORT_ROWS,
  MAX_PACKAGE_ORDERS,
  OrderPackageInputError,
} from "../shared/orderPackages";
import { protectedProcedure, router } from "./_core/trpc";
import {
  withOrderPackageRepository,
  withOrderPackageTransaction,
} from "./orderPackagesRepository";
import {
  appendOrderPackage,
  commitOrderPackageImport,
  previewOrderPackageImport,
} from "./orderPackagesService";

const manageProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (!canManageOrderPackages(ctx.user.role)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        "Somente Administrador de Contratos ou Administrador pode alterar pacotes de pedidos.",
    });
  }
  return next({ ctx });
});
const exportProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user.role === "viewer") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Seu perfil não permite copiar ou exportar dados",
    });
  }
  return next({ ctx });
});
const organizationId = z.string().trim().min(1).max(36);
const revisionId = z.number().int().positive().nullable();
const packageOrders = z
  .number()
  .int()
  .min(0)
  .max(MAX_PACKAGE_ORDERS)
  .nullable();
const textInput = z.object({
  text: z.string().min(1).max(MAX_PACKAGE_IMPORT_CHARS),
});
async function validated<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof OrderPackageInputError)
      throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
    throw error;
  }
}

export const orderPackagesRouter = router({
  current: protectedProcedure
    .input(z.object({ organizacaoId: organizationId }))
    .query(({ input }) =>
      withOrderPackageRepository(
        async repo =>
          (await repo.latest([input.organizacaoId])).get(
            input.organizacaoId.toLowerCase()
          ) ?? null
      )
    ),
  currentForExport: exportProcedure
    .input(
      z.object({
        organizacaoIds: z
          .array(organizationId)
          .max(MAX_PACKAGE_EXPORT_BATCH_ROWS),
      })
    )
    .query(({ input }) => {
      const ids = [
        ...new Set(input.organizacaoIds.map(id => id.toLowerCase())),
      ];
      if (!ids.length) return {};
      return withOrderPackageRepository(async repo => {
        const latest = await repo.latest(ids);
        return Object.fromEntries(
          ids.map(id => {
            const current = latest.get(id);
            return [
              id,
              {
                orders: current?.orders ?? null,
                fullOrders: current?.fullOrders ?? null,
              },
            ];
          })
        );
      });
    }),
  history: protectedProcedure
    .input(
      z.object({
        organizacaoId: organizationId,
        cursor: z.number().int().positive().optional(),
        limit: z.number().int().min(1).max(50).default(20),
      })
    )
    .query(({ input }) =>
      withOrderPackageRepository(repo =>
        repo.history(input.organizacaoId, input.cursor, input.limit)
      )
    ),
  append: manageProcedure
    .input(
      z
        .object({
          organizacaoId: organizationId,
          orders: packageOrders,
          fullOrders: packageOrders.optional(),
          expectedRevisionId: revisionId,
        })
        .refine(input => input.orders !== null || input.fullOrders !== null, {
          message: "Informe ao menos um pacote: Coleta ou Full.",
        })
    )
    .mutation(({ input, ctx }) =>
      withOrderPackageTransaction(repo =>
        appendOrderPackage(repo, input, ctx.user)
      )
    ),
  previewImport: manageProcedure
    .input(textInput)
    .mutation(({ input }) =>
      validated(() =>
        withOrderPackageRepository(repo =>
          previewOrderPackageImport(repo, input.text)
        )
      )
    ),
  commitImport: manageProcedure
    .input(
      textInput.extend({
        expectedRevisions: z
          .array(z.object({ organizacaoId: organizationId, revisionId }))
          .max(MAX_PACKAGE_IMPORT_ROWS),
      })
    )
    .mutation(({ input, ctx }) =>
      validated(() =>
        withOrderPackageTransaction(repo =>
          commitOrderPackageImport(repo, input, ctx.user)
        )
      )
    ),
});
