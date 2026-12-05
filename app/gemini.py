"""Thin client for the Gemini REST API plus defensive parsing of its reply.

Uses plain HTTPS (httpx) instead of a heavy SDK: fewer dependencies, faster
cold starts on Cloud Run, and full control over timeouts.
"""

from __future__ import annotations

import base64
import json
from typing import Any

import httpx

from .config import Settings
from .prompts import RESPONSE_SCHEMA, SYSTEM_PROMPT, build_user_prompt
from .schemas import Analysis, VoiceSignals

API_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"


class AIUnavailableError(RuntimeError):
    """Raised when the AI cannot produce a usable answer. Callers fall back to offline rules."""


def _clamp(value: Any, low: int = 0, high: int = 100) -> int:
    try:
        number = int(round(float(value)))
    except (TypeError, ValueError):
        return low
    return max(low, min(high, number))


def _short_list(items: Any, limit: int = 6, max_len: int = 160) -> list[str]:
    if not isinstance(items, list):
        return []
    cleaned = [str(item).strip()[:max_len] for item in items if str(item).strip()]
    return cleaned[:limit]


def parse_analysis(raw_text: str) -> Analysis:
    """Turn the model's JSON text into a validated Analysis, repairing minor issues."""
    try:
        data = json.loads(raw_text)
    except (json.JSONDecodeError, TypeError) as exc:
        raise AIUnavailableError("AI returned invalid JSON") from exc
    if not isinstance(data, dict) or "risk_score" not in data:
        raise AIUnavailableError("AI response missing risk_score")

    voice = data.get("voice_signals") or {}
    if not isinstance(voice, dict):
        voice = {}

    try:
        return Analysis(
            risk_score=_clamp(data.get("risk_score")),
            scam_type=data.get("scam_type") or "other_scam",
            script_stage=data.get("script_stage") or "none",
            red_flags=_short_list(data.get("red_flags")),
            summary=str(data.get("summary", "")).strip()[:400],
            transcript=str(data.get("transcript", "")).strip()[:20_000],
            voice_signals=VoiceSignals(
                synthetic_voice_likelihood=_clamp(voice.get("synthetic_voice_likelihood")),
                observations=_short_list(voice.get("observations")),
            ),
        )
    except ValueError as exc:  # pydantic ValidationError subclasses ValueError
        raise AIUnavailableError("AI response failed validation") from exc


def build_request_body(text: str, media: bytes | None, media_type: str | None, live: bool) -> dict[str, Any]:
    parts: list[dict[str, Any]] = [{"text": build_user_prompt(text, has_media=media is not None, live=live)}]
    if media is not None and media_type:
        parts.append(
            {
                "inline_data": {
                    "mime_type": media_type,
                    "data": base64.b64encode(media).decode("ascii"),
                }
            }
        )
    return {
        "systemInstruction": {"parts": [{"text": SYSTEM_PROMPT}]},
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {
            "temperature": 0.2,
            "responseMimeType": "application/json",
            "responseSchema": RESPONSE_SCHEMA,
        },
    }


async def analyze(
    settings: Settings,
    text: str,
    media: bytes | None = None,
    media_type: str | None = None,
    live: bool = False,
    client: httpx.AsyncClient | None = None,
) -> Analysis:
    """Send one item to Gemini and return a validated Analysis."""
    if not settings.ai_enabled:
        raise AIUnavailableError("AI is not configured")

    body = build_request_body(text, media, media_type, live)
    url = API_URL.format(model=settings.gemini_model)
    headers = {"x-goog-api-key": settings.gemini_api_key}

    owns_client = client is None
    http = client or httpx.AsyncClient(timeout=settings.request_timeout_s)
    try:
        response = await http.post(url, json=body, headers=headers)
    except httpx.HTTPError as exc:
        raise AIUnavailableError("Could not reach the AI service") from exc
    finally:
        if owns_client:
            await http.aclose()

    if response.status_code != 200:
        # Google's error status/reason (e.g. API_KEY_INVALID) helps operators fix config.
        # It never contains the user's content or the key; the message is truncated anyway.
        reason = ""
        try:
            error = response.json().get("error", {})
            details = error.get("details") or [{}]
            message = str(error.get("message", ""))[:120]
            reason = f" {error.get('status', '')} {details[0].get('reason', '')} {message}"
        except (ValueError, AttributeError, IndexError):
            pass
        raise AIUnavailableError(f"AI service returned HTTP {response.status_code}{reason}".rstrip())

    try:
        payload = response.json()
        raw_text = payload["candidates"][0]["content"]["parts"][0]["text"]
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise AIUnavailableError("Unexpected AI response shape") from exc

    return parse_analysis(raw_text)
