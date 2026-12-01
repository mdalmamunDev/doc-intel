"use client";

import { useState } from "react";
import Link from "next/link";
import { FileDropzone } from "@/components/FileDropzone";
import { StatusBadge } from "@/components/StatusBadge";
import { uploadDocuments, ApiError } from "@/lib/api";
import { UploadResultItem } from "@/lib/types";

export default function UploadPage() {
  const [results, setResults] = useState<UploadResultItem[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFiles(files: File[]) {
    setIsUploading(true);
    setError(null);
    try {
      const { results: uploadResults } = await uploadDocuments(files);
      setResults((prev) => [...uploadResults, ...prev]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Upload failed");
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Upload documents</h1>
        <p className="text-sm text-slate-600">
          Upload one or more invoices, receipts, or spreadsheets. Each file is processed in the background — track
          progress on the <Link href="/jobs" className="underline">Jobs</Link> page.
        </p>
      </div>

      <FileDropzone onFilesSelected={handleFiles} disabled={isUploading} />
      {isUploading && <p className="text-sm text-slate-500">Uploading…</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}

      {results.length > 0 && (
        <div className="card">
          <h2 className="mb-3 font-medium">Upload results</h2>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-1.5 pr-2 font-medium">File</th>
                <th className="py-1.5 pr-2 font-medium">Status</th>
                <th className="py-1.5 pr-2 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody>
              {results.map((r, idx) => (
                <tr key={`${r.originalFilename}-${idx}`} className="border-b border-slate-100">
                  <td className="py-1.5 pr-2">{r.originalFilename}</td>
                  <td className="py-1.5 pr-2">
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="py-1.5 pr-2 text-slate-500">
                    {r.error && <span className="text-red-600">{r.error}</span>}
                    {r.duplicateOfExistingUpload && "Already uploaded previously"}
                    {r.documentId && !r.duplicateOfExistingUpload && (
                      <Link href={`/documents/${r.documentId}`} className="underline">
                        View document
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
