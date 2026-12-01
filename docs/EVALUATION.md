# Evaluation report (Task 7)

These are real, measured numbers from an actual run of `cd backend && npm run eval` against the
sample dataset committed in `eval/dataset/` (see `eval/dataset/README.md` for the format and how to
add your own documents) — not estimates. The raw per-field output is in `eval/results/report.json`;
this file is the human-readable summary `eval/results/REPORT.md` produced by that same run, copied
here for convenience.

**Configuration used for this run:** `LLM_PROVIDER=heuristic` (the deterministic, no-API-key
extractor — see `docs/AI_PROMPTS.md` for why this is the default), OCR via the real
`python-ocr` service (Tesseract), run on 4 sample invoices: three digital PDFs with an embedded text
layer, and one rendered as a flattened image-only PDF (no text layer) specifically to exercise the
OCR fallback path end-to-end.

## Results (latest run)

| Metric | Value |
|---|---|
| Documents evaluated | 4 |
| Document success rate | 4/4 (100.0%) |
| Document failure rate | 0/4 (0.0%) |
| Whole-document field accuracy | 100.0% |
| Overall field-level accuracy | 100.0% (32/32) |
| Average processing time | 304 ms |

### Per-field accuracy

| Field | Correct | Total | Accuracy |
|---|---|---|---|
| invoiceNumber | 4 | 4 | 100.0% |
| invoiceDate | 4 | 4 | 100.0% |
| supplierName | 4 | 4 | 100.0% |
| customerName | 4 | 4 | 100.0% |
| subtotal | 4 | 4 | 100.0% |
| tax | 4 | 4 | 100.0% |
| total | 4 | 4 | 100.0% |
| currency | 4 | 4 | 100.0% |

### Per-document results

| File | Success | Time (ms) | All fields correct | Notes |
|---|---|---|---|---|
| `sample_invoice_01.pdf` | yes | 383 | yes | digital PDF, text layer |
| `sample_invoice_02.pdf` | yes | 4 | yes | digital PDF, text layer |
| `sample_invoice_03_inconsistent.pdf` | yes | 4 | yes | digital PDF; intentionally inconsistent totals — extraction still correctly pulls the literal stated values (Task 3 validation, not Task 2 extraction, is what's supposed to flag the inconsistency) |
| `sample_invoice_04_scanned.pdf` | yes | 823 | yes | image-only PDF, routed through the OCR fallback path (visibly higher latency: real Tesseract OCR, not just a text-layer read) |

## What this run does and doesn't tell you

- It validates the **pipeline plumbing end-to-end**: PDF text-layer extraction, the OCR fallback for
  scanned/image-only documents, field extraction, and the evaluation harness's scoring logic all
  genuinely work against real files produced independently of the app (generated with PyMuPDF, not
  hand-crafted to match the extractor's regexes).
- It measures the **heuristic extractor's** accuracy, not an LLM's. The heuristic extractor is
  intentionally simple (regex/rule-based) so the system has zero required external dependencies; on
  real-world invoices with more varied layouts, expect it to do noticeably worse than a real LLM.
  Set `LLM_PROVIDER=openai` or `anthropic` and re-run `npm run eval` to get a head-to-head comparison
  on the same dataset.
- The sample dataset is small (4 documents) and synthetic. It is enough to prove the pipeline and
  catch real bugs (see below) but not a substitute for evaluating against a larger, real-world labeled
  set before any production accuracy claim.

## Bugs this evaluation run actually caught

Running the real pipeline against real files (rather than hand-waving the numbers) surfaced two
genuine bugs that unit tests alone had missed, both now fixed:

1. **`pdf-parse`'s bundled `pdfjs` (vendored from ~2017) could not read the cross-reference
   *streams*** that modern PDF writers (PyMuPDF, Chrome print-to-PDF, many scanners) emit by default —
   every generated sample PDF failed with `bad XRef entry`. Fixed by switching `pdf.service.ts` to
   `pdfjs-dist` directly (dynamic `import()` of its ESM build from the CommonJS backend).
2. **Both the PDF text extractor and the OCR service were flattening every line of a page into one
   space-joined string**, discarding line breaks — which silently broke any line-scoped extraction
   rule (e.g. "`Bill To: X`" is supposed to stop at the next line break, not run to the end of the
   document). Fixed by reconstructing line breaks from pdfjs's per-run `hasEOL` flag
   (`pdf.service.ts`) and from Tesseract's `block_num`/`par_num`/`line_num` grouping
   (`python-ocr/app/ocr.py`), with regression tests added for both
   (`backend/tests/extract.test.ts`, `python-ocr/tests/test_ocr.py`).
3. **This evaluation script itself was caching OCR output under one constant checksum ("eval") for
   every file**, instead of a real per-file hash — so once the scanned sample's (buggy) OCR result was
   cached in Redis, re-running the evaluation after fixing bug #2 kept silently serving the stale,
   pre-fix result, masking the fix. Fixed by having `scripts/evaluate.ts` call the OCR service's
   uncached primitive directly (it has no business reusing the live pipeline's checksum cache in the
   first place — see `ocr.service.ts#callOcrService`).

## Reproducing this report

```bash
cd backend
npm install
npm run eval                       # writes eval/results/report.json and eval/results/REPORT.md
```

To also exercise the OCR path, run the OCR microservice first and point the script at it:

```bash
cd python-ocr && pip install -r requirements.txt && uvicorn app.main:app --port 8000 &
cd ../backend && OCR_SERVICE_URL=http://localhost:8000 npm run eval
```
