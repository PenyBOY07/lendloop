import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { daysBetween } from "./lib/dates";

/**
 * Internal functions behind the signed HTTP endpoints in http.ts. Being
 * `internal*`, they can't be called from a browser at all; the only way in
 * is through an HTTP route that has already verified the HMAC signature.
 */

export const reminderKey = (loanId: string, asOf: string) => `overdue:${loanId}:${asOf}`;

/**
 * Overdue = approved (not returned) and past its end date. Loans that already
 * got a successful reminder today are skipped, so re-running the workflow
 * (manually or after a partial failure) never double-sends.
 */
export const overdueLoans = internalQuery({
  args: { asOf: v.string() },
  handler: async (ctx, { asOf }) => {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_endDate", (q) => q.eq("status", "approved").lt("endDate", asOf))
      .take(500);

    const result = [];
    for (const loan of loans) {
      const key = reminderKey(loan._id, asOf);
      const already = await ctx.db
        .query("automationEvents")
        .withIndex("by_key", (q) => q.eq("idempotencyKey", key))
        .unique();
      if (already?.status === "sent") continue;

      const [borrower, tool] = await Promise.all([ctx.db.get(loan.borrowerId), ctx.db.get(loan.toolId)]);
      if (!borrower?.email) continue;
      // Minimal fields for one reminder email. No owner details, no description.
      result.push({
        loanId: loan._id,
        reminderKey: key,
        borrower: { email: borrower.email, firstName: borrower.firstName },
        toolName: tool?.name ?? "a borrowed tool",
        dueDate: loan.endDate,
        daysOverdue: daysBetween(loan.endDate, asOf),
      });
    }
    return result;
  },
});

/**
 * Idempotent upsert keyed on `idempotencyKey`. "sent" is terminal: a late
 * retry reporting "failed" can't overwrite a success.
 */
export const recordEvent = internalMutation({
  args: {
    idempotencyKey: v.string(),
    kind: v.union(v.literal("notification"), v.literal("overdue_reminder"), v.literal("workflow_error")),
    loanId: v.optional(v.string()),
    status: v.union(v.literal("sent"), v.literal("failed")),
    detail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const loanId = args.loanId ? ctx.db.normalizeId("loans", args.loanId) : null;
    if (args.loanId && (!loanId || !(await ctx.db.get(loanId)))) {
      return { result: "unknown_loan" as const };
    }
    const detail = args.detail?.slice(0, 300);
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();

    if (existing) {
      if (existing.status === "sent" || existing.status === args.status) {
        return { result: "duplicate" as const, id: existing._id };
      }
      await ctx.db.patch(existing._id, { status: args.status, detail, occurredAt: Date.now() });
      return { result: "updated" as const, id: existing._id };
    }
    // "notify:<outboxId>": label the activity with the event it was about.
    const outboxId = args.idempotencyKey.startsWith("notify:")
      ? ctx.db.normalizeId("outbox", args.idempotencyKey.slice("notify:".length))
      : null;
    const eventType = outboxId ? (await ctx.db.get(outboxId))?.type : undefined;

    const id = await ctx.db.insert("automationEvents", {
      idempotencyKey: args.idempotencyKey,
      kind: args.kind,
      loanId: loanId ?? undefined,
      status: args.status,
      detail,
      eventType,
      occurredAt: Date.now(),
    });
    return { result: "created" as const, id };
  },
});
