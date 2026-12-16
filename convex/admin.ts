import { v } from "convex/values";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { fail, requireAdmin } from "./lib/auth";
import { todayUtc } from "./lib/dates";
import { activityFor, isOverdue } from "./lib/loanHelpers";

/** a***@example.com: enough for an admin to tell people apart, no more. */
function maskEmail(email?: string) {
  if (!email) return undefined;
  const [local, domain] = email.split("@");
  return `${local.slice(0, 1)}***@${domain}`;
}

/** Admin: view all loans. Names only, no emails. */
export const allLoans = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const today = todayUtc();
    const loans = await ctx.db.query("loans").order("desc").take(300);
    return Promise.all(
      loans.map(async (loan) => {
        const [tool, owner, borrower] = await Promise.all([
          ctx.db.get(loan.toolId),
          ctx.db.get(loan.ownerId),
          ctx.db.get(loan.borrowerId),
        ]);
        return {
          _id: loan._id,
          _creationTime: loan._creationTime,
          toolName: tool?.name ?? "Removed tool",
          ownerFirstName: owner?.firstName ?? "?",
          borrowerFirstName: borrower?.firstName ?? "?",
          startDate: loan.startDate,
          endDate: loan.endDate,
          status: loan.status,
          overdue: isOverdue(loan, today),
          activity: await activityFor(ctx, loan._id),
        };
      }),
    );
  },
});

export const users = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").take(500);
    return Promise.all(
      users.map(async (u) => {
        const tools = await ctx.db
          .query("tools")
          .withIndex("by_owner", (q) => q.eq("ownerId", u._id))
          .collect();
        return {
          _id: u._id,
          firstName: u.firstName,
          maskedEmail: maskEmail(u.email),
          role: u.role,
          trustedLender: u.trustedLender,
          activeListings: tools.filter((t) => !t.removedAt).length,
        };
      }),
    );
  },
});

/** Admin: mark (or unmark) a lender as "Trusted Lender". */
export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    const admin = await requireAdmin(ctx);
    const user = await ctx.db.get(userId);
    if (!user) fail("NOT_FOUND", "User not found.");
    if (user.trustedLender === trusted) return; // no change, nothing to log
    await ctx.db.patch(userId, { trustedLender: trusted });
    await recordAudit(ctx, admin, "user.trusted_lender", userId,
      trusted ? `Marked ${user.firstName} as a Trusted Lender` : `Removed Trusted Lender from ${user.firstName}`);
  },
});

/** Failures from both directions, so nothing fails silently. */
export const automationHealth = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const failedDeliveries = await ctx.db
      .query("outbox")
      .withIndex("by_status", (q) => q.eq("status", "failed"))
      .order("desc")
      .take(50);
    const retrying = await ctx.db
      .query("outbox")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .filter((q) => q.gt(q.field("attempts"), 0))
      .take(50);
    const workflowErrors = await ctx.db
      .query("automationEvents")
      .withIndex("by_kind", (q) => q.eq("kind", "workflow_error"))
      .order("desc")
      .take(20);
    const failedReminders = (
      await ctx.db
        .query("automationEvents")
        .withIndex("by_kind", (q) => q.eq("kind", "overdue_reminder"))
        .order("desc")
        .take(100)
    ).filter((e) => e.status === "failed");
    return {
      failedDeliveries: failedDeliveries.map((o) => ({
        _id: o._id,
        type: o.type,
        attempts: o.attempts,
        lastError: o.lastError,
        createdAt: o._creationTime,
      })),
      retryingCount: retrying.length,
      workflowErrors: workflowErrors.map((e) => ({ _id: e._id, detail: e.detail, occurredAt: e.occurredAt })),
      failedReminders: failedReminders.map((e) => ({ _id: e._id, detail: e.detail, occurredAt: e.occurredAt })),
    };
  },
});

/** Re-queue a failed webhook delivery (e.g. after fixing n8n config). */
export const retryDelivery = mutation({
  args: { outboxId: v.id("outbox") },
  handler: async (ctx, { outboxId }) => {
    const admin = await requireAdmin(ctx);
    const row = await ctx.db.get(outboxId);
    if (!row || row.status !== "failed") fail("CONFLICT", "Only failed deliveries can be retried.");
    await ctx.db.patch(outboxId, { status: "pending", attempts: 0, lastError: undefined });
    await recordAudit(ctx, admin, "delivery.retried", outboxId,
      `Retried a failed ${row.type} notification (${row.attempts} earlier attempt(s))`);
    await ctx.scheduler.runAfter(0, internal.notifications.deliver, { outboxId });
  },
});

/** The 50 most recent admin actions, newest first. */
export const auditLog = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const entries = await ctx.db.query("auditLog").order("desc").take(50);
    return Promise.all(
      entries.map(async (e) => ({
        _id: e._id,
        at: e._creationTime,
        actor: e.actorId
          ? ((await ctx.db.get(e.actorId))?.firstName ?? "Deleted user")
          : "CLI / dashboard",
        action: e.action,
        targetId: e.targetId,
        details: e.details,
      })),
    );
  },
});
