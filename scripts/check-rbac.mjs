#!/usr/bin/env node
// Proves role checks live in Convex, not just the UI: calls public functions
// directly as the seeded demo users (via `convex run --identity`) and expects
// each forbidden call to be rejected. Read-only: every call here should fail.
//
//   npx convex run seed:demo '{}'   # once, on a local deployment
//   node scripts/check-rbac.mjs

import { execFileSync, spawnSync } from "node:child_process";

const rows = (table) =>
  execFileSync("npx", ["convex", "data", table, "--format", "jsonLines", "--limit", "1000"], { encoding: "utf8" })
    .trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));

const users = rows("users");
const tools = rows("tools");
const loans = rows("loans");
const user = (name) => users.find((u) => u.tokenIdentifier === `seed|${name}`);
const tool = (name) => tools.find((t) => t.name === name && !t.removedAt);
const [asha, ben, chen] = ["asha", "ben", "chen"].map(user);
if (!asha || !ben || !chen) {
  console.error("Seed data not found. Run: npx convex run seed:demo '{}'");
  process.exit(1);
}
const drill = tool("Cordless drill");
const tent = tool("4-person tent");
const sawLoan = loans.find((l) => l.toolId === tool("Circular saw")._id && l.status === "approved");
const bensDrillRequest = loans.find((l) => l.toolId === drill._id && l.borrowerId === ben._id);

// Convex derives tokenIdentifier as `${issuer}|${subject}`; seed users use "seed|<name>".
const as = (name) => ({ issuer: "seed", subject: name });

const cases = [
  ["Anonymous visitor requests a tool", null, "loans:request", { toolId: drill._id, startDate: "2030-01-01", endDate: "2030-01-02" }, "UNAUTHENTICATED"],
  ["Anonymous visitor reads the full board", null, "tools:list", {}, null /* returns null, no data */],
  ["Borrower approves their own request", as("ben"), "loans:approve", { loanId: bensDrillRequest?._id }, "FORBIDDEN"],
  ["Stranger declines someone else's request", as("chen"), "loans:decline", { loanId: bensDrillRequest?._id }, "FORBIDDEN"],
  ["Stranger cancels someone else's request", as("chen"), "loans:cancel", { loanId: bensDrillRequest?._id }, "FORBIDDEN"],
  ["Non-owner marks a loan returned", as("asha"), "loans:markReturned", { loanId: sawLoan._id }, "FORBIDDEN"],
  ["Non-owner edits a listing", as("chen"), "tools:update", { toolId: drill._id, name: "Mine now", category: "other", condition: "worn", description: "x" }, "FORBIDDEN"],
  ["Non-owner removes a listing", as("asha"), "tools:remove", { toolId: tent._id }, "FORBIDDEN"],
  ["User reads every loan (admin only)", as("ben"), "admin:allLoans", {}, "FORBIDDEN"],
  ["User marks someone Trusted (admin only)", as("ben"), "admin:setTrustedLender", { userId: ben._id, trusted: true }, "FORBIDDEN"],
  ["User reads the audit log (admin only)", as("ben"), "admin:auditLog", {}, "FORBIDDEN"],
  ["User borrows their own tool", as("asha"), "loans:request", { toolId: drill._id, startDate: "2030-01-01", endDate: "2030-01-02" }, "INVALID"],
];

let failed = 0;
for (const [label, identity, fn, args, expected] of cases) {
  const argv = ["convex", "run", fn, JSON.stringify(args), ...(identity ? ["--identity", JSON.stringify(identity)] : [])];
  const r = spawnSync("npx", argv, { encoding: "utf8" });
  const out = r.stdout + r.stderr;
  const code = out.match(/"code":\s*"([A-Z_]+)"/)?.[1] ?? out.match(/\b(UNAUTHENTICATED|FORBIDDEN|NOT_FOUND|INVALID|CONFLICT)\b/)?.[1] ?? null;
  // `convex run` prints nothing when a query returns null.
  const ok = expected === null
    ? r.status === 0 && ["", "null"].includes(r.stdout.trim())
    : r.status !== 0 && code === expected;
  if (!ok) failed++;
  console.log(`${ok ? "✓" : "✗"} ${label} → ${expected ?? "null"}${ok ? "" : `  (got: ${code ?? out.trim().slice(0, 160)})`}`);
}
console.log(failed ? `\n${failed} check(s) failed` : `\nAll ${cases.length} checks passed`);
process.exit(failed ? 1 : 0);
