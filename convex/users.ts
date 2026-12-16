import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { fail, getCurrentUser } from "./lib/auth";
import { role } from "./schema";

/**
 * Called by the client right after sign-in. Creates or refreshes the user's
 * row from the verified Clerk JWT (never from client-supplied values), so a
 * caller can't choose their own name, email or role.
 */
export const store = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) fail("UNAUTHENTICATED", "Please sign in.");

    const firstName =
      identity.givenName?.trim() ||
      identity.name?.trim().split(/\s+/)[0] ||
      "Neighbour";
    const email = identity.email ?? undefined;

    const existing = await getCurrentUser(ctx);
    if (existing) {
      if (existing.firstName !== firstName || existing.email !== email) {
        await ctx.db.patch(existing._id, { firstName, email });
      }
      return existing._id;
    }
    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      firstName,
      email,
      role: "user", // everyone starts as a user; see setRole below
      trustedLender: false,
    });
  },
});

/** The caller's own profile (only fields the UI needs). */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    return {
      _id: user._id,
      firstName: user.firstName,
      role: user.role,
      trustedLender: user.trustedLender,
    };
  },
});

/**
 * Grant or revoke admin. Internal = not callable from any browser; only from
 * the Convex dashboard or CLI by someone with deploy access:
 *   npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
 */
export const setRole = internalMutation({
  args: { email: v.string(), role },
  handler: async (ctx, { email, role }) => {
    const matches = (await ctx.db.query("users").collect()).filter(
      (u) => u.email?.toLowerCase() === email.toLowerCase(),
    );
    if (matches.length !== 1) {
      throw new Error(`Expected 1 user with that email, found ${matches.length}. Sign in once first.`);
    }
    const user = matches[0];
    if (user.role !== role) {
      await ctx.db.patch(user._id, { role });
      // No signed-in actor here: only someone with deploy access can run this.
      await recordAudit(ctx, null, "user.role", user._id,
        `Changed ${user.firstName}'s role from ${user.role} to ${role}`);
    }
    return { userId: user._id, role };
  },
});
