# Evaluation dataset

Drop sample documents (PDF/JPG/PNG/TIFF/XLSX/XLS/CSV invoices) in this folder
and describe the ground truth in `ground_truth.json`, then run:

```bash
cd backend
npm run eval
```

This produces `eval/results/report.json` (raw per-field results) and
`eval/results/REPORT.md` (human-readable summary: extraction accuracy,
per-field accuracy, processing time, document success/failure rate) — see
`docs/EVALUATION.md` for the latest run's numbers on this repo's sample set.

## `ground_truth.json` format

```json
[
  {
    "file": "sample_invoice_01.pdf",
    "expected": {
      "invoiceNumber": "INV-2024-0001",
      "invoiceDate": "2024-01-15",
      "supplierName": "Acme Corporation",
      "customerName": "Beta Industries",
      "subtotal": 1000.00,
      "tax": 100.00,
      "total": 1100.00,
      "currency": "USD"
    }
  }
]
```

Leave a field out of `expected` (rather than setting it to `null`) if you
don't want it scored for a given document — e.g. a receipt with no separate
customer name. `null` in a ground-truth value is treated as "not scored", to
match the extractor's own "never invent a value" contract.

## About the committed sample files

- `sample_invoice_01.pdf` / `_02.pdf` / `_03_inconsistent.pdf` — digital PDFs with a real embedded
  text layer (exercises the text-layer extraction path). `_03` is deliberately internally
  inconsistent (`subtotal + tax != total`) to double-check Task 3's validation actually catches it.
- `sample_invoice_04_scanned.pdf` — the same kind of content rendered as a flattened, text-less image
  inside a PDF, so `npm run eval` exercises the OCR fallback path too (requires the `python-ocr`
  service running — see the root `README.md`).
- `sample_invoices_05_06.xlsx` / `sample_invoice_07.csv` — sample structured spreadsheet invoices.
  These aren't in `ground_truth.json` (spreadsheet rows go through header-based normalization in
  `sheet.service.ts#normalizeInvoiceRow`, not the Task 2 AI/heuristic extractor, so scoring them here
  wouldn't test the same thing) — upload them through the UI instead to see Task 1 spreadsheet
  parsing and cross-document verification in action.
