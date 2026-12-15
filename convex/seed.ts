import { v } from "convex/values";
import { env, internalMutation } from "./_generated/server";
import { todayUtc } from "./lib/dates";

/**
 * Local demo data (internal: run from CLI only). Creates three fake
 * neighbours with tools, plus loans in each state. If `email` matches a user
 * who has signed in, that user becomes the borrower of an OVERDUE loan so you
 * can watch the reminder workflow end to end.
 *
 *   npx convex run seed:demo '{"email":"you@example.com"}'
 */
export const demo = internalMutation({
  args: { email: v.optional(v.string()) },
  handler: async (ctx, { email }) => {
    if (env.LENDLOOP_ALLOW_SEED !== "true") {
      throw new Error("Seeding disabled. Set LENDLOOP_ALLOW_SEED=true on a dev deployment.");
    }
    const shift = (days: number) => todayUtc(Date.now() + days * 86_400_000);

    const mk = (firstName: string) =>
      ctx.db.insert("users", {
        tokenIdentifier: `seed|${firstName.toLowerCase()}`,
        firstName,
        email: `${firstName.toLowerCase()}@example.test`,
        role: "user",
        trustedLender: firstName === "Asha",
      });
    const asha = await mk("Asha");
    const ben = await mk("Ben");
    const chen = await mk("Chen");

    const tool = (ownerId: typeof asha, name: string, category: "power_tools" | "garden" | "kitchen" | "camping" | "hand_tools", description: string) =>
      ctx.db.insert("tools", { ownerId, name, category, condition: "good", description });

    const drill = await tool(asha, "Cordless drill", "power_tools", "18V with two batteries and a bit set.");
    const mower = await tool(asha, "Push lawn mower", "garden", "Manual reel mower, quiet and light.");
    const tent = await tool(ben, "4-person tent", "camping", "Waterproof, packs small.");
    await tool(ben, "Stand mixer", "kitchen", "5L bowl, dough hook and whisk.");
    await tool(chen, "Ladder (3m)", "hand_tools", "Aluminium step ladder.");
    const saw = await tool(chen, "Circular saw", "power_tools", "Includes spare blade. Eye protection please!");

    const me = email
      ? (await ctx.db.query("users").collect()).find((u) => u.email?.toLowerCase() === email.toLowerCase())
      : undefined;

    // Overdue: ended 3 days ago, still not returned.
    await ctx.db.insert("loans", {
      toolId: saw, ownerId: chen, borrowerId: me?._id ?? ben,
      startDate: shift(-10), endDate: shift(-3), status: "approved", decidedAt: Date.now(),
    });
    // Active loan.
    await ctx.db.insert("loans", {
      toolId: tent, ownerId: ben, borrowerId: chen,
      startDate: shift(-1), endDate: shift(4), status: "approved", decidedAt: Date.now(),
    });
    // Pending requests.
    await ctx.db.insert("loans", {
      toolId: drill, ownerId: asha, borrowerId: ben,
      startDate: shift(2), endDate: shift(4), message: "Putting up shelves this weekend.", status: "pending",
    });
    await ctx.db.insert("loans", {
      toolId: mower, ownerId: asha, borrowerId: chen,
      startDate: shift(1), endDate: shift(1), status: "pending",
    });
    return { borrowerOfOverdueLoan: me ? "you" : "Ben (sign in first and pass your email to use yourself)" };
  },
});
