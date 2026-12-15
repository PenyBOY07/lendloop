import { defineApp } from "convex/server";
import { v } from "convex/values";

/**
 * Environment variables are declared (and typed) here so a deploy fails
 * early if one is missing. Values live on the deployment, never in the repo:
 *   npx convex env set NAME value     (scripts/setup-local.sh does this)
 */
const app = defineApp({
  env: {
    CLERK_JWT_ISSUER_DOMAIN: v.string(),
    // Convex -> n8n: where to send loan events, and the secret to sign them.
    N8N_LOAN_EVENTS_WEBHOOK_URL: v.string(),
    CONVEX_TO_N8N_HMAC_SECRET: v.string(),
    // n8n -> Convex: secret used to verify calls to convex/http.ts.
    N8N_TO_CONVEX_HMAC_SECRET: v.string(),
    // Only "true" on local/dev deployments; enables `npx convex run seed:demo`.
    LENDLOOP_ALLOW_SEED: v.optional(v.string()),
  },
});

export default app;
