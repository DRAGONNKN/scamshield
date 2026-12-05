"""Settings must never crash startup: invalid values fall back to safe defaults."""

import pytest

from app.config import DEFAULT_MODEL, get_settings


@pytest.fixture(autouse=True)
def fresh_settings():
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def test_defaults(monkeypatch):
    for name in (
        "GEMINI_API_KEY",
        "GEMINI_MODEL",
        "GEMINI_TIMEOUT_S",
        "RATE_LIMIT_PER_MINUTE",
        "TRUSTED_PROXY_HOPS",
    ):
        monkeypatch.delenv(name, raising=False)
    s = get_settings()
    assert (s.gemini_model, s.request_timeout_s, s.rate_limit_per_minute, s.trusted_proxy_hops) == (
        DEFAULT_MODEL,
        25.0,
        20,
        1,
    )
    assert s.ai_enabled is False


@pytest.mark.parametrize(
    ("name", "value", "attr", "expected"),
    [
        ("GEMINI_TIMEOUT_S", "abc", "request_timeout_s", 25.0),
        ("GEMINI_TIMEOUT_S", "0", "request_timeout_s", 25.0),
        ("GEMINI_TIMEOUT_S", "40", "request_timeout_s", 40.0),
        ("RATE_LIMIT_PER_MINUTE", "-5", "rate_limit_per_minute", 20),
        ("RATE_LIMIT_PER_MINUTE", "1.5", "rate_limit_per_minute", 20),
        ("RATE_LIMIT_PER_MINUTE", "60", "rate_limit_per_minute", 60),
        ("TRUSTED_PROXY_HOPS", "99", "trusted_proxy_hops", 1),
        ("TRUSTED_PROXY_HOPS", "0", "trusted_proxy_hops", 0),
    ],
)
def test_numeric_values_validated(monkeypatch, name, value, attr, expected):
    monkeypatch.setenv(name, value)
    assert getattr(get_settings(), attr) == expected


def test_model_name_cannot_inject_into_url(monkeypatch):
    monkeypatch.setenv("GEMINI_MODEL", "../../evil?x=1")
    assert get_settings().gemini_model == DEFAULT_MODEL


def test_key_enables_ai(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "  k  ")
    assert get_settings().gemini_api_key == "k"
    assert get_settings().ai_enabled
