"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { ActivityList, Badge, Empty, Loading, LoanStatusBadge, PageTitle } from "@/components/ui";
import { errorMessage, formatRange, timeAgo } from "@/lib/format";

/**
 * Admin console. The nav link is hidden for non-admins, but the real guard
 * is requireAdmin() in every admin query/mutation: a non-admin calling these
 * directly gets a FORBIDDEN error.
 */
export default function AdminPage() {
  const me = useQuery(api.users.me);
  if (me === undefined) return <Loading />;
  if (me?.role !== "admin") return <Empty>Admins only.</Empty>;
  return (
    <>
      <PageTitle title="Admin" subtitle="Automation health, people, the audit log and every loan." />
      <div className="space-y-10">
        <AutomationHealth />
        <Users />
        <AuditLog />
        <AllLoans />
      </div>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function AutomationHealth() {
  const health = useQuery(api.admin.automationHealth);
  const retry = useMutation(api.admin.retryDelivery);
  if (!health) return <Loading />;
  const allClear =
    health.failedDeliveries.length === 0 && health.workflowErrors.length === 0 &&
    health.failedReminders.length === 0 && health.retryingCount === 0;

  return (
    <Section title="Automation health">
      {allClear ? (
        <p className="card text-sm text-green-800">✓ All notifications delivered, no workflow errors.</p>
      ) : (
        <div className="card space-y-4 text-sm">
          {health.retryingCount > 0 && (
            <p className="text-amber-800">{health.retryingCount} notification(s) retrying with backoff.</p>
          )}
          {health.failedDeliveries.length > 0 && (
            <div>
              <h3 className="font-medium">Webhook deliveries to n8n that failed</h3>
              <ul className="mt-1 divide-y divide-stone-100">
                {health.failedDeliveries.map((d) => (
                  <li key={d._id} className="flex items-center justify-between gap-2 py-1.5">
                    <span>
                      <code className="text-xs">{d.type}</code> · {d.attempts} attempt(s) · {d.lastError} ·{" "}
                      {timeAgo(d.createdAt)}
                    </span>
                    <button className="btn-secondary" onClick={() => retry({ outboxId: d._id }).catch((e) => alert(errorMessage(e)))}>
                      Retry
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {health.workflowErrors.length > 0 && (
            <div>
              <h3 className="font-medium">n8n workflow errors</h3>
              <ul className="mt-1 list-disc pl-5">
                {health.workflowErrors.map((e) => <li key={e._id}>{e.detail} · {timeAgo(e.occurredAt)}</li>)}
              </ul>
            </div>
          )}
          {health.failedReminders.length > 0 && (
            <div>
              <h3 className="font-medium">Overdue reminders that failed to send</h3>
              <ul className="mt-1 list-disc pl-5">
                {health.failedReminders.map((e) => <li key={e._id}>{e.detail ?? "unknown error"} · {timeAgo(e.occurredAt)}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

function Users() {
  const users = useQuery(api.admin.users);
  const setTrusted = useMutation(api.admin.setTrustedLender);
  if (!users) return <Loading />;
  return (
    <Section title="People">
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-stone-200 text-xs uppercase text-stone-500">
            <tr><th className="p-3">Name</th><th className="p-3">Email</th><th className="p-3">Role</th><th className="p-3">Listings</th><th className="p-3">Trusted Lender</th></tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {users.map((u) => (
              <tr key={u._id}>
                <td className="p-3">{u.firstName}</td>
                <td className="p-3 text-stone-500">{u.maskedEmail ?? "—"}</td>
                <td className="p-3">{u.role === "admin" ? <Badge tone="blue">admin</Badge> : "user"}</td>
                <td className="p-3">{u.activeListings}</td>
                <td className="p-3">
                  <label className="inline-flex items-center gap-2">
                    <input type="checkbox" checked={u.trustedLender}
                      onChange={(e) => setTrusted({ userId: u._id, trusted: e.target.checked }).catch((err) => alert(errorMessage(err)))} />
                    {u.trustedLender ? "Trusted" : "—"}
                  </label>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

/** Last 50 admin actions. Read-only: the log can't be edited from the app. */
function AuditLog() {
  const entries = useQuery(api.admin.auditLog);
  if (!entries) return <Loading />;
  return (
    <Section title="Audit log">
      {entries.length === 0 ? <Empty>No admin actions yet.</Empty> : (
        <ul className="card divide-y divide-stone-100 py-1 text-sm">
          {entries.map((e) => (
            <li key={e._id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
              <span><strong>{e.actor}</strong> · {e.details}</span>
              <span className="text-xs text-stone-500" title={new Date(e.at).toLocaleString()}>{timeAgo(e.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function AllLoans() {
  const loans = useQuery(api.admin.allLoans);
  if (!loans) return <Loading />;
  return (
    <Section title={`All loans (${loans.length})`}>
      {loans.length === 0 ? <Empty>No loans yet.</Empty> : (
        <ul className="space-y-2">
          {loans.map((l) => (
            <li key={l._id} className="card py-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  <strong>{l.toolName}</strong> · {l.ownerFirstName} → {l.borrowerFirstName} · {formatRange(l.startDate, l.endDate)}
                </span>
                <LoanStatusBadge status={l.status} overdue={l.overdue} />
              </div>
              <ActivityList activity={l.activity} />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
