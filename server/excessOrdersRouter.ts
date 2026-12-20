import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "./_core/trpc";
import { buildExcessBilling } from "./excessOrdersBilling";
import {
  loadExcessOrdersReport,
  loadExcessReportMonths,
  loadExcessReportSnapshot,
} from "./excessOrdersReport";

const monthInput = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const exportProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user.role === "viewer")
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Seu perfil não permite copiar ou exportar dados",
    });
  return next({ ctx });
});

async function availableCalendar(month: string) {
  const calendar = await loadExcessReportMonths();
  if (!calendar.availableMonths.includes(month))
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Mês indisponível ou não liberado para apuração.",
    });
  return calendar;
}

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
        month: monthInput,
        // Explicit policy input: no implicit allocation for a shared package.
        allocation: z.literal("coleta-first"),
      })
    )
    .query(async ({ input }) => {
      const calendar = await availableCalendar(input.month);
      return loadExcessOrdersReport(input.month, input.allocation, calendar);
    }),
  /** Read-only: summary and lines. The ZIP is assembled in the browser. */
  billing: exportProcedure
    .input(z.object({ month: monthInput }))
    .query(async ({ input }) => {
      const calendar = await availableCalendar(input.month);
      const snapshot = await loadExcessReportSnapshot(input.month, calendar);
      return buildExcessBilling(snapshot, input.month);
    }),
});
