import shutil
import sys
from pathlib import Path

import pytest
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.preprocess import preprocess_for_ocr  # noqa: E402
from app.ocr import run_ocr  # noqa: E402

TESSERACT_AVAILABLE = shutil.which("tesseract") is not None


def make_text_image(text: str, size=(400, 120)) -> Image.Image:
    image = Image.new("L", size, color=255)
    draw = ImageDraw.Draw(image)
    draw.text((10, 40), text, fill=0)
    return image


def make_multiline_image(lines: list[str], size=(500, 300)) -> Image.Image:
    image = Image.new("L", size, color=255)
    draw = ImageDraw.Draw(image)
    y = 20
    for line in lines:
        draw.text((10, y), line, fill=0)
        y += 40
    return image


def test_preprocess_returns_same_size_grayscale_image():
    image = make_text_image("INVOICE 12345")
    processed = preprocess_for_ocr(image)
    assert processed.mode == "L"
    assert processed.size == image.size


def test_preprocess_downscales_oversized_images():
    image = Image.new("L", (6000, 6000), color=255)
    processed = preprocess_for_ocr(image, max_dimension=1000)
    assert max(processed.size) <= 1000


@pytest.mark.skipif(not TESSERACT_AVAILABLE, reason="tesseract binary not installed in this environment")
def test_run_ocr_extracts_recognizable_text():
    image = make_text_image("INVOICE 12345")
    text, confidence = run_ocr(image)
    assert "12345" in text or "INVOICE" in text.upper()
    assert 0 <= confidence <= 100


@pytest.mark.skipif(not TESSERACT_AVAILABLE, reason="tesseract binary not installed in this environment")
def test_run_ocr_on_blank_image_returns_empty_text_and_zero_confidence():
    blank = Image.new("L", (200, 200), color=255)
    text, confidence = run_ocr(blank)
    assert text.strip() == ""
    assert confidence == 0.0


@pytest.mark.skipif(not TESSERACT_AVAILABLE, reason="tesseract binary not installed in this environment")
def test_run_ocr_preserves_line_breaks_between_visually_separate_lines():
    # Downstream extraction (heuristicExtractor.ts) reasons line-by-line
    # (e.g. "Bill To: X" must stop at the next line break), so OCR output
    # must not collapse every line into one space-joined string.
    image = make_multiline_image(["INVOICE NUMBER 12345", "BILL TO ACME CORP"])
    text, _ = run_ocr(image)
    assert "\n" in text
    lines = [line for line in text.split("\n") if line.strip()]
    assert len(lines) >= 2
