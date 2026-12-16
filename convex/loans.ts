import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { fail, getCurrentUser, requireUser } from "./lib/auth";
import { daysBetween, isIsoDate, rangesOverlap, todayAnywhere, todayUtc } from "./lib/dates";
import { activityFor, approvedLoansFor, isOverdue } from "./lib/loanHelpers";
import { cleanText } from "./lib/validate";
import { enqueueLoanEvent } from "./notifications";

const MAX_LOAN_DAYS = 30;
const MAX_DAYS_AHEAD = 90;

/** Load a loan and require that the caller is the tool's owner (the lender). */
async function loanForOwner(ctx: MutationCtx, loanId: Id<"loans">) {
  const me = await requireUser(ctx);
  const loan = await ctx.db.get(loanId);
  if (!loan) fail("NOT_FOUND", "Request not found.");
  if (loan.ownerId !== me._id) fail("FORBIDDEN", "Only the tool's owner can do that.");
  return loan;
}

export const request = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
    message: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool || tool.removedAt) fail("NOT_FOUND", "Listing not found.");
    if (tool.ownerId === me._id) fail("INVALID", "You can't borrow your own tool.");

    const today = todayUtc();
    const { startDate, endDate } = args;
    if (!isIsoDate(startDate) || !isIsoDate(endDate)) fail("INVALID", "Dates must be YYYY-MM-DD.");
    // The user's "today" may differ from UTC's by a day; accept any timezone's.
    if (startDate < todayAnywhere().earliest) fail("INVALID", "Start date can't be in the past.");
    if (endDate < startDate) fail("INVALID", "End date must be on or after the start date.");
    if (daysBetween(startDate, endDate) + 1 > MAX_LOAN_DAYS)
      fail("INVALID", `Loans can be at most ${MAX_LOAN_DAYS} days.`);
    if (daysBetween(today, startDate) > MAX_DAYS_AHEAD)
      fail("INVALID", `You can book up to ${MAX_DAYS_AHEAD} days ahead.`);

    const range = { startDate, endDate };
    const booked = await approvedLoansFor(ctx, tool._id);
    if (booked.some((l) => rangesOverlap(l, range)))
      fail("CONFLICT", "The tool is already booked for some of those dates.");

    const myOpen = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .filter((q) => q.and(q.eq(q.field("toolId"), tool._id), q.eq(q.field("status"), "pending")))
      .collect();
    if (myOpen.length > 0) fail("CONFLICT", "You already have a pending request for this tool.");

    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      ownerId: tool.ownerId,
      borrowerId: me._id,
      startDate,
      endDate,
      message: args.message ? cleanText(args.message, "Message", { max: 300 }) : undefined,
      status: "pending",
    });
    await enqueueLoanEvent(ctx, "loan.requested", loanId, tool.ownerId);
    return loanId;
  },
});

export const approve = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await loanForOwner(ctx, loanId);
    if (loan.status !== "pending") fail("CONFLICT", "This request has already been handled.");
    if (loan.endDate < todayAnywhere().earliest) fail("CONFLICT", "This request's dates have passed.");
    const tool = await ctx.db.get(loan.toolId);
    if (!tool || tool.removedAt) fail("NOT_FOUND", "Listing not found.");

    const booked = await approvedLoansFor(ctx, loan.toolId);
    if (booked.some((l) => rangesOverlap(l, loan)))
      fail("CONFLICT", "You've already approved another loan for those dates.");

    const now = Date.now();
    await ctx.db.patch(loanId, { status: "approved", decidedAt: now });
    await enqueueLoanEvent(ctx, "loan.approved", loanId, loan.borrowerId);

    // Other pending requests for overlapping dates can no longer be met.
    const competing = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", loan.toolId).eq("status", "pending"))
      .collect();
    for (const other of competing) {
      if (other._id !== loanId && rangesOverlap(other, loan)) {
        await ctx.db.patch(other._id, { status: "declined", decidedAt: now });
        await enqueueLoanEvent(ctx, "loan.declined", other._id, other.borrowerId);
      }
    }
  },
});

export const decline = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await loanForOwner(ctx, loanId);
    if (loan.status !== "pending") fail("CONFLICT", "This request has already been handled.");
    await ctx.db.patch(loanId, { status: "declined", decidedAt: Date.now() });
    await enqueueLoanEvent(ctx, "loan.declined", loanId, loan.borrowerId);
  },
});

/** The lender confirms the tool came back. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await loanForOwner(ctx, loanId);
    if (loan.status !== "approved") fail("CONFLICT", "Only an active loan can be marked returned.");
    if (loan.startDate > todayAnywhere().latest) fail("CONFLICT", "This loan hasn't started yet.");
    await ctx.db.patch(loanId, { status: "returned", returnedAt: Date.now() });
    await enqueueLoanEvent(ctx, "loan.returned", loanId, loan.borrowerId);
  },
});

/** The borrower withdraws a pending request or a booking that hasn't started. */
export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) fail("NOT_FOUND", "Request not found.");
    if (loan.borrowerId !== me._id) fail("FORBIDDEN", "You can only cancel your own requests.");
    const notStarted = loan.status === "approved" && loan.startDate > todayAnywhere().earliest;
    if (loan.status !== "pending" && !notStarted)
      fail("CONFLICT", "This request can no longer be cancelled.");
    await ctx.db.patch(loanId, { status: "cancelled", decidedAt: Date.now() });
    await enqueueLoanEvent(ctx, "loan.cancelled", loanId, loan.ownerId);
  },
});

/**
 * Privacy rule shared by both views: the other person's email is revealed
 * only while a loan is approved (so they can arrange pickup/return), never
 * for pending, declined or finished requests.
 */
async function loanView(
  ctx: Parameters<typeof activityFor>[0],
  loan: Doc<"loans">,
  counterpartyId: Id<"users">,
  today: string,
) {
  const tool = await ctx.db.get(loan.toolId);
  const other = await ctx.db.get(counterpartyId);
  return {
    _id: loan._id,
    _creationTime: loan._creationTime,
    tool: { name: tool?.name ?? "Removed tool", category: tool?.category, removed: !!tool?.removedAt },
    counterparty: {
      firstName: other?.firstName ?? "Neighbour",
      trustedLender: other?.trustedLender ?? false,
      email: loan.status === "approved" ? other?.email : undefined,
    },
    startDate: loan.startDate,
    endDate: loan.endDate,
    message: loan.message,
    status: loan.status,
    overdue: isOverdue(loan, today),
    activity: await activityFor(ctx, loan._id),
  };
}

/** "My requests": things I asked to borrow. */
export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const me = await getCurrentUser(ctx);
    if (!me) return null;
    const today = todayUtc();
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .order("desc")
      .take(200);
    return Promise.all(loans.map((l) => loanView(ctx, l, l.ownerId, today)));
  },
});

/** "Incoming requests": requests and loans on my tools. */
export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const me = await getCurrentUser(ctx);
    if (!me) return null;
    const today = todayUtc();
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .order("desc")
      .take(200);
    return Promise.all(loans.map((l) => loanView(ctx, l, l.borrowerId, today)));
  },
});
