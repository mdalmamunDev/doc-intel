import Link from "next/link";
import { serverGet } from "@/lib/server-api";
import { StatusBadge } from "@/components/StatusBadge";
import { PaginatedResponse, DocumentSummary } from "@/lib/types";

export const dynamic = "force-dynamic";

async function getOverviewData() {
  try {
    const [documents, counts] = await Promise.all([
      serverGet<PaginatedResponse<DocumentSummary>>("/documents?pageSize=10"),
      serverGet<Record<string, number>>("/jobs/queue/counts"),
    ]);
    return { documents, counts, error: null as string | null };
  } catch (err) {
    return {
      documents: { items: [], total: 0, page: 1, pageSize: 10 } as PaginatedResponse<DocumentSummary>,
      counts: {},
      error: err instanceof Error ? err.message : "Failed to reach the backend API",
    };
  }
}

export default async function OverviewPage() {
  const { documents, counts, error } = await getOverviewData();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Overview</h1>
        <p className="text-sm text-slate-600">
          Upload invoices, receipts, and spreadsheets for automated extraction, validation, and search.
        </p>
      </div>

      {error && (
        <div className="card border-red-200 bg-red-50 text-sm text-red-700">
          Could not reach the backend API ({error}). Is it running at the configured API_BASE_URL?
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
        {["waiting", "active", "completed", "failed", "delayed"].map((key) => (
          <div key={key} className="card text-center">
            <p className="text-2xl font-semibold">{counts[key] ?? 0}</p>
            <p className="text-xs uppercase tracking-wide text-slate-500">{key}</p>
          </div>
        ))}
      </div>

      <div className="card">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-medium">Recent documents</h2>
          <Link href="/upload" className="btn">
            Upload documents
          </Link>
        </div>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th className="py-1.5 pr-2 font-medium">File</th>
              <th className="py-1.5 pr-2 font-medium">Status</th>
              <th className="py-1.5 pr-2 font-medium">Invoice #</th>
              <th className="py-1.5 pr-2 font-medium">Supplier</th>
              <th className="py-1.5 pr-2 font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {documents.items.map((doc) => (
              <tr key={doc.id} className="border-b border-slate-100">
                <td className="py-1.5 pr-2">
                  <Link href={`/documents/${doc.id}`} className="text-slate-900 underline-offset-2 hover:underline">
                    {doc.originalFilename}
                  </Link>
                </td>
                <td className="py-1.5 pr-2">
                  <StatusBadge status={doc.status} />
                </td>
                <td className="py-1.5 pr-2">{doc.extraction?.invoiceNumber ?? "—"}</td>
                <td className="py-1.5 pr-2">{doc.extraction?.supplierName ?? "—"}</td>
                <td className="py-1.5 pr-2">
                  {doc.extraction?.total ?? "—"} {doc.extraction?.currency ?? ""}
                </td>
              </tr>
            ))}
            {documents.items.length === 0 && (
              <tr>
                <td colSpan={5} className="py-6 text-center text-slate-400">
                  No documents uploaded yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
