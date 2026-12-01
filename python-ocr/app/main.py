"""OCR microservice (Task 1): rasterizes scanned PDFs/images and runs
Tesseract over them. Kept as a separate Python service (rather than a Node
OCR binding) so we can use PyMuPDF for dependency-free, poppler-free PDF
rasterization and OpenCV for scan preprocessing — both best-in-class in
Python, awkward in Node.
"""
from __future__ import annotations

import helpers.date_helper
import helpers.file_helper
import helpers.string_helper
import helpers.validation_helper

import io
import logging

import fitz  # PyMuPDF
from fastapi import FastAPI, File, HTTPException, UploadFile

from PIL import Image

from .ocr import run_ocr

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("docintel-ocr")

app = FastAPI(title="Document Intelligence OCR Service", version="1.0.0")

MAX_PDF_PAGES = 1200  # guards against pathological inputs (task mentions ~1000-page PDFs)
RENDER_ZOOM = 2.0  # 2x zoom roughly doubles effective DPI for small invoice fonts


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}


@app.post("/ocr/image")
async def ocr_image(file: UploadFile = File(...)) -> dict:
    content = await file.read()
    try:
        image = Image.open(io.BytesIO(content))
        image.load()
    except Exception as exc:  # noqa: BLE001 - surface any decode failure as a 422
        raise HTTPException(status_code=422, detail=f"Could not decode image: {exc}") from exc

    pages = []
    # Multi-frame TIFFs (common for scanned documents) get one OCR pass per frame.
    frame_count = getattr(image, "n_frames", 1)
    for index in range(frame_count):
        image.seek(index)
        text, confidence = run_ocr(image.convert("RGB"))
        pages.append({"pageNumber": index + 1, "text": text, "confidence": round(confidence, 2)})

    return {"engine": "tesseract", "pages": pages}


@app.post("/ocr/pdf")
async def ocr_pdf(file: UploadFile = File(...)) -> dict:
    content = await file.read()
    try:
        document = fitz.open(stream=content, filetype="pdf")
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=422, detail=f"Could not open PDF: {exc}") from exc

    if document.page_count > MAX_PDF_PAGES:
        document.close()
        raise HTTPException(status_code=413, detail=f"PDF has {document.page_count} pages, exceeding the {MAX_PDF_PAGES} page limit")

    pages = []
    try:
        for index in range(document.page_count):
            page = document.load_page(index)
            pixmap = page.get_pixmap(matrix=fitz.Matrix(RENDER_ZOOM, RENDER_ZOOM))
            image = Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples)
            text, confidence = run_ocr(image)
            pages.append({"pageNumber": index + 1, "text": text, "confidence": round(confidence, 2)})
    finally:
        document.close()

    return {"engine": "tesseract", "pages": pages}
