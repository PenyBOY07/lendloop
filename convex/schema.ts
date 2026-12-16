import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Shared enums. Kept as validators so the same source of truth is used for
 * the schema, function arguments and the generated TypeScript types.
 */
export const CATEGORIES = [
  "power_tools",
  "hand_tools",
  "garden",
  "kitchen",
  "camping",
  "cleaning",
  "other",
] as const;
export const category = v.union(...CATEGORIES.map((c) => v.literal(c)));

export const condition = v.union(
  v.literal("new"),
  v.literal("good"),
  v.literal("fair"),
  v.literal("worn"),
);

export const role = v.union(v.literal("admin"), v.literal("user"));

/**
 * A borrow request and the loan it becomes are one record with a status:
 *   pending -> approved -> returned
 *   pending -> declined | cancelled
 * "Overdue" is derived (approved and endDate < today), never stored.
 */
export const loanStatus = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("cancelled"),
  v.literal("returned"),
);

export const loanEventType = v.union(
  v.literal("loan.requested"),
  v.literal("loan.approved"),
  v.literal("loan.declined"),
  v.literal("loan.cancelled"),
  v.literal("loan.returned"),
);

/** Admin actions recorded in the audit log. */
export const auditAction = v.union(
  v.literal("user.trusted_lender"),
  v.literal("user.role"),
  v.literal("tool.removed_by_admin"),
  v.literal("delivery.retried"),
);

export default defineSchema({
  users: defineTable({
    // Clerk's stable identifier for the person ("issuer|subject").
    tokenIdentifier: v.string(),
    // Data minimisation: only what the app needs. Email is used solely for
    // notifications and is never returned to other users before a loan is approved.
    email: v.optional(v.string()),
    firstName: v.string(),
    role,
    trustedLender: v.boolean(),
  }).index("by_tokenIdentifier", ["tokenIdentifier"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category,
    condition,
    description: v.string(),
    // Soft delete keeps loan history intact.
    removedAt: v.optional(v.number()),
    removedBy: v.optional(v.id("users")),
  })
    .index("by_owner", ["ownerId"])
    .index("by_category", ["category"]),

  loans: defineTable({
    toolId: v.id("tools"),
    // Denormalised so "incoming requests" is a single index lookup.
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    // Date-only ISO strings (YYYY-MM-DD): timezone-free and sort lexicographically.
    startDate: v.string(),
    endDate: v.string(),
    message: v.optional(v.string()),
    status: loanStatus,
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
  })
    .index("by_tool_status", ["toolId", "status"])
    .index("by_owner", ["ownerId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status_endDate", ["status", "endDate"]),

  /**
   * Transactional outbox for Convex -> n8n webhooks. The row is written in the
   * same transaction as the loan change, so an event can't be lost if the
   * webhook call fails; a scheduled action delivers it with retries.
   * Only references are stored here; the minimal payload is built at send time.
   */
  outbox: defineTable({
    type: loanEventType,
    loanId: v.id("loans"),
    recipientId: v.id("users"),
    status: v.union(
      v.literal("pending"),
      v.literal("delivered"),
      v.literal("failed"),
    ),
    attempts: v.number(),
    lastError: v.optional(v.string()),
    deliveredAt: v.optional(v.number()),
  }).index("by_status", ["status"]),

  /**
   * What the automations did, written back by n8n. `idempotencyKey` is unique
   * per real-world action, so n8n retries update the same row instead of
   * creating duplicates.
   */
  automationEvents: defineTable({
    idempotencyKey: v.string(),
    kind: v.union(
      v.literal("notification"),
      v.literal("overdue_reminder"),
      v.literal("workflow_error"),
    ),
    loanId: v.optional(v.id("loans")),
    status: v.union(v.literal("sent"), v.literal("failed")),
    detail: v.optional(v.string()),
    // For notifications: which loan event the email was about. Looked up from
    // our own outbox row, not taken from n8n's request.
    eventType: v.optional(loanEventType),
    occurredAt: v.number(),
  })
    .index("by_key", ["idempotencyKey"])
    .index("by_loan", ["loanId"])
    .index("by_kind", ["kind"]),

  /**
   * Who used admin powers, on what, and when (`_creationTime`, set by Convex).
   * Append-only: no function updates or deletes these rows. Written in the
   * same transaction as the change (see lib/audit.ts). Holds ids and first
   * names, never emails.
   */
  auditLog: defineTable({
    // Absent when the action came from the CLI or dashboard (deploy key).
    actorId: v.optional(v.id("users")),
    action: auditAction,
    // The affected user, tool or outbox row.
    targetId: v.string(),
    details: v.string(),
  }),
});
