"""Upload validation: real signatures and image dimension limits."""

import struct

import pytest

from app.media import MediaError, check_image, looks_like_audio


def png(width: int, height: int) -> bytes:
    ihdr = struct.pack(">II", width, height) + b"\x08\x02\x00\x00\x00"
    return b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + b"IHDR" + ihdr + b"\x00\x00\x00\x00"


def jpeg(width: int, height: int) -> bytes:
    app0 = b"\xff\xe0" + struct.pack(">H", 16) + b"JFIF\x00" + b"\x00" * 9
    sof0 = b"\xff\xc0" + struct.pack(">HBHH", 17, 8, height, width) + b"\x03" + b"\x00" * 9
    return b"\xff\xd8" + app0 + sof0 + b"\xff\xd9"


def webp_vp8x(width: int, height: int) -> bytes:
    body = b"VP8X" + struct.pack("<I", 10) + b"\x00\x00\x00\x00"
    body += (width - 1).to_bytes(3, "little") + (height - 1).to_bytes(3, "little")
    return b"RIFF" + struct.pack("<I", len(body) + 4) + b"WEBP" + body


def webp_lossless(width: int, height: int) -> bytes:
    bits = (width - 1) | ((height - 1) << 14)
    body = b"VP8L" + struct.pack("<I", 5) + b"\x2f" + bits.to_bytes(4, "little")
    return b"RIFF" + struct.pack("<I", len(body) + 4) + b"WEBP" + body


@pytest.mark.parametrize(
    ("data", "mime", "size"),
    [
        (png(1080, 2400), "image/png", (1080, 2400)),
        (jpeg(720, 1280), "image/jpeg", (720, 1280)),
        (webp_vp8x(1080, 1920), "image/webp", (1080, 1920)),
        (webp_lossless(640, 480), "image/webp", (640, 480)),
    ],
)
def test_valid_images_measured(data, mime, size):
    assert check_image(data, mime) == size


def test_wav_disguised_as_webp_rejected():
    wav = b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 20
    with pytest.raises(MediaError):
        check_image(wav, "image/webp")


@pytest.mark.parametrize(
    "data",
    [png(20_000, 100), png(9_000, 9_000), webp_vp8x(12_001, 10)],
    ids=["too-wide", "too-many-pixels", "webp-too-wide"],
)
def test_decompression_bomb_dimensions_rejected(data):
    mime = "image/webp" if data.startswith(b"RIFF") else "image/png"
    with pytest.raises(MediaError, match="too large"):
        check_image(data, mime)


@pytest.mark.parametrize(
    ("data", "mime"),
    [
        (b"\x89PNG\r\n\x1a\n" + b"\x00" * 30, "image/png"),  # no IHDR
        (b"\xff\xd8\xff\xd9", "image/jpeg"),  # no frame header
        (b"<script>alert(1)</script>", "image/png"),
        (png(0, 10), "image/png"),
        (b"\x89PNG", "image/gif"),
    ],
)
def test_invalid_images_rejected(data, mime):
    with pytest.raises(MediaError):
        check_image(data, mime)


def test_audio_signatures():
    assert looks_like_audio(b"RIFF\x00\x00\x00\x00WAVEfmt ")
    assert looks_like_audio(b"OggS\x00\x02")
    assert looks_like_audio(b"ID3\x04\x00")
    assert looks_like_audio(b"\x00\x00\x00\x20ftypM4A ")
    assert looks_like_audio(b"\x1aE\xdf\xa3\x01")
    assert looks_like_audio(b"\xff\xfb\x90\x00")
    assert not looks_like_audio(b"MZ\x90\x00")
    assert not looks_like_audio(b"RIFF\x00\x00\x00\x00WEBPVP8X")


def test_video_and_pdf_signatures():
    from app.media import looks_like_pdf, looks_like_video

    assert looks_like_video(b"\x00\x00\x00\x18ftypisom")
    assert looks_like_video(b"\x1aE\xdf\xa3....")
    assert not looks_like_video(b"%PDF-1.4")
    assert looks_like_pdf(b"%PDF-1.4\n...")
    assert not looks_like_pdf(b"\x89PNG\r\n\x1a\n")
