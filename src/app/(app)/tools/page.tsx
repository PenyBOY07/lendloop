"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CategoryFilter } from "@/components/CategoryFilter";
import { RequestForm } from "@/components/RequestForm";
import { ToolForm } from "@/components/ToolForm";
import { Badge, Empty, Loading, PageTitle, TrustedBadge } from "@/components/ui";
import { errorMessage, formatRange } from "@/lib/format";
import { CATEGORY_LABELS, CONDITION_LABELS, type Category } from "@/lib/labels";

export default function BrowsePage() {
  const [category, setCategory] = useState<Category | undefined>();
  const [adding, setAdding] = useState(false);
  const tools = useQuery(api.tools.list, { category });
  const me = useQuery(api.users.me);

  return (
    <>
      <PageTitle
        title="Browse tools"
        subtitle="Everything on the board, with what's free right now."
        action={!adding && <button className="btn-primary" onClick={() => setAdding(true)}>+ List a tool</button>}
      />
      {adding && <div className="mb-6"><ToolForm onDone={() => setAdding(false)} /></div>}
      <CategoryFilter value={category} onChange={setCategory} />
      {tools == null ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>No tools in this category yet.</Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {tools.map((tool) => (
            <ToolCard key={tool._id} tool={tool} isAdmin={me?.role === "admin"} />
          ))}
        </ul>
      )}
    </>
  );
}

type Tool = NonNullable<FunctionReturnType<typeof api.tools.list>>[number];

function ToolCard({ tool, isAdmin }: { tool: Tool; isAdmin: boolean }) {
  const [requesting, setRequesting] = useState(false);
  const [sent, setSent] = useState(false);
  const remove = useMutation(api.tools.remove);

  async function adminRemove(toolId: Id<"tools">) {
    if (!confirm(`Remove "${tool.name}" from LendLoop? Open requests will be cancelled.`)) return;
    try {
      await remove({ toolId });
    } catch (e) {
      alert(errorMessage(e));
    }
  }

  return (
    <li className="card flex flex-col">
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-semibold">{tool.name}</h3>
        {tool.availability === "available" ? <Badge tone="green">Available</Badge> : <Badge tone="amber">On loan</Badge>}
      </div>
      <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
        <Badge>{CATEGORY_LABELS[tool.category]}</Badge>
        <Badge>Condition: {CONDITION_LABELS[tool.condition]}</Badge>
      </div>
      {tool.description && <p className="mt-2 text-sm text-stone-700">{tool.description}</p>}
      <p className="mt-2 flex items-center gap-2 text-xs text-stone-500">
        {tool.isMine ? "Your listing" : <>Lent by {tool.owner.firstName}</>}
        {tool.owner.trustedLender && <TrustedBadge />}
      </p>
      {tool.bookings.length > 0 && (
        <p className="mt-1 text-xs text-stone-500">
          Booked: {tool.bookings.map((b) => formatRange(b.startDate, b.endDate)).join(", ")}
        </p>
      )}
      <div className="mt-auto pt-3">
        {!tool.isMine && !requesting && (
          <div className="flex flex-wrap gap-2">
            {tool.iHaveAPendingRequest || sent ? (
              <span className="text-sm text-stone-600">Request sent ✓</span>
            ) : (
              <button className="btn-secondary" onClick={() => setRequesting(true)}>Request to borrow</button>
            )}
            {isAdmin && <button className="btn-danger" onClick={() => adminRemove(tool._id)}>Remove (admin)</button>}
          </div>
        )}
        {requesting && (
          <RequestForm toolId={tool._id} onDone={(ok) => { setRequesting(false); if (ok) setSent(true); }} />
        )}
      </div>
    </li>
  );
}
