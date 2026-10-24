import { z } from "zod";
import { adminProcedure, router } from "./_core/trpc";
import { createIntegrationKey, listIntegrationKeys, revokeIntegrationKey } from "./integrationKeys";
import { INTEGRATION_SCOPES } from "../shared/integrationScopes";

const credentialAdminProcedure = adminProcedure.use(({ ctx, next }) => {
  ctx.res.setHeader?.("Cache-Control", "no-store");
  return next({ ctx });
});

export const integrationKeysRouter = router({
  list: credentialAdminProcedure.query(() => listIntegrationKeys()),
  create: credentialAdminProcedure
    .input(z.object({
      name: z.string().trim().min(1, "Informe um nome").max(80),
      scopes: z.array(z.enum(INTEGRATION_SCOPES)).min(1, "Selecione pelo menos uma permissão").max(INTEGRATION_SCOPES.length),
    }))
    .mutation(({ input, ctx }) => createIntegrationKey(input.name, input.scopes, ctx.user.id)),
  revoke: credentialAdminProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(({ input, ctx }) => revokeIntegrationKey(input.id, ctx.user.id)),
});
