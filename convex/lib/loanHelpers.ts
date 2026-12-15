import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** Approved, not-yet-returned loans for a tool (current, upcoming or overdue). */
export async function approvedLoansFor(ctx: QueryCtx, toolId: Id<"tools">) {
  return await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) =>
      q.eq("toolId", toolId).eq("status", "approved"),
    )
    .collect();
}

/**
 * A tool is "on loan" if an approved loan has started and not been returned
 * (that includes overdue loans). Future bookings don't block it today.
 */
export async function availabilityOf(
  ctx: QueryCtx,
  toolId: Id<"tools">,
  today: string,
) {
  const approved = await approvedLoansFor(ctx, toolId);
  const onLoan = approved.some((l) => l.startDate <= today);
  const bookings = approved
    .map((l) => ({ startDate: l.startDate, endDate: l.endDate }))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  return {
    availability: onLoan ? ("on_loan" as const) : ("available" as const),
    bookings,
  };
}

export const isOverdue = (loan: Doc<"loans">, today: string) =>
  loan.status === "approved" && loan.endDate < today;

/** Latest automation activity for a loan, e.g. "Reminder sent 2 days ago". */
export async function activityFor(ctx: QueryCtx, loanId: Id<"loans">) {
  const events = await ctx.db
    .query("automationEvents")
    .withIndex("by_loan", (q) => q.eq("loanId", loanId))
    .order("desc")
    .take(5);
  return events.map((e) => ({
    kind: e.kind,
    eventType: e.eventType,
    status: e.status,
    occurredAt: e.occurredAt,
  }));
}
