"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { getDocument, reprocessDocument, correctDocument, ApiError } from "@/lib/api";
import { DocumentDetail } from "@/lib/types";
import { StatusBadge } from "@/components/StatusBadge";
import { LineItemsTable } from "@/components/LineItemsTable";
import { ValidationIssuesList } from "@/components/ValidationIssuesList";
import { EditableField } from "@/components/EditableField";

const IN_PROGRESS_STATUSES = new Set(["QUEUED", "PROCESSING", "EXTRACTING", "VALIDATING"]);
const POLL_INTERVAL_MS = 3000;

export default function DocumentDetailPage() {
  const params = useParams<{ id: string }>();
  const [doc, setDoc] = useState<DocumentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reprocessing, setReprocessing] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await getDocument(params.id);
      setDoc(data);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load document");
    }
  }, [params.id]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!doc || !IN_PROGRESS_STATUSES.has(doc.status)) return;
    const interval = setInterval(load, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [doc, load]);

  async function handleReprocess() {
    setReprocessing(true);
    try {
      await reprocessDocument(params.id);
      await load();
    } finally {
      setReprocessing(false);
    }
  }

  async function handleCorrection(field: string, newValue: string) {
    await correctDocument(params.id, field, newValue === "" ? null : newValue);
    await load();
  }

  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!doc) return <p className="text-sm text-slate-500">Loading…</p>;

  const extraction = doc.extraction;
  const confidence = extraction?.fieldConfidence ?? {};

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-semibold">{doc.originalFilename}</h1>
          <p className="text-sm text-slate-500">
            {doc.fileType} · {(doc.sizeBytes / 1024).toFixed(1)} KB · {doc.pageCount ?? "?"} page(s) · uploaded{" "}
            {new Date(doc.uploadedAt).toLocaleString()}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={doc.status} />
          {(doc.status === "FAILED" || doc.status === "NEEDS_REVIEW") && (
            <button className="btn" onClick={handleReprocess} disabled={reprocessing}>
              {reprocessing ? "Re-queuing…" : "Reprocess"}
            </button>
          )}
        </div>
      </div>

      {doc.errorMessage && <div className="card border-red-200 bg-red-50 text-sm text-red-700">{doc.errorMessage}</div>}

      {IN_PROGRESS_STATUSES.has(doc.status) && (
        <div className="card border-blue-200 bg-blue-50 text-sm text-blue-700">Processing in progress… this page updates automatically.</div>
      )}

      {extraction && (
        <div className="card">
          <h2 className="mb-3 font-medium">Extracted fields</h2>
          <p className="mb-3 text-xs text-slate-500">
            Extraction method: <span className="font-mono">{extraction.extractionMethod}</span>
          </p>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <EditableField
              label="Invoice number"
              value={extraction.invoiceNumber}
              confidence={confidence.invoiceNumber}
              onSave={(v) => handleCorrection("invoiceNumber", v)}
            />
            <EditableField
              label="Invoice date"
              value={extraction.invoiceDate}
              confidence={confidence.invoiceDate}
              onSave={(v) => handleCorrection("invoiceDate", v)}
            />
            <EditableField
              label="Supplier"
              value={extraction.supplierName}
              confidence={confidence.supplierName}
              onSave={(v) => handleCorrection("supplierName", v)}
            />
            <EditableField
              label="Customer"
              value={extraction.customerName}
              confidence={confidence.customerName}
              onSave={(v) => handleCorrection("customerName", v)}
            />
            <EditableField
              label="Subtotal"
              value={extraction.subtotal}
              confidence={confidence.subtotal}
              onSave={(v) => handleCorrection("subtotal", v)}
            />
            <EditableField label="Tax" value={extraction.tax} confidence={confidence.tax} onSave={(v) => handleCorrection("tax", v)} />
            <EditableField
              label="Total"
              value={extraction.total}
              confidence={confidence.total}
              onSave={(v) => handleCorrection("total", v)}
            />
            <EditableField
              label="Currency"
              value={extraction.currency}
              confidence={confidence.currency}
              onSave={(v) => handleCorrection("currency", v)}
            />
          </div>
        </div>
      )}

      {extraction && (
        <div className="card">
          <h2 className="mb-3 font-medium">Line items</h2>
          <LineItemsTable items={extraction.lineItems} />
        </div>
      )}

      <div className="card">
        <h2 className="mb-3 font-medium">Validation</h2>
        <ValidationIssuesList issues={doc.validationIssues} />
      </div>

      {(doc.crossChecksFrom.length > 0 || doc.crossChecksTo.length > 0) && (
        <div className="card">
          <h2 className="mb-3 font-medium">Cross-document verification</h2>
          <ul className="space-y-2 text-sm">
            {[...doc.crossChecksFrom, ...doc.crossChecksTo].map((check) => (
              <li key={check.id} className={check.isConsistent ? "text-emerald-700" : "text-amber-700"}>
                Matched on {check.matchedOn} against document {check.targetDocumentId === doc.id ? check.sourceDocumentId : check.targetDocumentId}:{" "}
                {check.isConsistent ? "consistent" : check.discrepancies.join("; ")}
              </li>
            ))}
          </ul>
        </div>
      )}

      {doc.corrections.length > 0 && (
        <div className="card">
          <h2 className="mb-3 font-medium">Correction history</h2>
          <ul className="space-y-1 text-sm text-slate-600">
            {doc.corrections.map((c) => (
              <li key={c.id}>
                <span className="font-mono text-xs">{c.field}</span>: &ldquo;{c.oldValue ?? "unknown"}&rdquo; →{" "}
                &ldquo;{c.newValue}&rdquo; ({new Date(c.correctedAt).toLocaleString()})
              </li>
            ))}
          </ul>
        </div>
      )}

      {doc.pages.length > 0 && (
        <details className="card">
          <summary className="cursor-pointer font-medium">Raw extracted text ({doc.pages.length} page(s))</summary>
          <div className="mt-3 space-y-3">
            {doc.pages.map((page) => (
              <div key={page.id}>
                <p className="text-xs text-slate-500">
                  Page {page.pageNumber} · {page.method}
                  {page.ocrConfidence != null && ` · OCR confidence ${page.ocrConfidence.toFixed(1)}%`}
                </p>
                <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-slate-50 p-2 text-xs">
                  {page.rawText || "(no text extracted)"}
                </pre>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
