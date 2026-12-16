import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { fail, getCurrentUser, isAdmin, requireUser } from "./lib/auth";
import { todayUtc } from "./lib/dates";
import { availabilityOf } from "./lib/loanHelpers";
import { cleanText } from "./lib/validate";
import { enqueueLoanEvent } from "./notifications";
import { category, condition } from "./schema";

const MAX_TOOLS_LISTED = 500;

/**
 * Public, unauthenticated list for the landing page. It projects each tool
 * down to name + category on the server: anything a query returns is visible
 * in the browser's network tab, so hiding fields in the UI isn't enough.
 */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const today = todayUtc();
    const tools = await ctx.db.query("tools").order("desc").take(MAX_TOOLS_LISTED);
    const result: { name: string; category: (typeof tools)[number]["category"] }[] = [];
    for (const tool of tools) {
      if (tool.removedAt) continue;
      const { availability } = await availabilityOf(ctx, tool._id, today);
      if (availability === "available") {
        result.push({ name: tool.name, category: tool.category });
      }
    }
    return result;
  },
});

/** Signed-in browse view: all tools with availability, optional category filter. */
export const list = query({
  args: { category: v.optional(category) },
  handler: async (ctx, args) => {
    const me = await getCurrentUser(ctx);
    if (!me) return null; // client shows a loading state until the user row exists

    const today = todayUtc();
    const tools = args.category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("category", args.category!))
          .order("desc")
          .take(MAX_TOOLS_LISTED)
      : await ctx.db.query("tools").order("desc").take(MAX_TOOLS_LISTED);

    const myPending = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .filter((q) => q.eq(q.field("status"), "pending"))
      .collect();
    const pendingToolIds = new Set(myPending.map((l) => l.toolId));

    const result = [];
    for (const tool of tools) {
      if (tool.removedAt) continue;
      const owner = await ctx.db.get(tool.ownerId);
      const { availability, bookings } = await availabilityOf(ctx, tool._id, today);
      result.push({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        // Only a first name and the trust badge: no email, no user id.
        owner: { firstName: owner?.firstName ?? "Neighbour", trustedLender: owner?.trustedLender ?? false },
        isMine: tool.ownerId === me._id,
        availability,
        bookings,
        iHaveAPendingRequest: pendingToolIds.has(tool._id),
      });
    }
    return result;
  },
});

/** "My listings". */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const me = await getCurrentUser(ctx);
    if (!me) return null;
    const today = todayUtc();
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .order("desc")
      .collect();
    const result = [];
    for (const tool of tools) {
      if (tool.removedAt) continue;
      const { availability, bookings } = await availabilityOf(ctx, tool._id, today);
      const pending = await ctx.db
        .query("loans")
        .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "pending"))
        .collect();
      result.push({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        availability,
        bookings,
        pendingRequests: pending.length,
      });
    }
    return result;
  },
});

const toolFields = {
  name: v.string(),
  category,
  condition,
  description: v.string(),
};

function cleanToolFields(args: { name: string; description: string }) {
  return {
    name: cleanText(args.name, "Name", { min: 2, max: 80 }),
    description: cleanText(args.description, "Description", { max: 500 }),
  };
}

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    return await ctx.db.insert("tools", {
      ownerId: me._id,
      category: args.category,
      condition: args.condition,
      ...cleanToolFields(args),
    });
  },
});

/** Owners edit their own listings. Admins moderate by removing, not editing. */
export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...args }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removedAt) fail("NOT_FOUND", "Listing not found.");
    if (tool.ownerId !== me._id) fail("FORBIDDEN", "You can only edit your own listings.");
    await ctx.db.patch(toolId, {
      category: args.category,
      condition: args.condition,
      ...cleanToolFields(args),
    });
  },
});

/**
 * Owners remove their own listings; admins can remove any listing.
 * Soft delete keeps loan history. Open requests and future bookings are
 * cancelled and the borrowers notified. An owner can't remove a tool that is
 * currently lent out (it still has to come back); an admin can, for moderation,
 * and the active loan stays so it can still be returned and reminded.
 */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removedAt) fail("NOT_FOUND", "Listing not found.");
    const owner = tool.ownerId === me._id;
    if (!owner && !isAdmin(me)) fail("FORBIDDEN", "You can only remove your own listings.");

    const today = todayUtc();
    const { availability } = await availabilityOf(ctx, toolId, today);
    if (availability === "on_loan" && !isAdmin(me)) {
      fail("CONFLICT", "This tool is currently lent out. Mark it returned first.");
    }

    const open = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "pending"))
      .collect();
    const future = (
      await ctx.db
        .query("loans")
        .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
        .collect()
    ).filter((l) => l.startDate > today);

    for (const loan of [...open, ...future]) {
      await ctx.db.patch(loan._id, { status: "cancelled", decidedAt: Date.now() });
      await enqueueLoanEvent(ctx, "loan.cancelled", loan._id, loan.borrowerId);
    }
    await ctx.db.patch(toolId, { removedAt: Date.now(), removedBy: me._id });
    // Removing your own listing is ordinary use; removing someone else's is
    // moderation, so it's audited.
    if (!owner) {
      const ownerName = (await ctx.db.get(tool.ownerId))?.firstName ?? "unknown";
      const cancelled = open.length + future.length;
      await recordAudit(ctx, me, "tool.removed_by_admin", toolId,
        `Removed ${ownerName}'s listing "${tool.name}"` +
          (cancelled ? `, cancelling ${cancelled} request(s)` : "") +
          (availability === "on_loan" ? " (it was on loan)" : ""));
    }
  },
});
