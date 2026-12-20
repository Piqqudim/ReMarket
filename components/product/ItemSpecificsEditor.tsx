"use client";

import { Plus, X } from "lucide-react";

export type SpecificRow = { name: string; value: string };

export const CONDITION_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "NEW", label: "Brand new" },
  { value: "FOREIGN_USED", label: "Foreign used (Tokunbo)" },
  { value: "USED_LIKE_NEW", label: "Used — like new" },
  { value: "USED_GOOD", label: "Used — good" },
  { value: "USED_FAIR", label: "Used — fair" },
  { value: "REFURBISHED", label: "Refurbished" },
];

export function rowsFromAttributes(value: unknown): SpecificRow[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.entries(value as Record<string, unknown>)
    .filter((entry): entry is [string, string] => typeof entry[1] === "string")
    .map(([name, text]) => ({ name, value: text }));
}

export function attributesFromRows(rows: SpecificRow[]): Record<string, string> | null {
  const result: Record<string, string> = {};
  for (const row of rows) {
    const name = row.name.trim();
    const text = row.value.trim();
    if (name && text) result[name] = text;
  }
  return Object.keys(result).length ? result : null;
}

/**
 * Condition + item specifics ("Brand: Zara", "Size: 42"). Specifics feed
 * search filters and Google listings, so suggested names are offered first.
 */
export default function ItemSpecificsEditor({
  condition,
  rows,
  suggestions,
  disabled,
  onConditionChange,
  onRowsChange,
}: {
  condition: string;
  rows: SpecificRow[];
  suggestions: string[];
  disabled?: boolean;
  onConditionChange: (value: string) => void;
  onRowsChange: (rows: SpecificRow[]) => void;
}) {
  const used = new Set(rows.map((row) => row.name.trim().toLowerCase()));
  const unused = suggestions.filter((name) => !used.has(name.toLowerCase()));

  function update(index: number, patch: Partial<SpecificRow>) {
    onRowsChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  return (
    <section className="rounded-2xl border border-[var(--rm-border)] bg-white p-4 sm:p-5" aria-labelledby="item-specifics-heading">
      <h3 id="item-specifics-heading" className="text-sm font-bold text-[var(--rm-ink)]">Condition and item specifics</h3>
      <p className="mt-1 text-xs leading-5 text-[var(--rm-muted)]">Buyers filter by these details, and complete listings rank higher in ReMarket search and on Google.</p>

      <label htmlFor="product-condition" className="mt-4 block text-xs font-bold text-[var(--rm-ink)]">Condition</label>
      <select id="product-condition" value={condition} onChange={(event) => onConditionChange(event.target.value)} disabled={disabled} className="rm-input mt-2 h-11 w-full sm:max-w-xs">
        {CONDITION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>

      <div className="mt-4 space-y-2">
        {rows.map((row, index) => (
          <div key={index} className="flex gap-2">
            <input aria-label="Specific name" value={row.name} onChange={(event) => update(index, { name: event.target.value })} maxLength={40} placeholder="e.g. Brand" disabled={disabled} className="rm-input h-10 w-2/5 text-sm" />
            <input aria-label={`${row.name || "Specific"} value`} value={row.value} onChange={(event) => update(index, { value: event.target.value })} maxLength={80} placeholder="e.g. Samsung" disabled={disabled} className="rm-input h-10 min-w-0 flex-1 text-sm" />
            <button type="button" aria-label="Remove" onClick={() => onRowsChange(rows.filter((_, i) => i !== index))} disabled={disabled} className="rounded-lg px-2 text-[var(--rm-muted)] hover:bg-[var(--rm-surface-muted)]">
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {unused.map((name) => (
          <button key={name} type="button" disabled={disabled || rows.length >= 15} onClick={() => onRowsChange([...rows, { name, value: "" }])} className="inline-flex items-center gap-1 rounded-full border border-[var(--rm-border)] px-3 py-1 text-[11px] font-semibold hover:border-[var(--rm-coral)]">
            <Plus className="h-3 w-3" /> {name}
          </button>
        ))}
        <button type="button" disabled={disabled || rows.length >= 15} onClick={() => onRowsChange([...rows, { name: "", value: "" }])} className="inline-flex items-center gap-1 rounded-full border border-dashed border-[var(--rm-border)] px-3 py-1 text-[11px] font-semibold">
          <Plus className="h-3 w-3" /> Custom
        </button>
      </div>
    </section>
  );
}
