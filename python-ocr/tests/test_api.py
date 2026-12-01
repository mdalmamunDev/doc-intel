import sys
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.main import app  # noqa: E402

client = TestClient(app)


def test_health_check():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_ocr_image_rejects_corrupted_file():
    response = client.post("/ocr/image", files={"file": ("broken.png", b"not a real image", "image/png")})
    assert response.status_code == 422


def test_ocr_pdf_rejects_corrupted_file():
    response = client.post("/ocr/pdf", files={"file": ("broken.pdf", b"not a real pdf", "application/pdf")})
    assert response.status_code == 422
