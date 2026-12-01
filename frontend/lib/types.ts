export type DocumentStatus =
  | "UPLOADED"
  | "QUEUED"
  | "PROCESSING"
  | "EXTRACTING"
  | "VALIDATING"
  | "COMPLETED"
  | "NEEDS_REVIEW"
  | "FAILED";

export type FileType = "PDF" | "JPG" | "PNG" | "TIFF" | "XLSX" | "XLS" | "CSV";

export interface LineItem {
  id: string;
  description: string | null;
  quantity: number | string | null;
  unitPrice: number | string | null;
  lineTotal: number | string | null;
  confidence: number | null;
}

export interface Extraction {
  id: string;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  supplierName: string | null;
  customerName: string | null;
  subtotal: number | string | null;
  tax: number | string | null;
  total: number | string | null;
  currency: string | null;
  fieldConfidence: Record<string, number> | null;
  extractionMethod: string;
  lineItems: LineItem[];
}

export interface ValidationIssue {
  id: string;
  severity: "ERROR" | "WARNING";
  code: string;
  field: string | null;
  message: string;
  createdAt: string;
}

export interface Page {
  id: string;
  pageNumber: number;
  rawText: string | null;
  ocrConfidence: number | null;
  method: "TEXT_LAYER" | "OCR" | "SPREADSHEET";
}

export interface Correction {
  id: string;
  field: string;
  oldValue: string | null;
  newValue: string;
  correctedBy: string | null;
  correctedAt: string;
}

export interface CrossVerification {
  id: string;
  sourceDocumentId: string;
  targetDocumentId: string;
  matchedOn: string;
  isConsistent: boolean;
  discrepancies: string[];
}

export interface ProcessingJob {
  id: string;
  documentId: string;
  type: string;
  status: "PENDING" | "ACTIVE" | "COMPLETED" | "FAILED";
  attempts: number;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  document?: { originalFilename: string; status: DocumentStatus; fileType: FileType };
}

export interface DocumentSummary {
  id: string;
  originalFilename: string;
  mimeType: string;
  fileType: FileType;
  sizeBytes: number;
  status: DocumentStatus;
  pageCount: number | null;
  errorMessage: string | null;
  uploadedAt: string;
  updatedAt: string;
  extraction?: Pick<Extraction, "invoiceNumber" | "supplierName" | "total" | "currency"> | null;
}

export interface DocumentDetail extends DocumentSummary {
  extraction: Extraction | null;
  validationIssues: ValidationIssue[];
  pages: Page[];
  corrections: Correction[];
  crossChecksFrom: CrossVerification[];
  crossChecksTo: CrossVerification[];
  jobs: ProcessingJob[];
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface SearchResultItem {
  documentId: string;
  originalFilename: string;
  status: DocumentStatus;
  fileType: FileType;
  supplierName: string | null;
  invoiceNumber: string | null;
  total: number | null;
  score: number;
  matchType: "keyword" | "semantic";
  snippet: string | null;
}

export interface SearchResponse {
  items: SearchResultItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface UploadResultItem {
  originalFilename: string;
  documentId: string | null;
  status: DocumentStatus | "REJECTED";
  duplicateOfExistingUpload?: boolean;
  error?: string;
}
