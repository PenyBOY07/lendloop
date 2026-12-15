"use client";

import { RedirectToSignIn } from "@clerk/nextjs";
import { AuthLoading, Authenticated, Unauthenticated, useQuery } from "convex/react";
import type { ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import { Loading } from "./ui";

/** Renders children only once Convex has a validated session and our user row exists. */
export function RequireUser({ children }: { children: ReactNode }) {
  return (
    <>
      <AuthLoading><Loading /></AuthLoading>
      <Unauthenticated><RedirectToSignIn /></Unauthenticated>
      <Authenticated><Ready>{children}</Ready></Authenticated>
    </>
  );
}

function Ready({ children }: { children: ReactNode }) {
  const me = useQuery(api.users.me);
  if (!me) return <Loading />; // UserSync creates the row on first sign-in
  return <>{children}</>;
}
