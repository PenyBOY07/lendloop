import type { Infer } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { auditAction } from "../schema";

/**
 * Records an admin action in the append-only audit log, in the same
 * transaction as the change itself: if the change rolls back, so does the
 * entry, and a committed change always has its entry.
 *
 * `actor` is null for the CLI/dashboard (deploy key), which has no signed-in
 * user. `details` is a short summary written at the time (names can change
 * later). Never put email addresses in it.
 */
export async function recordAudit(
  ctx: MutationCtx,
  actor: Doc<"users"> | null,
  action: Infer<typeof auditAction>,
  targetId: string,
  details: string,
) {
  await ctx.db.insert("auditLog", { actorId: actor?._id, action, targetId, details });
}
