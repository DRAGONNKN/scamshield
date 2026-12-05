"""Central configuration, read once from environment variables.

Secrets (the Gemini API key) are only ever read from the environment and are
never logged, returned to clients, or committed to the repository.
"""

from __future__ import annotations

import logging
import os
import re
from dataclasses import dataclass
from functools import lru_cache

# Upload / input limits keep requests cheap and protect the server.
MAX_TEXT_CHARS = 5_000
MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_AUDIO_BYTES = 10 * 1024 * 1024  # 10 MB
# Gemini accepts inline files up to ~20 MB per request after base64 (+33%),
# so 12 MB is the largest upload that always fits.
MAX_VIDEO_BYTES = 12 * 1024 * 1024  # 12 MB, about 1-2 minutes of phone video
MAX_PDF_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_UPLOAD_BYTES = max(MAX_IMAGE_BYTES, MAX_AUDIO_BYTES, MAX_VIDEO_BYTES, MAX_PDF_BYTES)

ALLOWED_VIDEO_TYPES = frozenset(
    {"video/mp4", "video/webm", "video/quicktime", "video/3gpp", "video/x-matroska"}
)
ALLOWED_PDF_TYPES = frozenset({"application/pdf"})

DEFAULT_MODEL = "gemini-3.5-flash"
MAX_IMAGE_PIXELS = 40_000_000  # ~40 MP; rejects decompression-bomb style images
MAX_IMAGE_SIDE = 12_000

ALLOWED_IMAGE_TYPES = frozenset({"image/png", "image/jpeg", "image/webp"})
ALLOWED_AUDIO_TYPES = frozenset(
    {
        "audio/webm",
        "audio/ogg",
        "audio/mpeg",
        "audio/mp3",
        "audio/wav",
        "audio/x-wav",
        "audio/mp4",
        "audio/m4a",
        "audio/x-m4a",
        "audio/aac",
    }
)


logger = logging.getLogger("scamshield.config")


@dataclass(frozen=True)
class Settings:
    gemini_api_key: str
    gemini_model: str
    request_timeout_s: float
    rate_limit_per_minute: int
    trusted_proxy_hops: int = 1
    daily_ai_limit: int = 1000

    @property
    def ai_enabled(self) -> bool:
        return bool(self.gemini_api_key)


def _env_number(name: str, default: float, low: float, high: float, cast=float):
    """Read a numeric env var; fall back to the default (with a warning) if invalid or out of range."""
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return cast(default)
    try:
        value = cast(raw.strip())
    except ValueError:
        logger.warning("Invalid %s=%r; using default %s", name, raw, default)
        return cast(default)
    if not low <= value <= high:
        logger.warning("%s=%s out of range [%s, %s]; using default %s", name, value, low, high, default)
        return cast(default)
    return value


_MODEL_NAME = re.compile(r"^[A-Za-z0-9.\-]{1,64}$")


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    model = os.getenv("GEMINI_MODEL", "").strip() or DEFAULT_MODEL
    if not _MODEL_NAME.fullmatch(model):  # it is interpolated into the API URL path
        logger.warning("Invalid GEMINI_MODEL; using default %s", DEFAULT_MODEL)
        model = DEFAULT_MODEL
    return Settings(
        gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
        gemini_model=model,
        request_timeout_s=_env_number("GEMINI_TIMEOUT_S", 25.0, 1.0, 120.0),
        rate_limit_per_minute=_env_number("RATE_LIMIT_PER_MINUTE", 20, 1, 1000, cast=int),
        trusted_proxy_hops=_env_number("TRUSTED_PROXY_HOPS", 1, 0, 5, cast=int),
        daily_ai_limit=_env_number("AI_DAILY_LIMIT", 1000, 1, 1_000_000, cast=int),
    )
