"""ScamShield API + static site.

Endpoints
- GET  /api/health   -> is the AI layer configured?
- POST /api/analyze  -> analyse text and/or one screenshot or audio clip with Gemini

The offline rule engine runs in the browser (public/js/rules.js), so the site
still protects people when this API or the network is unavailable.
"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

import httpx
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from . import gemini
from .config import (
    ALLOWED_AUDIO_TYPES,
    ALLOWED_IMAGE_TYPES,
    ALLOWED_PDF_TYPES,
    ALLOWED_VIDEO_TYPES,
    MAX_AUDIO_BYTES,
    MAX_IMAGE_BYTES,
    MAX_PDF_BYTES,
    MAX_TEXT_CHARS,
    MAX_UPLOAD_BYTES,
    MAX_VIDEO_BYTES,
    get_settings,
)
from .media import MediaError, check_image, looks_like_audio, looks_like_pdf, looks_like_video
from .schemas import AnalyzeResponse, HealthResponse
from .security import (
    BodySizeLimitMiddleware,
    DailyBudget,
    RateLimiter,
    ResultCache,
    SecurityHeadersMiddleware,
    client_ip,
)

logger = logging.getLogger("scamshield")
PUBLIC_DIR = Path(__file__).resolve().parent.parent / "public"

# Normalise browser MIME aliases to the names Gemini expects.
_MIME_ALIASES = {
    "audio/x-wav": "audio/wav",
    "audio/mp3": "audio/mpeg",
    "audio/x-m4a": "audio/mp4",
    "audio/m4a": "audio/mp4",
}

# Largest legal request: biggest upload + text + multipart overhead.
MAX_REQUEST_BYTES = MAX_UPLOAD_BYTES + MAX_TEXT_CHARS * 4 + 64 * 1024


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    # One pooled HTTPS client for the app's lifetime: reuses TLS connections to Gemini.
    app.state.http = httpx.AsyncClient(timeout=get_settings().request_timeout_s)
    try:
        yield
    finally:
        await app.state.http.aclose()


app = FastAPI(title="ScamShield", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(BodySizeLimitMiddleware, max_bytes=MAX_REQUEST_BYTES)
limiter = RateLimiter(limit=get_settings().rate_limit_per_minute)
budget = DailyBudget(limit=get_settings().daily_ai_limit)
cache = ResultCache()


def _clean_mime(content_type: str | None) -> str:
    base = (content_type or "").split(";")[0].strip().lower()
    return _MIME_ALIASES.get(base, base)


def _validate_text(text: str) -> str:
    text = text.strip()
    if len(text) > MAX_TEXT_CHARS:
        raise HTTPException(413, f"Text is too long. Please keep it under {MAX_TEXT_CHARS} characters.")
    # Strip control characters that have no place in a message.
    return "".join(ch for ch in text if ch.isprintable() or ch in "\n\t")


async def _read_upload(upload: UploadFile) -> tuple[bytes, str]:
    mime = _clean_mime(upload.content_type)
    if mime in ALLOWED_IMAGE_TYPES:
        limit = MAX_IMAGE_BYTES
    elif mime in ALLOWED_AUDIO_TYPES or _clean_mime(mime) in ALLOWED_AUDIO_TYPES:
        limit = MAX_AUDIO_BYTES
    elif mime in ALLOWED_VIDEO_TYPES:
        limit = MAX_VIDEO_BYTES
    elif mime in ALLOWED_PDF_TYPES:
        limit = MAX_PDF_BYTES
    else:
        raise HTTPException(
            415, "Please upload a photo or screenshot (PNG, JPG, WEBP), a video, an audio recording or a PDF."
        )

    data = await upload.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(413, f"File is too large. Maximum is {limit // (1024 * 1024)} MB.")
    if not data:
        raise HTTPException(400, "The uploaded file is empty.")
    if mime in ALLOWED_IMAGE_TYPES:
        try:
            check_image(data, mime)
        except MediaError as exc:
            raise HTTPException(
                415, "That file does not look like a valid screenshot, or it is too large."
            ) from exc
    if mime.startswith("audio/") and not looks_like_audio(data):
        raise HTTPException(415, "That file does not look like a real audio recording.")
    if mime.startswith("video/") and not looks_like_video(data):
        raise HTTPException(415, "That file does not look like a real video.")
    if mime in ALLOWED_PDF_TYPES and not looks_like_pdf(data):
        raise HTTPException(415, "That file does not look like a real PDF.")
    return data, mime


@app.get("/api/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    return HealthResponse(ai_enabled=get_settings().ai_enabled)


@app.post("/api/analyze", response_model=AnalyzeResponse)
async def analyze(
    request: Request,
    text: str = Form(""),
    mode: Literal["check", "live"] = Form("check"),
    file: UploadFile | None = File(None),
) -> AnalyzeResponse:
    if not limiter.allow(client_ip(request, get_settings().trusted_proxy_hops)):
        raise HTTPException(429, "Too many checks. Please wait a minute and try again.")

    clean_text = _validate_text(text)
    media, media_type = (await _read_upload(file)) if file is not None and file.filename else (None, None)
    if not clean_text and media is None:
        raise HTTPException(400, "Please type a message or attach a screenshot or recording.")

    settings = get_settings()
    # Text-only checks are cached: forwarded scam SMS repeat a lot, and a hit
    # costs no AI call and answers instantly.
    cache_key = cache.key(settings.gemini_model, mode, clean_text) if media is None else None
    if cache_key and (cached := cache.get(cache_key)) is not None:
        return AnalyzeResponse(analysis=cached)
    if not budget.take():
        logger.warning("Daily AI limit reached")
        raise HTTPException(503, "AI check is unavailable right now. Offline protection is still active.")
    try:
        result = await gemini.analyze(
            settings,
            clean_text,
            media,
            media_type,
            live=(mode == "live"),
            client=getattr(request.app.state, "http", None),
        )
    except gemini.AIUnavailableError as exc:
        # Log the reason only - never the user's content.
        logger.warning("AI unavailable: %s", exc)
        raise HTTPException(
            503, "AI check is unavailable right now. Offline protection is still active."
        ) from exc

    if cache_key:
        cache.put(cache_key, result)
    return AnalyzeResponse(analysis=result)


@app.get("/", include_in_schema=False)
async def index() -> FileResponse:
    return FileResponse(PUBLIC_DIR / "index.html")


@app.post("/share-target", include_in_schema=False)
async def share_target_fallback() -> RedirectResponse:
    # Normally the service worker handles shares on-device. If it is not installed
    # yet, discard the shared content (never read or logged) and open the app.
    return RedirectResponse("/", status_code=303)


@app.get("/sw.js", include_in_schema=False)
async def service_worker() -> FileResponse:
    # Served from the root so the service worker can control the whole site.
    return FileResponse(PUBLIC_DIR / "sw.js", media_type="text/javascript")


app.mount("/", StaticFiles(directory=PUBLIC_DIR), name="static")
