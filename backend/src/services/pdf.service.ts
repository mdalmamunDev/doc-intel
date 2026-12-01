import { AppError } from "../utils/errors";

export interface PdfPageText {
  pageNumber: number;
  text: string;
}

export interface PdfExtractionResult {
  pages: PdfPageText[];
  pageCount: number;
  /** false => no (or a negligible) embedded text layer; caller should fall
   * back to OCR, e.g. a scanned invoice saved as PDF. */
  hasTextLayer: boolean;
}

const MIN_CHARS_PER_PAGE_FOR_TEXT_LAYER = 20;

/**
 * pdfjs-dist ships ESM-only; a dynamic `import()` works fine at runtime from
 * this CommonJS module (unlike `require`), and keeps us off `pdf-parse`,
 * which bundles a pdfjs build from 2017 that cannot read the cross-reference
 * *streams* modern PDF writers (Chrome print-to-PDF, PyMuPDF, many scanner
 * apps) commonly emit — confirmed by hand while building the evaluation
 * dataset in docs/EVALUATION.md, where pdf-parse failed on every
 * freshly-generated sample PDF with "bad XRef entry".
 */
async function loadPdfJs() {
  return import("pdfjs-dist/legacy/build/pdf.mjs");
}

export async function extractPdfText(buffer: Buffer): Promise<PdfExtractionResult> {
  const pdfjsLib = await loadPdfJs();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
  });

  let document: Awaited<typeof loadingTask.promise>;
  try {
    document = await loadingTask.promise;
  } catch (err) {
    throw new AppError(`Failed to parse PDF: ${(err as Error).message}`, 422, "PDF_PARSE_ERROR");
  }

  try {
    const pages: PdfPageText[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      // pdfjs gives a flat list of text runs, not lines; each run carries
      // `hasEOL` (a line break follows it in the source layout). Without
      // honoring that, every line of the document would get concatenated
      // into one giant string, which breaks any extraction logic that
      // reasons about lines (e.g. "Bill To: X" ends at the next line break).
      let text = "";
      for (const item of content.items) {
        if (!("str" in item)) continue;
        text += item.str;
        text += item.hasEOL ? "\n" : "";
      }
      text = text
        .split("\n")
        .map((line) => line.replace(/[ \t]+/g, " ").trim())
        .join("\n")
        .trim();
      pages.push({ pageNumber, text });
      page.cleanup();
    }

    const avgCharsPerPage = pages.reduce((sum, p) => sum + p.text.length, 0) / Math.max(pages.length, 1);
    return {
      pages,
      pageCount: document.numPages,
      hasTextLayer: avgCharsPerPage >= MIN_CHARS_PER_PAGE_FOR_TEXT_LAYER,
    };
  } finally {
    await document.destroy();
  }
}
