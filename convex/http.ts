import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { env, httpAction } from "./_generated/server";
import { todayUtc } from "./lib/dates";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verify } from "./lib/hmac";

/**
 * HTTP endpoints called by n8n (n8n -> Convex direction).
 * Every route verifies an HMAC signature made with N8N_TO_CONVEX_HMAC_SECRET
 * over the timestamp, this route's path and the raw body. The Convex -> n8n
 * direction uses a different secret, so a request signed for one direction
 * is never valid in the other.
 */

const MAX_BODY_BYTES = 16 * 1024;

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** Returns the verified raw body, or an error Response to send back. */
async function readSignedBody(request: Request): Promise<string | Response> {
  const secret = env.N8N_TO_CONVEX_HMAC_SECRET;
  if (!secret) {
    console.error("N8N_TO_CONVEX_HMAC_SECRET is not set");
    return json(500, { error: "not_configured" });
  }
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return json(413, { error: "too_large" });

  const check = await verify(
    secret,
    request.headers.get(TIMESTAMP_HEADER),
    request.headers.get(SIGNATURE_HEADER),
    new URL(request.url).pathname,
    raw,
  );
  if (!check.ok) {
    // Log the reason for operators; give callers nothing to probe with.
    console.warn(`Rejected n8n request: ${check.reason}`);
    return json(401, { error: "unauthorized" });
  }
  return raw;
}

const http = httpRouter();

/** Daily overdue job: list loans needing a reminder today. */
http.route({
  path: "/n8n/overdue-loans",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const body = await readSignedBody(request);
    if (body instanceof Response) return body;
    // "Today" is decided by the server (UTC), not the caller.
    const asOf = todayUtc();
    const loans = await ctx.runQuery(internal.automation.overdueLoans, { asOf });
    return json(200, { asOf, count: loans.length, loans });
  }),
});

const KINDS = ["notification", "overdue_reminder", "workflow_error"] as const;
const KEY_PATTERN = /^(notify|overdue|error):[A-Za-z0-9:_-]{1,150}$/;

/** Write-back: what the automation did (idempotent on idempotencyKey). */
http.route({
  path: "/n8n/automation-events",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const raw = await readSignedBody(request);
    if (raw instanceof Response) return raw;

    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw);
    } catch {
      return json(400, { error: "invalid_json" });
    }
    const { idempotencyKey, kind, loanId, status, detail } = body;
    if (
      typeof idempotencyKey !== "string" || !KEY_PATTERN.test(idempotencyKey) ||
      !KINDS.includes(kind as (typeof KINDS)[number]) ||
      (status !== "sent" && status !== "failed") ||
      (loanId !== undefined && typeof loanId !== "string") ||
      (detail !== undefined && typeof detail !== "string")
    ) {
      return json(400, { error: "invalid_body" });
    }

    const result = await ctx.runMutation(internal.automation.recordEvent, {
      idempotencyKey,
      kind: kind as (typeof KINDS)[number],
      loanId: loanId as string | undefined,
      status,
      detail: detail as string | undefined,
    });
    if (result.result === "unknown_loan") return json(404, { error: "unknown_loan" });
    // 200 for both "created" and "duplicate": a retry is a success, not an error.
    return json(200, result);
  }),
});

export default http;
