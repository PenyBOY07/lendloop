"use client";

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import { errorMessage, formatRange, localIsoDate, timeAgo } from "@/lib/format";
import { ActivityList, ErrorText, LoanStatusBadge, TrustedBadge } from "./ui";

type Loan = NonNullable<FunctionReturnType<typeof api.loans.incoming>>[number];

/**
 * One request/loan, seen either by the lender ("incoming") or the borrower
 * ("mine"). Buttons only appear for actions the server would allow; the
 * server re-checks every one regardless.
 */
export function LoanCard({ loan, as }: { loan: Loan; as: "lender" | "borrower" }) {
  const approve = useMutation(api.loans.approve);
  const decline = useMutation(api.loans.decline);
  const markReturned = useMutation(api.loans.markReturned);
  const cancel = useMutation(api.loans.cancel);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = (fn: () => Promise<unknown>) => async () => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const who = as === "lender" ? "Borrower" : "Lender";
  // "Started" uses the viewer's local date; the server accepts any timezone's today.
  const started = loan.startDate <= localIsoDate();
  const canCancel = as === "borrower" && (loan.status === "pending" || (loan.status === "approved" && !started));

  return (
    <li className="card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">
            {loan.tool.name}
            {loan.tool.removed && <span className="ml-2 text-xs font-normal text-stone-500">(listing removed)</span>}
          </h3>
          <p className="text-sm text-stone-600">{formatRange(loan.startDate, loan.endDate)}</p>
        </div>
        <LoanStatusBadge status={loan.status} overdue={loan.overdue} started={started} />
      </div>

      <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-stone-700">
        {who}: {loan.counterparty.firstName}
        {loan.counterparty.trustedLender && as === "borrower" && <TrustedBadge />}
        {/* Contact details are only revealed while the loan is approved. */}
        {loan.counterparty.email && (
          <a className="text-brand underline" href={`mailto:${loan.counterparty.email}`}>{loan.counterparty.email}</a>
        )}
      </p>
      {loan.message && <p className="mt-1 text-sm italic text-stone-600">“{loan.message}”</p>}
      <p className="mt-1 text-xs text-stone-400">Requested {timeAgo(loan._creationTime)}</p>
      <ActivityList activity={loan.activity} />

      <div className="mt-3 flex flex-wrap gap-2">
        {as === "lender" && loan.status === "pending" && (
          <>
            <button className="btn-primary" disabled={busy} onClick={run(() => approve({ loanId: loan._id }))}>Approve</button>
            <button className="btn-secondary" disabled={busy} onClick={run(() => decline({ loanId: loan._id }))}>Decline</button>
          </>
        )}
        {as === "lender" && loan.status === "approved" && started && (
          <button className="btn-primary" disabled={busy} onClick={run(() => markReturned({ loanId: loan._id }))}>Mark returned</button>
        )}
        {canCancel && (
          <button className="btn-secondary" disabled={busy} onClick={run(() => cancel({ loanId: loan._id }))}>
            Cancel request
          </button>
        )}
      </div>
      <ErrorText error={error} />
    </li>
  );
}
