"use client";

import { CATEGORIES, CATEGORY_LABELS, type Category } from "@/lib/labels";

export function CategoryFilter({ value, onChange }: { value: Category | undefined; onChange: (c: Category | undefined) => void }) {
  const chip = (active: boolean) =>
    `rounded-full px-3 py-1 text-sm ring-1 ring-inset ${
      active ? "bg-brand text-white ring-brand" : "bg-white text-stone-700 ring-stone-300 hover:bg-stone-100"
    }`;
  return (
    <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Filter by category">
      <button className={chip(value === undefined)} onClick={() => onChange(undefined)}>All</button>
      {CATEGORIES.map((c) => (
        <button key={c} className={chip(value === c)} onClick={() => onChange(c)} aria-pressed={value === c}>
          {CATEGORY_LABELS[c]}
        </button>
      ))}
    </div>
  );
}
