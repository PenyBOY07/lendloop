"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useState } from "react";
import { api } from "../../../../../convex/_generated/api";
import { ToolForm } from "@/components/ToolForm";
import { Badge, Empty, ErrorText, Loading, PageTitle } from "@/components/ui";
import { errorMessage, formatRange } from "@/lib/format";
import { CATEGORY_LABELS, CONDITION_LABELS } from "@/lib/labels";

type MyTool = NonNullable<FunctionReturnType<typeof api.tools.mine>>[number];

export default function MyListingsPage() {
  const tools = useQuery(api.tools.mine);
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageTitle
        title="My listings"
        subtitle="Tools you're lending to the neighbourhood."
        action={!adding && <button className="btn-primary" onClick={() => setAdding(true)}>+ List a tool</button>}
      />
      {adding && <div className="mb-6"><ToolForm onDone={() => setAdding(false)} /></div>}
      {tools == null ? <Loading /> : tools.length === 0 ? (
        <Empty>You haven&apos;t listed anything yet.</Empty>
      ) : (
        <ul className="space-y-3">{tools.map((t) => <Listing key={t._id} tool={t} />)}</ul>
      )}
    </>
  );
}

function Listing({ tool }: { tool: MyTool }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = useMutation(api.tools.remove);

  if (editing) {
    return (
      <li>
        <ToolForm
          toolId={tool._id}
          // Only the editable fields: extra keys would fail the server's argument validator.
          initial={{ name: tool.name, category: tool.category, condition: tool.condition, description: tool.description }}
          onDone={() => setEditing(false)}
        />
      </li>
    );
  }

  async function onRemove() {
    if (!confirm(`Remove "${tool.name}"? Any open requests will be cancelled.`)) return;
    setError(null);
    try {
      await remove({ toolId: tool._id });
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <li className="card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{tool.name}</h3>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <Badge>{CATEGORY_LABELS[tool.category]}</Badge>
            <Badge>Condition: {CONDITION_LABELS[tool.condition]}</Badge>
            {tool.availability === "available" ? <Badge tone="green">Available</Badge> : <Badge tone="amber">On loan</Badge>}
          </div>
        </div>
        <div className="flex gap-2">
          <button className="btn-secondary" onClick={() => setEditing(true)}>Edit</button>
          <button className="btn-danger" onClick={onRemove}>Remove</button>
        </div>
      </div>
      {tool.description && <p className="mt-2 text-sm text-stone-700">{tool.description}</p>}
      {tool.bookings.length > 0 && (
        <p className="mt-1 text-xs text-stone-500">Booked: {tool.bookings.map((b) => formatRange(b.startDate, b.endDate)).join(", ")}</p>
      )}
      {tool.pendingRequests > 0 && (
        <Link href="/my/incoming" className="mt-2 inline-block text-sm text-brand underline">
          {tool.pendingRequests} pending request{tool.pendingRequests > 1 ? "s" : ""} →
        </Link>
      )}
      <ErrorText error={error} />
    </li>
  );
}
