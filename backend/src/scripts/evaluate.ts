/**
 * Task 7 — Evaluation. Runs the document-processing + extraction pipeline
 * (Tasks 1 & 2, minus persistence) directly against a labeled dataset and
 * reports *actual measured* extraction accuracy, processing time, and
 * success/failure rate — no mocked numbers.
 *
 * Usage:
 *   npm run eval                  # uses eval/dataset/ground_truth.json
 *   npm run eval -- --dir path/to/other/dataset
 *
 * Deliberately avoids Postgres and Redis for its own logic (it calls
 * computeExtraction() and the OCR service's uncached callOcrService()
 * directly, never the checksum-cached wrappers the live pipeline uses), so
 * nothing here depends on either being reachable. A Redis client is still
 * constructed as a side effect of importing services/ocr.service.ts (shared
 * with the pipeline); if Redis is unreachable it retries quietly in the
 * background without blocking or failing this script.
 */
import fs from "node:fs";
import path from "node:path";
import { extractPdfText } from "../services/pdf.service";
import { parseSpreadsheet } from "../services/sheet.service";
import { callOcrService } from "../services/ocr.service";
import { computeExtraction } from "../services/extraction.service";
import { InvoiceExtraction } from "../schemas/invoice.schema";

interface GroundTruthEntry {
  file: string;
  expected: Partial<Record<keyof InvoiceExtraction, string | number | null>>;
}

interface FieldResult {
  field: string;
  expected: unknown;
  actual: unknown;
  correct: boolean;
}

interface DocumentResult {
  file: string;
  success: boolean;
  error?: string;
  processingTimeMs: number;
  fields: FieldResult[];
  allRequiredFieldsCorrect: boolean;
}

const COMPARABLE_FIELDS: Array<keyof InvoiceExtraction> = [
  "invoiceNumber",
  "invoiceDate",
  "supplierName",
  "customerName",
  "subtotal",
  "tax",
  "total",
  "currency",
];

function normalizeForCompare(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return value.toFixed(2);
  return String(value).trim().toLowerCase();
}

function fieldsMatch(expected: unknown, actual: unknown): boolean {
  if (expected === null || expected === undefined) return true; // no ground truth asserted for this field
  if (typeof expected === "number" || typeof actual === "number") {
    const e = Number(expected);
    const a = Number(actual);
    if (!Number.isFinite(e) || !Number.isFinite(a)) return normalizeForCompare(expected) === normalizeForCompare(actual);
    return Math.abs(e - a) <= 0.01;
  }
  return normalizeForCompare(expected) === normalizeForCompare(actual);
}

async function extractRawText(filePath: string): Promise<string> {
  const ext = path.extname(filePath).toLowerCase();
  const buffer = fs.readFileSync(filePath);

  if (ext === ".pdf") {
    const result = await extractPdfText(buffer);
    if (result.hasTextLayer) return result.pages.map((p) => p.text).join("\n\n");
    const ocr = await callOcrService("/ocr/pdf", buffer, path.basename(filePath));
    return ocr.pages.map((p) => p.text).join("\n\n");
  }
  if ([".jpg", ".jpeg", ".png", ".tif", ".tiff"].includes(ext)) {
    const ocr = await callOcrService("/ocr/image", buffer, path.basename(filePath));
    return ocr.pages.map((p) => p.text).join("\n\n");
  }
  if ([".xlsx", ".xls", ".csv"].includes(ext)) {
    return parseSpreadsheet(buffer, path.basename(filePath)).searchText;
  }
  throw new Error(`Unsupported file extension for evaluation: ${ext}`);
}

async function evaluateDocument(datasetDir: string, entry: GroundTruthEntry): Promise<DocumentResult> {
  const filePath = path.join(datasetDir, entry.file);
  const start = Date.now();
  try {
    const text = await extractRawText(filePath);
    const { data } = await computeExtraction(text);
    const fields: FieldResult[] = COMPARABLE_FIELDS.filter(
      (f) => entry.expected[f] !== undefined && entry.expected[f] !== null,
    ).map((field) => ({
      field,
      expected: entry.expected[field],
      actual: data[field],
      correct: fieldsMatch(entry.expected[field], data[field]),
    }));
    return {
      file: entry.file,
      success: true,
      processingTimeMs: Date.now() - start,
      fields,
      allRequiredFieldsCorrect: fields.every((f) => f.correct),
    };
  } catch (err) {
    return {
      file: entry.file,
      success: false,
      error: err instanceof Error ? err.message : String(err),
      processingTimeMs: Date.now() - start,
      fields: [],
      allRequiredFieldsCorrect: false,
    };
  }
}

