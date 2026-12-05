"""Gemini client behaviour against a fake network (httpx.MockTransport) - no real API calls."""

import asyncio
import json

import httpx
import pytest

from app.config import Settings
from app.gemini import AIUnavailableError, analyze

SETTINGS = Settings(gemini_api_key="k", gemini_model="m", request_timeout_s=5, rate_limit_per_minute=10)
GOOD = {
    "risk_score": 88,
    "scam_type": "kyc_bank",
    "script_stage": "money_or_data_request",
    "red_flags": ["Asks for OTP"],
    "summary": "Fake bank.",
    "transcript": "",
    "voice_signals": {"synthetic_voice_likelihood": 0, "observations": []},
}


def run(handler, settings=SETTINGS, **kwargs):
    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await analyze(settings, "share otp", client=client, **kwargs)

    return asyncio.run(go())


def gemini_reply(obj):
    return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": json.dumps(obj)}]}}]})


def test_success_and_key_sent_in_header_not_url():
    seen = {}

    def handler(request):
        seen["key"] = request.headers.get("x-goog-api-key")
        seen["url"] = str(request.url)
        return gemini_reply(GOOD)

    result = run(handler)
    assert result.risk_score == 88
    assert seen["key"] == "k"
    assert "k" not in seen["url"].split("?")[-1]  # API key never in the URL / logs


@pytest.mark.parametrize("status", [400, 429, 500, 503])
def test_http_errors_become_unavailable(status):
    with pytest.raises(AIUnavailableError):
        run(lambda request: httpx.Response(status, json={}))


def test_network_error_becomes_unavailable():
    def handler(request):
        raise httpx.ConnectTimeout("timeout")

    with pytest.raises(AIUnavailableError):
        run(handler)


def test_unexpected_shape_becomes_unavailable():
    with pytest.raises(AIUnavailableError):
        run(lambda request: httpx.Response(200, json={"candidates": []}))


def test_missing_key_never_calls_network():
    no_key = Settings(gemini_api_key="", gemini_model="m", request_timeout_s=5, rate_limit_per_minute=10)

    def handler(request):  # pragma: no cover - must not be called
        raise AssertionError("network called without a key")

    with pytest.raises(AIUnavailableError):
        run(handler, settings=no_key)
