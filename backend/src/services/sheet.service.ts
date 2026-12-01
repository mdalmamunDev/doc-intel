import * as XLSX from "xlsx";
import { AppError } from "../utils/errors";

export interface SheetRow {
  sheetName: string;
  rowIndex: number;
  data: Record<string, unknown>;
}

export interface SheetExtractionResult {
  rows: SheetRow[];
  sheetNames: string[];
  /** Flattened text of every cell, used to populate full-text search. */
  searchText: string;
}

/** Column header aliases we recognize when looking for invoice-shaped rows
 * in a spreadsheet, for PDF <-> Excel cross verification (see
 * crossVerification.service.ts). Spreadsheets in the wild rarely agree on
 * exact column names, so we match loosely. */
export const HEADER_ALIASES: Record<string, string[]> = {
  invoiceNumber: ["invoice number", "invoice no", "invoice #", "inv no", "invoice_id", "invoiceno"],
  invoiceDate: ["invoice date", "date"],
  supplierName: ["supplier", "vendor", "supplier name", "vendor name"],
  customerName: ["customer", "customer name", "client"],
  subtotal: ["subtotal", "sub total", "net amount"],
  tax: ["tax", "vat", "gst"],
  total: ["total", "total amount", "grand total", "amount due"],
  currency: ["currency"],
};

function normalizeHeader(h: string): string {
  return h.toString().trim().toLowerCase();
}

/** Parses XLSX, legacy XLS, and CSV through a single unified API (SheetJS
 * reads all three formats). Handles multiple sheets and corrupted/malformed
 * files by surfacing a clear AppError instead of letting a parser exception
 * crash the worker. */
export function parseSpreadsheet(buffer: Buffer, filename: string): SheetExtractionResult {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: "buffer", cellDates: true, raw: false });
  } catch (err) {
    throw new AppError(
      `Failed to parse spreadsheet "${filename}": ${(err as Error).message}`,
      422,
      "SPREADSHEET_PARSE_ERROR",
    );
  }

  if (workbook.SheetNames.length === 0) {
    throw new AppError(`Spreadsheet "${filename}" contains no sheets`, 422, "SPREADSHEET_PARSE_ERROR");
  }

  const rows: SheetRow[] = [];
  const textParts: string[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null, raw: false });
    json.forEach((data, idx) => {
      rows.push({ sheetName, rowIndex: idx, data });
      textParts.push(Object.values(data).filter(Boolean).join(" "));
    });
  }

  return {
    rows,
    sheetNames: workbook.SheetNames,
    searchText: textParts.join("\n"),
  };
}

/** Maps a loosely-shaped spreadsheet row onto our canonical invoice fields
 * using the header aliases above, for use in cross verification. Returns
 * null fields rather than guessing when a column can't be matched. */
export function normalizeInvoiceRow(row: Record<string, unknown>): Partial<Record<keyof typeof HEADER_ALIASES, string>> {
  const normalizedKeys = Object.keys(row).reduce<Record<string, string>>((acc, key) => {
    acc[normalizeHeader(key)] = key;
    return acc;
  }, {});

  const result: Partial<Record<keyof typeof HEADER_ALIASES, string>> = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    for (const alias of aliases) {
      const matchedKey = normalizedKeys[alias];
      if (matchedKey && row[matchedKey] !== null && row[matchedKey] !== undefined && row[matchedKey] !== "") {
        result[field as keyof typeof HEADER_ALIASES] = String(row[matchedKey]);
        break;
      }
    }
  }
  return result;
}
