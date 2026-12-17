import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "./_core/trpc";
import {
  loadExcessOrdersReport,
  loadExcessReportMonths,
} from "./excessOrdersReport";

export const excessOrdersRouter = router({
  months: protectedProcedure.query(async () => {
    const calendar = await loadExcessReportMonths();
    return {
      months: calendar.availableMonths,
      latestMonth: calendar.availableMonths[0] ?? null,
    };
  }),
  report: protectedProcedure
    .input(
      z.object({
        month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
        // Explicit policy input: no implicit allocation for a shared package.
        allocation: z.literal("coleta-first"),
      })
    )
    .query(async ({ input }) => {
      const calendar = await loadExcessReportMonths();
      if (!calendar.availableMonths.includes(input.month))
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Mês indisponível ou não liberado para apuração.",
        });
      return loadExcessOrdersReport(input.month, input.allocation, calendar);
    }),
});
