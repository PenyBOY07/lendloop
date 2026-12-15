"use client";

import { SignInButton, UserButton } from "@clerk/nextjs";
import { Authenticated, Unauthenticated, useQuery } from "convex/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { api } from "../../convex/_generated/api";
import { UserSync } from "./UserSync";

const NAV = [
  { href: "/tools", label: "Browse" },
  { href: "/my/listings", label: "My listings" },
  { href: "/my/requests", label: "My requests" },
  { href: "/my/incoming", label: "Incoming requests" },
];

export function Header() {
  return (
    <header className="border-b border-stone-200 bg-white">
      <div className="mx-auto flex max-w-5xl items-center gap-6 px-4 py-3">
        <Link href="/" className="text-lg font-semibold tracking-tight text-brand">
          LendLoop
        </Link>
        <Authenticated>
          <UserSync />
          <Nav />
          <div className="ml-auto">
            <UserButton />
          </div>
        </Authenticated>
        <Unauthenticated>
          <div className="ml-auto">
            <SignInButton mode="modal">
              <button className="btn-secondary">Sign in</button>
            </SignInButton>
          </div>
        </Unauthenticated>
      </div>
    </header>
  );
}

function Nav() {
  const pathname = usePathname();
  const me = useQuery(api.users.me);
  const items = me?.role === "admin" ? [...NAV, { href: "/admin", label: "Admin" }] : NAV;
  return (
    <nav className="flex flex-wrap gap-1 text-sm">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className={`rounded-md px-2.5 py-1 ${
            pathname.startsWith(item.href)
              ? "bg-stone-100 font-medium text-stone-900"
              : "text-stone-600 hover:text-stone-900"
          }`}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
