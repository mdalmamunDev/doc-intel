"use client";

import { useState } from "react";

interface EditableFieldProps {
  label: string;
  value: string | number | null;
  confidence?: number | null;
  onSave: (newValue: string) => Promise<void>;
}

export function EditableField({ label, value, confidence, onSave }: EditableFieldProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value == null ? "" : String(value));
  const [saving, setSaving] = useState(false);

  const isLowConfidence = confidence != null && confidence < 0.5;

  async function handleSave() {
    setSaving(true);
    try {
      await onSave(draft);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <div className="flex items-center gap-1 text-xs uppercase tracking-wide text-slate-500">
        {label}
        {isLowConfidence && <span title="Low extraction confidence" className="text-amber-600">⚠</span>}
      </div>
      {editing ? (
        <div className="mt-1 flex gap-1">
          <input className="input" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
          <button className="btn" onClick={handleSave} disabled={saving}>
            Save
          </button>
          <button className="btn-secondary" onClick={() => setEditing(false)} disabled={saving}>
            Cancel
          </button>
        </div>
      ) : (
        <div className="mt-1 flex items-center gap-2">
          <span className={value == null ? "text-slate-400" : ""}>{value ?? "unknown"}</span>
          <button className="text-xs text-slate-400 underline hover:text-slate-700" onClick={() => setEditing(true)}>
            edit
          </button>
        </div>
      )}
    </div>
  );
}
