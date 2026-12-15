import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";

/** Retention: delivered outbox rows are only needed briefly for debugging. */
const OUTBOX_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export const pruneOutbox = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - OUTBOX_RETENTION_MS;
    const old = await ctx.db
      .query("outbox")
      .withIndex("by_status", (q) => q.eq("status", "delivered"))
      .filter((q) => q.lt(q.field("_creationTime"), cutoff))
      .take(500);
    for (const row of old) await ctx.db.delete(row._id);
    return old.length;
  },
});

const crons = cronJobs();
crons.daily("prune delivered outbox", { hourUTC: 3, minuteUTC: 0 }, internal.crons.pruneOutbox);
export default crons;
