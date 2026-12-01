"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { listJobs } from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";
import { ProcessingJob } from "@/lib/types";

const POLL_INTERVAL_MS = 4000;

export default function JobsPage() {
  const [jobs, setJobs] = useState<ProcessingJob[]>([]);
  const [statusFilter, setStatusFilter] = useState<ProcessingJob["status"] | "">("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function poll() {
      try {
        const res = await listJobs({ status: statusFilter || undefined, pageSize: 50 });
        if (!cancelled) {
          setJobs(res.items);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load jobs");
      }
    }

    poll();
    const interval = setInterval(poll, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [statusFilter]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Processing jobs</h1>
          <p className="text-sm text-slate-600">Auto-refreshes every {POLL_INTERVAL_MS / 1000}s.</p>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as ProcessingJob["status"] | "")}
          className="input w-40"
        >
          <option value="">All statuses</option>
          <option value="PENDING">Pending</option>
          <option value="ACTIVE">Active</option>
          <option value="COMPLETED">Completed</option>
          <option value="FAILED">Failed</option>
        </select>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th className="py-1.5 pr-2 font-medium">File</th>
              <th className="py-1.5 pr-2 font-medium">Job status</th>
              <th className="py-1.5 pr-2 font-medium">Attempts</th>
              <th className="py-1.5 pr-2 font-medium">Error</th>
              <th className="py-1.5 pr-2 font-medium">Started</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <tr key={job.id} className="border-b border-slate-100">
                <td className="py-1.5 pr-2">
                  <Link href={`/documents/${job.documentId}`} className="underline-offset-2 hover:underline">
                    {job.document?.originalFilename ?? job.documentId}
                  </Link>
                </td>
                <td className="py-1.5 pr-2">
                  <StatusBadge status={job.status} />
                </td>
                <td className="py-1.5 pr-2">{job.attempts}</td>
                <td className="py-1.5 pr-2 text-red-600">{job.error ?? ""}</td>
                <td className="py-1.5 pr-2 text-slate-500">{job.startedAt ? new Date(job.startedAt).toLocaleString() : "—"}</td>
              </tr>
            ))}
            {jobs.length === 0 && (
              <tr>
                <td colSpan={5} className="py-6 text-center text-slate-400">
                  No jobs yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
