"use client";

import { useUser } from "@clerk/nextjs";
import { useConvexAuth, useMutation } from "convex/react";
import { useEffect } from "react";
import { api } from "../../convex/_generated/api";

/**
 * Once Convex has validated the Clerk token, create/refresh our `users` row.
 * The server reads name/email from the verified JWT, not from this call.
 */
export function UserSync() {
  const { isAuthenticated } = useConvexAuth();
  const { user } = useUser();
  const store = useMutation(api.users.store);

  useEffect(() => {
    if (!isAuthenticated) return;
    store().catch((e) => console.error("Could not sync user", e));
  }, [isAuthenticated, store, user?.id]);

  return null;
}
