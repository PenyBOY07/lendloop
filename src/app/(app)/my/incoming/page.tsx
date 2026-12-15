"use client";

import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { LoanCard } from "@/components/LoanCard";
import { Empty, Loading, PageTitle } from "@/components/ui";

export default function IncomingPage() {
  const loans = useQuery(api.loans.incoming);
  const open = loans?.filter((l) => l.status === "pending" || l.status === "approved");
  const closed = loans?.filter((l) => l.status !== "pending" && l.status !== "approved");
  return (
    <>
      <PageTitle title="Incoming requests" subtitle="Requests and loans for your tools." />
      {loans == null ? <Loading /> : loans.length === 0 ? (
        <Empty>No requests for your tools yet.</Empty>
      ) : (
        <div className="space-y-8">
          <ul className="space-y-3">{open!.map((l) => <LoanCard key={l._id} loan={l} as="lender" />)}</ul>
          {closed!.length > 0 && (
            <section>
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-stone-500">History</h2>
              <ul className="space-y-3">{closed!.map((l) => <LoanCard key={l._id} loan={l} as="lender" />)}</ul>
            </section>
          )}
        </div>
      )}
    </>
  );
}
