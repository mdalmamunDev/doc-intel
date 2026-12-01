import { EMPTY_EXTRACTION, InvoiceExtraction, LineItemExtraction } from "../../schemas/invoice.schema";

/**
 * Deterministic, dependency-free extractor used when LLM_PROVIDER=heuristic
 * (the default). It exists so the pipeline is fully runnable — and
 * deterministically testable/evaluable — without any external API key,
 * while still satisfying Task 2's "never invent a value" requirement: every
 * field it can't confidently locate is left `null`.
 *
 * In production, point LLM_PROVIDER at `openai` or `anthropic` for
 * materially better accuracy on messy/real-world layouts; see
 * docs/EVALUATION.md for a head-to-head on the sample dataset.
 */

const MONEY = /(?:[$€£]|USD|EUR|GBP|BDT|INR)?\s?([\d]{1,3}(?:[,\d]{0,}\d)?(?:\.\d{2}))/i;

function parseMoney(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/,/g, "");
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

function matchFirst(text: string, patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const m = text.match(pattern);
    if (m?.[1]) return m[1].trim();
  }
  return null;
}

function extractLabeledAmount(text: string, labels: string[]): number | null {
  for (const label of labels) {
    const re = new RegExp(`${label}\\s*[:\\-]?\\s*${MONEY.source}`, "i");
    const m = text.match(re);
    if (m?.[1]) return parseMoney(m[1]);
  }
  return null;
}

function detectCurrency(text: string): string | null {
  const codeMatch = text.match(/\b(USD|EUR|GBP|BDT|INR|JPY|CAD|AUD)\b/);
  if (codeMatch) return codeMatch[1];
  if (/\$/.test(text)) return "USD";
  if (/€/.test(text)) return "EUR";
  if (/£/.test(text)) return "GBP";
  return null;
}

function extractSupplierName(lines: string[]): string | null {
  // Heuristic: the first non-trivial line of the document is usually the
  // letterhead / issuing company on typical invoice layouts.
  const candidate = lines.find((l) => l.trim().length >= 3 && !/^invoice/i.test(l.trim()));
  return candidate ? candidate.trim().slice(0, 120) : null;
}

function extractCustomerName(text: string): string | null {
  return matchFirst(text, [/bill\s*to\s*[:-]?\s*([^\n]+)/i, /customer\s*(?:name)?\s*[:-]?\s*([^\n]+)/i]);
}

function extractLineItems(lines: string[]): LineItemExtraction[] {
  // Matches rows shaped like: "Widget A   2   10.00   20.00"
  const rowPattern = /^(.{3,60}?)\s+(\d+(?:\.\d+)?)\s+[$€£]?([\d,]+\.\d{2})\s+[$€£]?([\d,]+\.\d{2})$/;
  const items: LineItemExtraction[] = [];
  for (const line of lines) {
    const m = line.trim().match(rowPattern);
    if (m) {
      items.push({
        description: m[1].trim(),
        quantity: Number.parseFloat(m[2]),
        unitPrice: parseMoney(m[3]),
        lineTotal: parseMoney(m[4]),
        confidence: 0.5,
      });
    }
  }
  return items;
}

export function heuristicExtract(documentText: string): InvoiceExtraction {
  if (!documentText || documentText.trim().length === 0) {
    return { ...EMPTY_EXTRACTION };
  }

  const text = documentText;
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);

  const invoiceNumber = matchFirst(text, [
    /invoice\s*(?:number|no\.?|#)\s*[:-]?\s*([A-Z0-9][A-Z0-9/_-]{2,30})/i,
    /\binv[-\s]?#?\s*([A-Z0-9/_-]{3,30})/i,
  ]);
  const invoiceDate = matchFirst(text, [
    /invoice\s*date\s*[:-]?\s*([0-9]{1,4}[/-][0-9]{1,2}[/-][0-9]{1,4})/i,
    /invoice\s*date\s*[:-]?\s*([A-Za-z]+\s+\d{1,2},?\s+\d{4})/i,
    /\bdate\s*[:-]?\s*([0-9]{1,4}[/-][0-9]{1,2}[/-][0-9]{1,4})/i,
  ]);
  const subtotal = extractLabeledAmount(text, ["\\bsub\\s*-?\\s*total\\b", "\\bnet\\s*amount\\b"]);
  const tax = extractLabeledAmount(text, ["\\btax\\b", "\\bvat\\b", "\\bgst\\b"]);
  // Order matters: more specific labels first so e.g. "Subtotal: $50.00" is
  // never mistaken for "Total" (word-boundary \b alone doesn't help here
  // since "Subtotal" has no boundary before "total" — it's excluded by not
  // matching \btotal\b in the first place, but we still prefer the
  // unambiguous labels when present).
  const total = extractLabeledAmount(text, ["\\bgrand\\s*total\\b", "\\btotal\\s*due\\b", "\\bamount\\s*due\\b", "\\btotal\\b"]);
  const currency = detectCurrency(text);
  const supplierName = extractSupplierName(lines);
  const customerName = extractCustomerName(text);
  const lineItems = extractLineItems(lines);

  const fieldConfidence: Record<string, number> = {};
  const fields: Array<[string, unknown]> = [
    ["invoiceNumber", invoiceNumber],
    ["invoiceDate", invoiceDate],
    ["supplierName", supplierName],
    ["customerName", customerName],
    ["subtotal", subtotal],
    ["tax", tax],
    ["total", total],
    ["currency", currency],
  ];
  for (const [field, value] of fields) {
    if (value !== null && value !== undefined) {
      // Regex-anchored matches are reasonably reliable but strictly weaker
      // evidence than a model that read the whole layout, hence the modest cap.
      fieldConfidence[field] = field === "supplierName" ? 0.4 : 0.65;
    }
  }

  return {
    invoiceNumber,
    invoiceDate,
    supplierName,
    customerName,
    subtotal,
    tax,
    total,
    currency,
    lineItems,
    fieldConfidence,
  };
}
