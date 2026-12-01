import { DocumentStatus } from "@/lib/types";

const STYLES: Record<string, string> = {
  UPLOADED: "bg-slate-100 text-slate-700",
  QUEUED: "bg-blue-100 text-blue-700",
  PROCESSING: "bg-blue-100 text-blue-700",
  EXTRACTING: "bg-indigo-100 text-indigo-700",
  VALIDATING: "bg-indigo-100 text-indigo-700",
  COMPLETED: "bg-emerald-100 text-emerald-700",
  NEEDS_REVIEW: "bg-amber-100 text-amber-700",
  FAILED: "bg-red-100 text-red-700",
  REJECTED: "bg-red-100 text-red-700",
  PENDING: "bg-slate-100 text-slate-700",
  ACTIVE: "bg-blue-100 text-blue-700",
};

export function StatusBadge({ status }: { status: DocumentStatus | string }) {
  return <span className={`badge ${STYLES[status] ?? "bg-slate-100 text-slate-700"}`}>{status.replace("_", " ")}</span>;
}
