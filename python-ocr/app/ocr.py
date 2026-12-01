"""Thin wrapper around pytesseract that also returns a confidence score, so
the Node backend can flag low-confidence OCR output for manual review
(Task 3)."""
from __future__ import annotations

import pytesseract
from PIL import Image

from .preprocess import preprocess_for_ocr


def run_ocr(image: Image.Image) -> tuple[str, float]:
    processed = preprocess_for_ocr(image)
    data = pytesseract.image_to_data(processed, output_type=pytesseract.Output.DICT)

    # image_to_data gives one row per *word*, each tagged with the
    # (block, paragraph, line) it belongs to. Joining every word with a
    # single space (discarding that structure) collapses the whole page into
    # one line, which breaks any downstream extraction logic that reasons
    # line-by-line (e.g. "Bill To: X" ends at the next line break) -- so we
    # reconstruct line breaks from (block_num, par_num, line_num) instead.
    lines: dict[tuple[int, int, int], list[str]] = {}
    line_order: list[tuple[int, int, int]] = []
    confidences: list[float] = []

    for i, raw_text in enumerate(data["text"]):
        text = raw_text.strip()
        if not text:
            continue

        key = (data["block_num"][i], data["par_num"][i], data["line_num"][i])
        if key not in lines:
            lines[key] = []
            line_order.append(key)
        lines[key].append(text)

        try:
            confidence = float(data["conf"][i])
        except (TypeError, ValueError):
            continue
        if confidence >= 0:
            confidences.append(confidence)

    full_text = "\n".join(" ".join(lines[key]) for key in line_order)
    average_confidence = sum(confidences) / len(confidences) if confidences else 0.0
    return full_text, average_confidence
