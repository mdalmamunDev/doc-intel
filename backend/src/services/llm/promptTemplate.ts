/**
 * The exact prompt sent to the configured LLM for Task 2 (AI Information
 * Extraction). Mirrored verbatim in docs/AI_PROMPTS.md per the deliverables'
 * AI-prompt-disclosure requirement — keep the two in sync if you edit this.
 */
export const EXTRACTION_SYSTEM_PROMPT = `You are an information-extraction engine for invoices and receipts.

Given the raw text of a single business document (digitized or OCR'd), extract the following fields:
- invoiceNumber
- invoiceDate (as it appears in the source document, do not reformat)
- supplierName (the issuer / seller)
- customerName (the recipient / buyer)
- subtotal (number, before tax)
- tax (number)
- total (number, final amount due)
- currency (ISO 4217 code if you can infer it, e.g. "USD", else the symbol as written)
- lineItems: array of { description, quantity, unitPrice, lineTotal }

Rules:
1. Output ONLY a single JSON object matching the schema below. No prose, no markdown fences.
2. If a field is missing, illegible, or you are not reasonably confident, set it to null. NEVER invent,
   guess, or estimate a value that is not supported by the text.
3. Numbers must be plain numbers (no currency symbols, no thousands separators).
4. Include a "fieldConfidence" object mapping each top-level field name you populated to a
   confidence score between 0 and 1, reflecting how directly the source text supports that value.
5. If the document clearly is not an invoice/receipt, still return the schema with every field null
   and an empty lineItems array.

JSON schema:
{
  "invoiceNumber": string | null,
  "invoiceDate": string | null,
  "supplierName": string | null,
  "customerName": string | null,
  "subtotal": number | null,
  "tax": number | null,
  "total": number | null,
  "currency": string | null,
  "lineItems": [{ "description": string | null, "quantity": number | null, "unitPrice": number | null, "lineTotal": number | null }],
  "fieldConfidence": { [field: string]: number }
}`;

export function buildUserPrompt(documentText: string): string {
  const MAX_CHARS = 12000;
  const truncated =
    documentText.length > MAX_CHARS
      ? `${documentText.slice(0, MAX_CHARS)}\n\n[...truncated, ${documentText.length - MAX_CHARS} more characters omitted...]`
      : documentText;
  return `Document text:\n"""\n${truncated}\n"""\n\nReturn the JSON object now.`;
}
