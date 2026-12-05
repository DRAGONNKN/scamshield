"""Upload content checks: real file signatures and image dimensions.

We never trust the browser's declared MIME type. Images are also measured from
their headers (no full decode needed) so oversized images - including
"decompression bombs" that are small on disk but huge in pixels - are refused
before they are forwarded anywhere.
"""

from __future__ import annotations

import struct

from .config import MAX_IMAGE_PIXELS, MAX_IMAGE_SIDE


class MediaError(ValueError):
    """The file is not what it claims to be, or is too large in pixels."""


def looks_like_audio(data: bytes) -> bool:
    """Check real audio container signatures (WAV, OGG, FLAC, MP3, AAC, WebM, MP4/M4A)."""
    if data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return True
    if data[:4] in (b"OggS", b"fLaC", b"\x1aE\xdf\xa3"):  # OGG, FLAC, WebM/Matroska
        return True
    if data[:3] == b"ID3" or data[4:8] == b"ftyp":  # MP3 with tags, MP4/M4A
        return True
    # MPEG audio / AAC ADTS frame sync: 11 set bits.
    return len(data) > 1 and data[0] == 0xFF and (data[1] & 0xE0) == 0xE0


def looks_like_video(data: bytes) -> bool:
    """Check real video container signatures: MP4 / MOV / 3GP (ISO 'ftyp' box) or WebM / MKV (EBML)."""
    return data[4:8] == b"ftyp" or data[:4] == b"\x1aE\xdf\xa3"


def looks_like_pdf(data: bytes) -> bool:
    """A PDF must start with the '%PDF-' header (allowing a little leading junk, as readers do)."""
    return b"%PDF-" in data[:1024]


def _png_size(data: bytes) -> tuple[int, int]:
    if not data.startswith(b"\x89PNG\r\n\x1a\n") or data[12:16] != b"IHDR":
        raise MediaError("not a PNG")
    return struct.unpack(">II", data[16:24])


def _jpeg_size(data: bytes) -> tuple[int, int]:
    if not data.startswith(b"\xff\xd8\xff"):
        raise MediaError("not a JPEG")
    i = 2
    while i + 9 < len(data):
        if data[i] != 0xFF:
            i += 1
            continue
        marker = data[i + 1]
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:  # markers without a length
            i += 2
            continue
        (seg_len,) = struct.unpack(">H", data[i + 2 : i + 4])
        # SOF0-SOF15 except DHT(C4), JPG(C8), DAC(CC) carry the frame size.
        if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
            height, width = struct.unpack(">HH", data[i + 5 : i + 9])
            return width, height
        i += 2 + seg_len
    raise MediaError("JPEG has no frame header")


def _webp_size(data: bytes) -> tuple[int, int]:
    if data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        raise MediaError("not a WebP")
    chunk = data[12:16]
    if chunk == b"VP8 " and len(data) >= 30:
        width, height = struct.unpack("<HH", data[26:30])
        return width & 0x3FFF, height & 0x3FFF
    if chunk == b"VP8L" and len(data) >= 25:
        bits = int.from_bytes(data[21:25], "little")
        return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
    if chunk == b"VP8X" and len(data) >= 30:
        width = int.from_bytes(data[24:27], "little") + 1
        height = int.from_bytes(data[27:30], "little") + 1
        return width, height
    raise MediaError("unknown WebP format")


_SIZE_READERS = {"image/png": _png_size, "image/jpeg": _jpeg_size, "image/webp": _webp_size}


def check_image(data: bytes, mime: str) -> tuple[int, int]:
    """Verify an image's signature and dimensions. Returns (width, height)."""
    reader = _SIZE_READERS.get(mime)
    if reader is None:
        raise MediaError("unsupported image type")
    try:
        width, height = reader(data)
    except struct.error as exc:
        raise MediaError("truncated image header") from exc
    if width <= 0 or height <= 0:
        raise MediaError("invalid image dimensions")
    if width > MAX_IMAGE_SIDE or height > MAX_IMAGE_SIDE or width * height > MAX_IMAGE_PIXELS:
        raise MediaError("image dimensions are too large")
    return width, height
