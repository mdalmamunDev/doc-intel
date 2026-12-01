"use client";

import { useState } from "react";
import Link from "next/link";
import { searchDocuments, ApiError, SearchParams } from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";
import { SearchResultItem } from "@/lib/types";

export default function SearchPage() {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<NonNullable<SearchParams["mode"]>>("hybrid");
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  async function runSearch(e?: React.FormEvent) {
    e?.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await searchDocuments({ q: query || undefined, mode });
      setResults(res.items);
      setHasSearched(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Search failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Search documents</h1>
        <p className="text-sm text-slate-600">
          <strong>Keyword</strong> matches exact words (Postgres full-text search). <strong>Semantic</strong> matches by
          meaning (vector similarity). <strong>Hybrid</strong> combines both.
        </p>
      </div>

      <form onSubmit={runSearch} className="flex gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="e.g. Acme Corporation, INV-2024-001, overdue invoices..."
          className="input"
        />
        <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className="input w-36">
          <option value="hybrid">Hybrid</option>
          <option value="keyword">Keyword</option>
          <option value="semantic">Semantic</option>
        </select>
        <button type="submit" className="btn" disabled={loading}>
          Search
        </button>
      </form>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="space-y-2">
        {results.map((item) => (
          <Link
            key={item.documentId}
            href={`/documents/${item.documentId}`}
            className="card block hover:border-slate-400"
          >
            <div className="flex items-center justify-between">
              <span className="font-medium">{item.originalFilename}</span>
              <StatusBadge status={item.status} />
            </div>
            <div className="mt-1 flex gap-4 text-xs text-slate-500">
              <span>Invoice: {item.invoiceNumber ?? "—"}</span>
              <span>Supplier: {item.supplierName ?? "—"}</span>
              <span>Total: {item.total ?? "—"}</span>
              <span>Match: {item.matchType}</span>
              <span>Score: {item.score.toFixed(3)}</span>
            </div>
            {item.snippet && <p className="mt-2 line-clamp-2 text-sm text-slate-600">{item.snippet}</p>}
          </Link>
        ))}
        {hasSearched && results.length === 0 && !loading && (
          <p className="text-sm text-slate-400">No results found.</p>
        )}
      </div>
    </div>
  );
}
