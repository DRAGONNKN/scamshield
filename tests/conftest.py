import pytest
from fastapi.testclient import TestClient

from app import main
from app.config import get_settings


@pytest.fixture()
def client(monkeypatch):
    """Test client with AI 'configured' and a fresh rate limiter per test."""
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    get_settings.cache_clear()
    monkeypatch.setattr(main, "limiter", main.RateLimiter(limit=100))
    monkeypatch.setattr(main, "budget", main.DailyBudget(limit=1000))
    monkeypatch.setattr(main, "cache", main.ResultCache())
    yield TestClient(main.app)
    get_settings.cache_clear()
