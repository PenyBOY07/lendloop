import type { ReactNode } from "react";
import { timeAgo } from "@/lib/format";
import type { LoanStatus } from "@/lib/labels";

type Tone = "green" | "amber" | "red" | "stone" | "blue" | "teal";
const TONES: Record<Tone, string> = {
  green: "bg-green-50 text-green-800 ring-green-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-red-50 text-red-800 ring-red-200",
  stone: "bg-stone-100 text-stone-700 ring-stone-200",
  blue: "bg-sky-50 text-sky-800 ring-sky-200",
  teal: "bg-teal-50 text-teal-800 ring-teal-200",
};

export function Badge({ tone = "stone", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${TONES[tone]}`}>
      {children}
    </span>
  );
}

export function TrustedBadge() {
  return <Badge tone="teal">✓ Trusted Lender</Badge>;
}

const STATUS: Record<LoanStatus, { label: string; tone: Tone }> = {
  pending: { label: "Pending", tone: "amber" },
  approved: { label: "Approved", tone: "green" },
  declined: { label: "Declined", tone: "stone" },
  cancelled: { label: "Cancelled", tone: "stone" },
  returned: { label: "Returned", tone: "blue" },
};

export function LoanStatusBadge({ status, overdue, started }: { status: LoanStatus; overdue?: boolean; started?: boolean }) {
  if (overdue) return <Badge tone="red">Overdue</Badge>;
  if (status === "approved") return <Badge tone="green">{started ? "On loan" : "Approved"}</Badge>;
  return <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>;
}

type Activity = {
  kind: "notification" | "overdue_reminder" | "workflow_error";
  eventType?: "loan.requested" | "loan.approved" | "loan.declined" | "loan.cancelled" | "loan.returned";
  status: "sent" | "failed";
  occurredAt: number;
};

const EMAIL_LABEL: Record<NonNullable<Activity["eventType"]>, string> = {
  "loan.requested": "Request email",
  "loan.approved": "Approval email",
  "loan.declined": "Decline email",
  "loan.cancelled": "Cancellation email",
  "loan.returned": "Return email",
};

function activityLabel(a: Activity) {
  if (a.kind === "overdue_reminder") return "Overdue reminder";
  if (a.kind === "notification") return a.eventType ? EMAIL_LABEL[a.eventType] : "Email notification";
  return "Automation";
}

/** Bonus: recent automation activity, e.g. "Reminder sent 2 days ago". */
export function ActivityList({ activity }: { activity: Activity[] }) {
  if (activity.length === 0) return null;
  return (
    <ul className="mt-2 space-y-0.5 text-xs text-stone-500">
      {activity.slice(0, 3).map((a, i) => (
        <li key={i}>
          {a.status === "failed" ? "⚠ " : "↳ "}
          {activityLabel(a)}{" "}
          {a.status === "sent" ? "sent" : "failed"} {timeAgo(a.occurredAt)}
        </li>
      ))}
    </ul>
  );
}

export function PageTitle({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-stone-600">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="card text-center text-sm text-stone-500">{children}</p>;
}

export function Loading() {
  return <p className="text-sm text-stone-500">Loading…</p>;
}

export function ErrorText({ error }: { error: string | null }) {
  if (!error) return null;
  return <p role="alert" className="text-sm text-red-700">{error}</p>;
}
