import type { AuthConfig } from "convex/server";
import { env } from "./_generated/server";

/**
 * Convex trusts JWTs issued by our Clerk instance for the "convex" audience.
 * CLERK_JWT_ISSUER_DOMAIN is set on the Convex deployment (not in code), e.g.
 *   npx convex env set CLERK_JWT_ISSUER_DOMAIN https://xxx.clerk.accounts.dev
 */
export default {
  providers: [
    {
      domain: env.CLERK_JWT_ISSUER_DOMAIN,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
