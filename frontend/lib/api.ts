import {
  DocumentDetail,
  DocumentStatus,
  FileType,
  PaginatedResponse,
  DocumentSummary,
  ProcessingJob,
  SearchResponse,
  UploadResultItem,
} from "@/lib/types";

const PROXY_BASE = "/api/proxy";

class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${PROXY_BASE}${path}`, {
    ...init,
    headers: { ...(init?.headers ?? {}) },
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(body?.error?.message ?? `Request failed with status ${res.status}`, res.status);
  }
  return res.json() as Promise<T>;
}

export async function uploadDocuments(files: File[]): Promise<{ results: UploadResultItem[] }> {
  const form = new FormData();
  files.forEach((file) => form.append("files", file));
  return request("/documents", { method: "POST", body: form });
}

export interface ListDocumentsParams {
  status?: DocumentStatus;
  fileType?: FileType;
  page?: number;
  pageSize?: number;
}

export async function listDocuments(params: ListDocumentsParams = {}): Promise<PaginatedResponse<DocumentSummary>> {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v !== undefined && qs.set(k, String(v)));
  return request(`/documents?${qs.toString()}`);
}

export async function getDocument(id: string): Promise<DocumentDetail> {
  return request(`/documents/${id}`);
}

export async function reprocessDocument(id: string): Promise<{ documentId: string; jobId: string; status: string }> {
  return request(`/documents/${id}/reprocess`, { method: "POST" });
}

export async function correctDocument(
  id: string,
  field: string,
  newValue: string | number | null,
  correctedBy?: string,
): Promise<{ documentId: string; field: string; newValue: unknown; remainingIssues: number }> {
  return request(`/documents/${id}/corrections`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ field, newValue, correctedBy }),
  });
}

export interface ListJobsParams {
  documentId?: string;
  status?: ProcessingJob["status"];
  page?: number;
  pageSize?: number;
}

export async function listJobs(params: ListJobsParams = {}): Promise<PaginatedResponse<ProcessingJob>> {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v !== undefined && qs.set(k, String(v)));
  return request(`/jobs?${qs.toString()}`);
}

export interface SearchParams {
  q?: string;
  mode?: "keyword" | "semantic" | "hybrid";
  status?: DocumentStatus;
  fileType?: FileType;
  supplier?: string;
  page?: number;
  pageSize?: number;
}

export async function searchDocuments(params: SearchParams): Promise<SearchResponse> {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v !== undefined && qs.set(k, String(v)));
  return request(`/search?${qs.toString()}`);
}

export { ApiError };
