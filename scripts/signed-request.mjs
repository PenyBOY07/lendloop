#!/usr/bin/env node
/**
 * Send an HMAC-signed request to a LendLoop Convex HTTP endpoint, the same
 * way n8n does. Handy for testing signature checks by hand.
 *
 *   node scripts/signed-request.mjs /n8n/overdue-loans '{}'
 *   node scripts/signed-request.mjs /n8n/automation-events '{"idempotencyKey":"error:test-1","kind":"workflow_error","status":"failed","detail":"test"}'
 *
 * Flags (each should get a 401):
 *   --tamper         change the body after signing
 *   --stale          10-minute-old timestamp
 *   --wrong-path     sign for the other endpoint, then send here
 *   --bad-timestamp  non-integer timestamp ("1e9")
 * Reads N8N_TO_CONVEX_HMAC_SECRET from n8n/.env and the URL from .env.local.
 */
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";

const readEnv = (file) =>
  Object.fromEntries(
    readFileSync(file, "utf8")
      .split("\n")
      .filter((l) => l && !l.startsWith("#") && l.includes("="))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
  );

const [path, body = "{}", ...flags] = process.argv.slice(2);
if (!path) {
  console.error("Usage: node scripts/signed-request.mjs <path> [json] [--tamper|--stale|--wrong-path|--bad-timestamp]");
  process.exit(1);
}
const secret = readEnv("n8n/.env").N8N_TO_CONVEX_HMAC_SECRET;
const base = readEnv(".env.local").NEXT_PUBLIC_CONVEX_SITE_URL;

const OTHER_PATH = { "/n8n/overdue-loans": "/n8n/automation-events", "/n8n/automation-events": "/n8n/overdue-loans" };
const signedPath = flags.includes("--wrong-path") ? OTHER_PATH[path] ?? "/other" : path;

const now = Math.floor(Date.now() / 1000);
const timestamp = flags.includes("--bad-timestamp") ? "1e9" : String(flags.includes("--stale") ? now - 600 : now);
const signature =
  "v1=" + createHmac("sha256", secret).update(`${timestamp}.${signedPath}.${body}`).digest("hex");
const sent = flags.includes("--tamper") ? body.replace(/}$/, ',"x":1}') : body;

const res = await fetch(base + path, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-LendLoop-Timestamp": timestamp,
    "X-LendLoop-Signature": signature,
  },
  body: sent,
});
console.log(res.status, await res.text());
