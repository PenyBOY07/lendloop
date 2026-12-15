"use client";

import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { errorMessage } from "@/lib/format";
import { CATEGORIES, CATEGORY_LABELS, CONDITIONS, CONDITION_LABELS, type Category, type Condition } from "@/lib/labels";
import { ErrorText } from "./ui";

type Values = { name: string; category: Category; condition: Condition; description: string };

/** Create a listing, or edit one when `toolId` is given. */
export function ToolForm({
  toolId,
  initial,
  onDone,
}: {
  toolId?: Id<"tools">;
  initial?: Values;
  onDone: () => void;
}) {
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const [values, setValues] = useState<Values>(
    initial ?? { name: "", category: "power_tools", condition: "good", description: "" },
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof Values>(k: K, v: Values[K]) => setValues((s) => ({ ...s, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (toolId) await update({ toolId, ...values });
      else await create(values);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-3">
          <label className="label" htmlFor="tool-name">Name</label>
          <input id="tool-name" className="input" required minLength={2} maxLength={80}
            value={values.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Cordless drill" />
        </div>
        <div>
          <label className="label" htmlFor="tool-category">Category</label>
          <select id="tool-category" className="input" value={values.category}
            onChange={(e) => set("category", e.target.value as Category)}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="tool-condition">Condition</label>
          <select id="tool-condition" className="input" value={values.condition}
            onChange={(e) => set("condition", e.target.value as Condition)}>
            {CONDITIONS.map((c) => <option key={c} value={c}>{CONDITION_LABELS[c]}</option>)}
          </select>
        </div>
        <div className="sm:col-span-3">
          <label className="label" htmlFor="tool-description">Short description</label>
          <textarea id="tool-description" className="input" rows={2} maxLength={500}
            value={values.description} onChange={(e) => set("description", e.target.value)}
            placeholder="What's included, any tips or care notes" />
        </div>
      </div>
      <ErrorText error={error} />
      <div className="flex gap-2">
        <button className="btn-primary" disabled={saving}>{toolId ? "Save changes" : "List tool"}</button>
        <button type="button" className="btn-secondary" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}
