import { ValidationIssue } from "@/lib/types";

export function ValidationIssuesList({ issues }: { issues: ValidationIssue[] }) {
  if (issues.length === 0) {
    return <p className="text-sm text-emerald-700">No validation issues. This document is clean.</p>;
  }

  return (
    <ul className="space-y-2">
      {issues.map((issue) => (
        <li
          key={issue.id}
          className={`rounded-md border px-3 py-2 text-sm ${
            issue.severity === "ERROR" ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-800"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs uppercase tracking-wide">{issue.code}</span>
            {issue.field && <span className="text-xs text-slate-500">field: {issue.field}</span>}
          </div>
          <p className="mt-1">{issue.message}</p>
        </li>
      ))}
    </ul>
  );
}
