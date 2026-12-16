import type { Infer } from "convex/values";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  env,
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
} from "./_generated/server";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, sign } from "./lib/hmac";
import { loanEventType } from "./schema";

/**
 * Convex -> n8n "request notification" webhook, using a transactional outbox:
 *
 * 1. A loan mutation calls enqueueLoanEvent(): one outbox row + a scheduled
 *    `deliver` action, both committed atomically with the loan change.
 * 2. `deliver` builds a minimal payload, signs it, and POSTs it to n8n.
 * 3. `recordAttempt` marks it delivered, or schedules a retry with backoff,
 *    or marks it failed (visible on the admin page, which can re-queue it).
 *
 * Delivery is at-least-once; the outbox id is sent as `eventId` so n8n can
 * drop duplicates, and n8n's write-back is idempotent on that id.
 */

const MAX_ATTEMPTS = 5;
// Delay before attempt 2, 3, 4, 5.
const BACKOFF_MS = [10_000, 60_000, 5 * 60_000, 30 * 60_000];
const REQUEST_TIMEOUT_MS = 10_000;

export async function enqueueLoanEvent(
  ctx: MutationCtx,
  type: Infer<typeof loanEventType>,
  loanId: Id<"loans">,
  recipientId: Id<"users">,
) {
  const outboxId = await ctx.db.insert("outbox", {
    type,
    loanId,
    recipientId,
    status: "pending",
    attempts: 0,
  });
  // Scheduling is part of the transaction: it only happens if the mutation commits.
  await ctx.scheduler.runAfter(0, internal.notifications.deliver, { outboxId });
}

/**
 * Builds the payload at send time (not stored), containing only what the
 * workflow needs to write one message to one person.
 */
export const buildPayload = internalQuery({
  args: { outboxId: v.id("outbox") },
  handler: async (ctx, { outboxId }) => {
    const row = await ctx.db.get(outboxId);
    if (!row || row.status !== "pending") return null;
    const loan = await ctx.db.get(row.loanId);
    const recipient = await ctx.db.get(row.recipientId);
    if (!loan || !recipient) return { error: "Loan or recipient no longer exists" } as const;
    if (!recipient.email) return { error: "Recipient has no email address" } as const;
    const tool = await ctx.db.get(loan.toolId);
    const counterpartyId =
      recipient._id === loan.ownerId ? loan.borrowerId : loan.ownerId;
    const counterparty = await ctx.db.get(counterpartyId);
    return {
      payload: {
        eventId: row._id,
        type: row.type,
        occurredAt: new Date(row._creationTime).toISOString(),
        loanId: loan._id,
        recipient: { email: recipient.email, firstName: recipient.firstName },
        counterpartyFirstName: counterparty?.firstName ?? "A neighbour",
        toolName: tool?.name ?? "a tool",
        startDate: loan.startDate,
        endDate: loan.endDate,
      },
    } as const;
  },
});

export const deliver = internalAction({
  args: { outboxId: v.id("outbox") },
  handler: async (ctx, { outboxId }) => {
    const built = await ctx.runQuery(internal.notifications.buildPayload, { outboxId });
    if (built === null) return; // already delivered/failed, or deleted

    const url = env.N8N_LOAN_EVENTS_WEBHOOK_URL;
    const secret = env.CONVEX_TO_N8N_HMAC_SECRET;

    let outcome: { ok: boolean; retryable: boolean; error?: string };
    if ("error" in built) {
      outcome = { ok: false, retryable: false, error: built.error };
    } else if (!url || !secret) {
      outcome = { ok: false, retryable: false, error: "n8n webhook URL or secret not configured" };
    } else {
      const body = JSON.stringify(built.payload);
      const timestamp = Math.floor(Date.now() / 1000).toString();
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            [TIMESTAMP_HEADER]: timestamp,
            // Signs the webhook's path too, which n8n checks.
            [SIGNATURE_HEADER]: await sign(secret, timestamp, new URL(url).pathname, body),
          },
          body,
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        // 5xx / 408 / 429 are worth retrying. So is 404: n8n returns it while a
        // workflow is restarting or not yet published. Other 4xx (e.g. 401 bad
        // signature) won't fix themselves, so fail fast and surface it.
        outcome = res.ok
          ? { ok: true, retryable: false }
          : {
              ok: false,
              retryable: res.status >= 500 || [404, 408, 429].includes(res.status),
              error: `n8n responded HTTP ${res.status}`,
            };
      } catch (e) {
        outcome = { ok: false, retryable: true, error: e instanceof Error ? e.message : String(e) };
      }
    }
    await ctx.runMutation(internal.notifications.recordAttempt, { outboxId, ...outcome });
  },
});

export const recordAttempt = internalMutation({
  args: {
    outboxId: v.id("outbox"),
    ok: v.boolean(),
    retryable: v.boolean(),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { outboxId, ok, retryable, error }) => {
    const row = await ctx.db.get(outboxId);
    if (!row || row.status !== "pending") return;
    const attempts = row.attempts + 1;

    if (ok) {
      await ctx.db.patch(outboxId, { status: "delivered", attempts, deliveredAt: Date.now(), lastError: undefined });
      return;
    }
    const lastError = error?.slice(0, 300);
    if (retryable && attempts < MAX_ATTEMPTS) {
      const base = BACKOFF_MS[attempts - 1];
      const jitter = Math.floor(Math.random() * base * 0.2); // spread retries out
      await ctx.db.patch(outboxId, { attempts, lastError });
      await ctx.scheduler.runAfter(base + jitter, internal.notifications.deliver, { outboxId });
      return;
    }
    console.error(`Notification ${outboxId} failed after ${attempts} attempt(s): ${lastError}`);
    await ctx.db.patch(outboxId, { status: "failed", attempts, lastError });
  },
});
