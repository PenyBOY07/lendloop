"use client";

import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { errorMessage, localIsoDate } from "@/lib/format";
import { ErrorText } from "./ui";

export function RequestForm({ toolId, onDone }: { toolId: Id<"tools">; onDone: (sent: boolean) => void }) {
  const request = useMutation(api.loans.request);
  const [startDate, setStart] = useState(localIsoDate(1));
  const [endDate, setEnd] = useState(localIsoDate(3));
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await request({ toolId, startDate, endDate, message: message.trim() || undefined });
      onDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-2 border-t border-stone-100 pt-3">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label" htmlFor={`start-${toolId}`}>From</label>
          <input id={`start-${toolId}`} type="date" className="input" required min={localIsoDate()}
            value={startDate} onChange={(e) => setStart(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor={`end-${toolId}`}>Until</label>
          <input id={`end-${toolId}`} type="date" className="input" required min={startDate}
            value={endDate} onChange={(e) => setEnd(e.target.value)} />
        </div>
      </div>
      <div>
        <label className="label" htmlFor={`msg-${toolId}`}>Note to the owner (optional)</label>
        <input id={`msg-${toolId}`} className="input" maxLength={300} value={message}
          onChange={(e) => setMessage(e.target.value)} placeholder="What's it for?" />
      </div>
      <ErrorText error={error} />
      <div className="flex gap-2">
        <button className="btn-primary" disabled={saving}>Send request</button>
        <button type="button" className="btn-secondary" onClick={() => onDone(false)}>Cancel</button>
      </div>
    </form>
  );
}
