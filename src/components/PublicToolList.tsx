"use client";

import { SignInButton } from "@clerk/nextjs";
import { Authenticated, Unauthenticated, useQuery } from "convex/react";
import Link from "next/link";
import { api } from "../../convex/_generated/api";
import { CATEGORY_LABELS } from "@/lib/labels";
import { Badge, Empty, Loading } from "./ui";

export function AuthCta() {
  return (
    <>
      <Unauthenticated>
        <SignInButton mode="modal">
          <button className="btn-primary px-5 py-2 text-base">Sign in to lend or borrow</button>
        </SignInButton>
      </Unauthenticated>
      <Authenticated>
        <Link href="/tools" className="btn-primary px-5 py-2 text-base">Go to the board →</Link>
      </Authenticated>
    </>
  );
}

/** Read-only public list: the query itself returns only name + category. */
export function PublicToolList() {
  const tools = useQuery(api.tools.listPublic);
  if (tools === undefined) return <Loading />;
  if (tools.length === 0) return <Empty>No tools listed yet. Be the first!</Empty>;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {tools.map((t, i) => (
        <li key={i} className="card flex items-center justify-between gap-3">
          <span className="font-medium">{t.name}</span>
          <Badge>{CATEGORY_LABELS[t.category]}</Badge>
        </li>
      ))}
    </ul>
  );
}
