# AI prompts & AI-assisted development disclosure

## Where AI is used at runtime

The only runtime use of an LLM is **Task 2 — AI Information Extraction**
(`backend/src/services/extraction.service.ts`), and it is fully optional:
`LLM_PROVIDER=heuristic` (the default) uses a deterministic, dependency-free
regex/rules extractor instead (`backend/src/services/llm/heuristicExtractor.ts`),
so the system runs end-to-end — including tests and the evaluation script —
without ever calling an external API. Setting `LLM_PROVIDER=openai` or
`anthropic` (plus `LLM_API_KEY`) swaps in a real model call for better
accuracy on messy/real-world layouts.

### The exact extraction prompt

This is the literal system prompt sent to the model (kept in
`backend/src/services/llm/promptTemplate.ts` — if that file and this one ever
drift, the source file wins):

```
You are an information-extraction engine for invoices and receipts.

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
}
```

The user turn is the document's extracted text (truncated to 12,000 characters, with a note appended
if truncated), wrapped as:

```
Document text:
"""
<document text>
"""

Return the JSON object now.
```

Temperature is `0` for both the OpenAI and Anthropic code paths, and the response is strictly validated
against a Zod schema (`backend/src/schemas/invoice.schema.ts`) before being trusted — a malformed or
non-conforming response falls back to the heuristic extractor rather than being passed through.

## AI-assisted development disclosure

This project's code, architecture, and documentation were produced with substantial assistance from
Claude (Anthropic), used as a pair-programming/code-generation tool throughout — from scaffolding the
monorepo structure to writing services, tests, the OCR microservice, and the frontend. All generated
code was reviewed, and the test suite (`backend/tests/`, `python-ocr/tests/`) and the evaluation script
(`backend/scripts/evaluate.ts`) were actually executed against real sample documents to verify the
claims in `docs/EVALUATION.md`, rather than being taken on faith.
