"""Image preprocessing to make Tesseract more robust against the poor-quality
scans and photos Task 1 explicitly calls out ("poor image quality").
"""
from __future__ import annotations

import cv2
import numpy as np
from PIL import Image


def deskew(gray: np.ndarray) -> np.ndarray:
    """Rotates a binarized page back to horizontal based on the bounding box
    of its foreground pixels. A no-op (returns input unchanged) for blank or
    already-straight pages."""
    coords = np.column_stack(np.where(gray > 0))
    if coords.size == 0:
        return gray

    angle = cv2.minAreaRect(coords)[-1]
    if angle < -45:
        angle = -(90 + angle)
    else:
        angle = -angle

    if abs(angle) < 0.1:
        return gray

    (h, w) = gray.shape[:2]
    center = (w // 2, h // 2)
    rotation_matrix = cv2.getRotationMatrix2D(center, angle, 1.0)
    return cv2.warpAffine(gray, rotation_matrix, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def preprocess_for_ocr(pil_image: Image.Image, max_dimension: int = 4000) -> Image.Image:
    """Grayscale -> downscale (bounds OCR latency on very large scans) ->
    denoise -> adaptive threshold -> deskew."""
    image = pil_image.convert("L")

    if max(image.size) > max_dimension:
        ratio = max_dimension / max(image.size)
        new_size = (max(1, int(image.width * ratio)), max(1, int(image.height * ratio)))
        image = image.resize(new_size)

    gray = np.array(image)
    gray = cv2.fastNlMeansDenoising(gray, h=10)
    gray = cv2.adaptiveThreshold(
        gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 31, 11
    )
    gray = deskew(gray)
    return Image.fromarray(gray)
