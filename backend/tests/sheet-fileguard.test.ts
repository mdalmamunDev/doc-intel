import * as XLSX from "xlsx";
import { parseSpreadsheet, normalizeInvoiceRow } from "@/services/sheet.service";
import { detectFileType, assertWithinSizeLimit, sanitizeFilename } from "@/utils/fileguard";
import { AppError } from "@/utils/errors";

function buildWorkbookBuffer(): Buffer {
  const sheet = XLSX.utils.json_to_sheet([
    { "Invoice Number": "INV-100", "Supplier Name": "Acme Corp", Total: 110, Subtotal: 100, Tax: 10 },
    { "Invoice Number": "INV-101", "Supplier Name": "Beta Inc", Total: 55, Subtotal: 50, Tax: 5 },
  ]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Invoices");
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
}

describe("sheet.service", () => {
  it("parses every row of every sheet in an xlsx workbook", () => {
    const result = parseSpreadsheet(buildWorkbookBuffer(), "invoices.xlsx");
    expect(result.sheetNames).toEqual(["Invoices"]);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0].data["Invoice Number"]).toBe("INV-100");
  });

  it("falls back to treating unparsable binary content as empty tabular text instead of crashing", () => {
    // SheetJS is deliberately lenient: content it can't recognize as a known
    // spreadsheet format is treated as raw CSV-like text rather than
    // rejected, so this yields an (empty) sheet instead of throwing.
    const garbage = Buffer.from("this is not a spreadsheet at all, just text");
    expect(() => parseSpreadsheet(garbage, "broken.xlsx")).not.toThrow();
  });

  it("throws a clear AppError for a genuinely corrupted xlsx (truncated zip container)", () => {
    const truncatedZip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(() => parseSpreadsheet(truncatedZip, "broken.xlsx")).toThrow(AppError);
  });

  it("normalizes loosely-named headers onto canonical invoice fields", () => {
    const normalized = normalizeInvoiceRow({ "Invoice Number": "INV-100", "Total Amount": "110.00" });
    expect(normalized.invoiceNumber).toBe("INV-100");
    expect(normalized.total).toBe("110.00");
  });

  it("leaves unmatched fields undefined rather than guessing", () => {
    const normalized = normalizeInvoiceRow({ "Random Column": "whatever" });
    expect(normalized.invoiceNumber).toBeUndefined();
    expect(normalized.total).toBeUndefined();
  });
});

describe("fileguard", () => {
  it("detects a PDF by its magic bytes regardless of declared mimetype", () => {
    const pdfBuffer = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(16)]);
    expect(detectFileType(pdfBuffer, "application/octet-stream", "file.bin")).toBe("PDF");
  });

  it("detects a PNG by its magic bytes", () => {
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect(detectFileType(pngHeader, "image/png", "scan.png")).toBe("PNG");
  });

  it("rejects a renamed executable spoofing an image mimetype", () => {
    const exeHeader = Buffer.from([0x4d, 0x5a, 0x90, 0x00]); // "MZ" DOS header
    expect(() => detectFileType(exeHeader, "image/png", "totally-a-photo.png")).toThrow();
  });

  it("accepts a CSV detected via extension + text sniffing", () => {
    const csv = Buffer.from("invoice_number,total\nINV-1,100\n");
    expect(detectFileType(csv, "text/csv", "data.csv")).toBe("CSV");
  });

  it("enforces the configured max upload size", () => {
    expect(() => assertWithinSizeLimit(10)).not.toThrow();
    expect(() => assertWithinSizeLimit(10 * 1024 * 1024 * 1024)).toThrow();
  });

  it("strips path traversal sequences from filenames", () => {
    expect(sanitizeFilename("../../etc/passwd")).not.toContain("..");
    expect(sanitizeFilename("../../etc/passwd")).not.toContain("/");
  });
});