function buildMarkdownReport(results: DocumentResult[]): string {
  const total = results.length;
  const successes = results.filter((r) => r.success).length;
  const failures = total - successes;
  const allFieldResults = results.flatMap((r) => r.fields);
  const correctFields = allFieldResults.filter((f) => f.correct).length;
  const fieldAccuracy = allFieldResults.length ? (correctFields / allFieldResults.length) * 100 : 0;
  const avgTime = total ? results.reduce((s, r) => s + r.processingTimeMs, 0) / total : 0;
  const docAccuracy = total ? (results.filter((r) => r.allRequiredFieldsCorrect).length / total) * 100 : 0;

  const perField = new Map<string, { correct: number; total: number }>();
  for (const f of allFieldResults) {
    const bucket = perField.get(f.field) ?? { correct: 0, total: 0 };
    bucket.total += 1;
    if (f.correct) bucket.correct += 1;
    perField.set(f.field, bucket);
  }

  const lines = [
    "# Evaluation Report",
    "",
    `Generated: ${new Date().toISOString()}`,
    "",
    "## Summary",
    "",
    `| Metric | Value |`,
    `|---|---|`,
    `| Documents evaluated | ${total} |`,
    `| Document success rate | ${successes}/${total} (${total ? ((successes / total) * 100).toFixed(1) : "0.0"}%) |`,
    `| Document failure rate | ${failures}/${total} (${total ? ((failures / total) * 100).toFixed(1) : "0.0"}%) |`,
    `| Whole-document field accuracy | ${docAccuracy.toFixed(1)}% |`,
    `| Overall field-level accuracy | ${fieldAccuracy.toFixed(1)}% (${correctFields}/${allFieldResults.length}) |`,
    `| Average processing time | ${avgTime.toFixed(0)} ms |`,
    "",
    "## Per-field accuracy",
    "",
    "| Field | Correct | Total | Accuracy |",
    "|---|---|---|---|",
    ...Array.from(perField.entries()).map(
      ([field, { correct, total: t }]) => `| ${field} | ${correct} | ${t} | ${((correct / t) * 100).toFixed(1)}% |`,
    ),
    "",
    "## Per-document results",
    "",
    "| File | Success | Time (ms) | All fields correct | Error |",
    "|---|---|---|---|---|",
    ...results.map(
      (r) =>
        `| ${r.file} | ${r.success ? "yes" : "no"} | ${r.processingTimeMs} | ${r.allRequiredFieldsCorrect ? "yes" : "no"} | ${r.error ?? ""} |`,
    ),
    "",
  ];
  return lines.join("\n");
}

async function main() {
  const dirArgIndex = process.argv.indexOf("--dir");
  const datasetDir =
    dirArgIndex >= 0 && process.argv[dirArgIndex + 1]
      ? path.resolve(process.argv[dirArgIndex + 1])
      : path.resolve(__dirname, "../../../eval/dataset");

  const groundTruthPath = path.join(datasetDir, "ground_truth.json");
  if (!fs.existsSync(groundTruthPath)) {
    // eslint-disable-next-line no-console
    console.error(
      `No ground_truth.json found at ${groundTruthPath}.\n` +
        "Add sample documents + a ground_truth.json to eval/dataset/ (see eval/dataset/README.md) before running `npm run eval`.",
    );
    process.exit(1);
  }

  const entries: GroundTruthEntry[] = JSON.parse(fs.readFileSync(groundTruthPath, "utf-8"));
  const results: DocumentResult[] = [];
  for (const entry of entries) {
    // eslint-disable-next-line no-console
    console.log(`Evaluating ${entry.file}...`);
    results.push(await evaluateDocument(datasetDir, entry));
  }

  const resultsDir = path.resolve(__dirname, "../../../eval/results");
  fs.mkdirSync(resultsDir, { recursive: true });
  fs.writeFileSync(path.join(resultsDir, "report.json"), JSON.stringify(results, null, 2));
  const markdown = buildMarkdownReport(results);
  fs.writeFileSync(path.join(resultsDir, "REPORT.md"), markdown);

  // eslint-disable-next-line no-console
  console.log(`\n${markdown}`);
  // eslint-disable-next-line no-console
  console.log(`Report written to ${path.join(resultsDir, "REPORT.md")}`);
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
