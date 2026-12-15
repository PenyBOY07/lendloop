#!/usr/bin/env node
/**
 * Send an HMAC-signed request to a LendLoop Convex HTTP endpoint, the same
 * way n8n does. Handy for testing signature checks by hand.
 *
 *   node scripts/signed-request.mjs /n8n/overdue-loans '{}'
 *   node scripts/signed-request.mjs /n8n/automation-events '{"idempotencyKey":"error:test-1","kind":"workflow_error","status":"failed","detail":"test"}'
 *
 * Flags: --tamper (change body after signing), --stale (10-minute-old timestamp)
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
  console.error("Usage: node scripts/signed-request.mjs <path> [json] [--tamper] [--stale]");
  process.exit(1);
}
const secret = readEnv("n8n/.env").N8N_TO_CONVEX_HMAC_SECRET;
const base = readEnv(".env.local").NEXT_PUBLIC_CONVEX_SITE_URL;

const now = Math.floor(Date.now() / 1000);
const timestamp = String(flags.includes("--stale") ? now - 600 : now);
const signature = "v1=" + createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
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
