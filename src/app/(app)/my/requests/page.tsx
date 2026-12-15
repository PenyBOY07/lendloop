"use client";

import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { LoanCard } from "@/components/LoanCard";
import { Empty, Loading, PageTitle } from "@/components/ui";

export default function MyRequestsPage() {
  const loans = useQuery(api.loans.myRequests);
  return (
    <>
      <PageTitle title="My requests" subtitle="Things you've asked to borrow." />
      {loans == null ? <Loading /> : loans.length === 0 ? (
        <Empty>No requests yet. Find something on the Browse page.</Empty>
      ) : (
        <ul className="space-y-3">{loans.map((l) => <LoanCard key={l._id} loan={l} as="borrower" />)}</ul>
      )}
    </>
  );
}
