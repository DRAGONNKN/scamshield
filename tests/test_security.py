"""Security helpers: client IP trust, limiter memory bound, request size limits."""

import asyncio

from starlette.requests import Request
from starlette.responses import PlainTextResponse

from app.security import BodySizeLimitMiddleware, RateLimiter, client_ip


def make_request(xff=None, host="10.0.0.1"):
    headers = [(b"x-forwarded-for", xff.encode())] if xff else []
    return Request({"type": "http", "headers": headers, "client": (host, 1234)})


def test_client_ip_uses_entry_appended_by_trusted_proxy():
    # The client can forge earlier entries; Cloud Run's front end appends the real IP last.
    assert client_ip(make_request("1.1.1.1, 203.0.113.9")) == "203.0.113.9"


def test_client_ip_with_two_trusted_hops():
    assert client_ip(make_request("6.6.6.6, 203.0.113.9, 10.1.1.1"), trusted_proxy_hops=2) == "203.0.113.9"


def test_client_ip_ignores_forwarded_header_when_no_proxy_trusted():
    assert client_ip(make_request("203.0.113.9"), trusted_proxy_hops=0) == "10.0.0.1"


def test_client_ip_falls_back_to_socket():
    assert client_ip(make_request()) == "10.0.0.1"
    assert client_ip(make_request("203.0.113.9"), trusted_proxy_hops=3) == "10.0.0.1"


def test_rate_limiter_is_per_client():
    limiter = RateLimiter(limit=1)
    assert limiter.allow("a") and limiter.allow("b")
    assert not limiter.allow("a")


def test_rate_limiter_has_hard_key_cap_even_in_bursts():
    limiter = RateLimiter(limit=5, window_s=3600, max_keys=100)
    for i in range(5_000):  # all active within the window: nothing is "idle"
        limiter.allow(f"client-{i}")
    assert limiter.tracked_clients() == 100


def test_rate_limiter_keeps_recent_clients_when_evicting():
    limiter = RateLimiter(limit=1, window_s=3600, max_keys=2)
    limiter.allow("old")
    limiter.allow("busy")
    limiter.allow("new")  # evicts "old", the least recently seen
    assert not limiter.allow("busy")  # still tracked, still limited


def test_oversized_request_rejected_by_content_length(client):
    response = client.post(
        "/api/analyze",
        content=b"x" * 16,
        headers={"content-length": str(50 * 1024 * 1024), "content-type": "multipart/form-data; boundary=x"},
    )
    assert response.status_code == 413


def run_asgi(app, chunks, headers=()):
    """Drive an ASGI app with a streamed (chunked) body and collect the response."""
    sent = []
    messages = [
        {"type": "http.request", "body": c, "more_body": i < len(chunks) - 1} for i, c in enumerate(chunks)
    ]

    async def receive():
        return messages.pop(0) if messages else {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    scope = {"type": "http", "method": "POST", "path": "/", "headers": list(headers), "query_string": b""}
    asyncio.run(app(scope, receive, send))
    return sent


async def body_reading_app(scope, receive, send):
    body = b""
    while True:
        message = await receive()
        body += message.get("body", b"")
        if not message.get("more_body"):
            break
    await PlainTextResponse(f"got {len(body)}")(scope, receive, send)


def test_chunked_upload_without_content_length_is_cut_off():
    app = BodySizeLimitMiddleware(body_reading_app, max_bytes=1_000)
    sent = run_asgi(app, [b"x" * 600, b"x" * 600, b"x" * 600])
    assert sent[0]["status"] == 413


def test_chunked_upload_under_limit_passes():
    app = BodySizeLimitMiddleware(body_reading_app, max_bytes=1_000)
    sent = run_asgi(app, [b"x" * 400, b"x" * 400])
    assert sent[0]["status"] == 200
    assert sent[1]["body"] == b"got 800"


def test_invalid_mode_rejected(client):
    assert client.post("/api/analyze", data={"text": "hi", "mode": "admin"}).status_code == 422


def test_daily_budget_resets_each_day():
    from app.security import DailyBudget

    budget = DailyBudget(limit=1)
    assert budget.take("2026-12-05") is True
    assert budget.take("2026-12-05") is False
    assert budget.take("2026-12-06") is True
    assert budget.used == 1


def test_result_cache_expires_and_is_bounded(monkeypatch):
    from app import security
    from app.security import ResultCache

    cache = ResultCache(max_items=2, ttl_s=10)
    clock = [100.0]
    monkeypatch.setattr(security.time, "monotonic", lambda: clock[0])
    for k in ("a", "b", "c"):
        cache.put(k, k.upper())
    assert len(cache) == 2 and cache.get("a") is None and cache.get("c") == "C"
    clock[0] += 11
    assert cache.get("c") is None
    assert ResultCache.key("x", "y") != ResultCache.key("xy", "")
