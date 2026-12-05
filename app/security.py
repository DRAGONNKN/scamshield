"""Security helpers: headers, body limits, rate limiting, AI cost guard and verdict cache."""

from __future__ import annotations

import hashlib
import time
from collections import OrderedDict, deque
from threading import Lock

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

# Strict CSP: only our own scripts/styles; no inline scripts, no third-party code.
CONTENT_SECURITY_POLICY = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self'; "
    "img-src 'self' data: blob:; "
    "media-src 'self' blob:; "
    "connect-src 'self'; "
    "object-src 'none'; "
    "base-uri 'none'; "
    "frame-ancestors 'none'; "
    "form-action 'self'"
)

SECURITY_HEADERS = {
    "Content-Security-Policy": CONTENT_SECURITY_POLICY,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "microphone=(self), camera=(), geolocation=(), payment=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "Cross-Origin-Resource-Policy": "same-origin",
}

STATIC_PREFIXES = ("/css/", "/js/", "/icon.svg", "/manifest.webmanifest")


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next) -> Response:
        response = await call_next(request)
        for name, value in SECURITY_HEADERS.items():
            response.headers.setdefault(name, value)
        path = request.url.path
        if path.startswith("/api/"):
            # Analysis results may contain personal content: never cache them.
            response.headers["Cache-Control"] = "no-store"
        elif path.startswith(STATIC_PREFIXES):
            # Revalidate every time: unchanged files cost only a tiny 304 (ETag),
            # and a new deploy is picked up immediately - no stale UI.
            response.headers["Cache-Control"] = "public, no-cache"
        else:
            response.headers["Cache-Control"] = "no-cache"
        return response


class RateLimiter:
    """Sliding-window limiter keyed by client IP, with a hard cap on tracked clients.

    This is per instance. Production deployments should also cap instances
    (`--max-instances`) and put Cloud Armor / API Gateway in front for a
    deployment-wide limit; see README "Deploy".
    """

    def __init__(self, limit: int, window_s: float = 60.0, max_keys: int = 10_000) -> None:
        self.limit = limit
        self.window_s = window_s
        self.max_keys = max_keys
        self._hits: OrderedDict[str, deque[float]] = OrderedDict()
        self._lock = Lock()

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        with self._lock:
            hits = self._hits.get(key)
            if hits is None:
                hits = self._hits[key] = deque()
            self._hits.move_to_end(key)  # most recently seen last
            while hits and now - hits[0] > self.window_s:
                hits.popleft()
            allowed = len(hits) < self.limit
            if allowed:
                hits.append(now)
            self._evict()
            return allowed

    def _evict(self) -> None:
        """Hard memory bound: drop the least recently seen clients (called under the lock)."""
        while len(self._hits) > self.max_keys:
            self._hits.popitem(last=False)

    def tracked_clients(self) -> int:
        return len(self._hits)


class DailyBudget:
    """Cost guard: a hard cap on paid AI calls per UTC day (per instance).

    When the cap is reached the API answers 503 and the browser falls back to
    the free offline rules, so an abuser cannot run up an unbounded bill.
    """

    def __init__(self, limit: int) -> None:
        self.limit = limit
        self._day = ""
        self._used = 0
        self._lock = Lock()

    def take(self, today: str | None = None) -> bool:
        today = today or time.strftime("%Y-%m-%d", time.gmtime())
        with self._lock:
            if today != self._day:
                self._day, self._used = today, 0
            if self._used >= self.limit:
                return False
            self._used += 1
            return True

    @property
    def used(self) -> int:
        return self._used


class ResultCache:
    """Small in-memory LRU cache of AI verdicts for identical text-only checks.

    Scam SMS are forwarded to many people at once, so the same text is checked
    again and again. Keys are SHA-256 hashes (the text itself is not used as a
    key); entries expire after `ttl_s` and the cache never exceeds `max_items`.
    """

    def __init__(self, max_items: int = 512, ttl_s: float = 3600.0) -> None:
        self.max_items = max_items
        self.ttl_s = ttl_s
        self._items: OrderedDict[str, tuple[float, object]] = OrderedDict()
        self._lock = Lock()

    @staticmethod
    def key(*parts: str) -> str:
        return hashlib.sha256("".join(parts).encode("utf-8")).hexdigest()

    def get(self, key: str):
        with self._lock:
            item = self._items.get(key)
            if item is None:
                return None
            stored_at, value = item
            if time.monotonic() - stored_at > self.ttl_s:
                del self._items[key]
                return None
            self._items.move_to_end(key)
            return value

    def put(self, key: str, value: object) -> None:
        with self._lock:
            self._items[key] = (time.monotonic(), value)
            self._items.move_to_end(key)
            while len(self._items) > self.max_items:
                self._items.popitem(last=False)

    def __len__(self) -> int:
        return len(self._items)


def client_ip(request: Request, trusted_proxy_hops: int = 1) -> str:
    """Client IP for rate limiting.

    Only trusts X-Forwarded-For as far as the known proxy chain: each trusted
    proxy (Cloud Run's front end = 1 hop) appends the address it saw, so the
    entry `trusted_proxy_hops` from the end is the real client. Earlier entries
    are client-supplied and ignored. With 0 hops the socket address is used.
    """
    socket_ip = request.client.host if request.client else "unknown"
    if trusted_proxy_hops <= 0:
        return socket_ip
    entries = [e.strip() for e in request.headers.get("x-forwarded-for", "").split(",") if e.strip()]
    if len(entries) < trusted_proxy_hops:
        return socket_ip
    return entries[-trusted_proxy_hops]


class RequestTooLarge(Exception):
    """Raised inside the ASGI receive channel when the body exceeds the limit."""


class BodySizeLimitMiddleware:
    """Enforce a maximum request body size, including chunked uploads.

    1. A declared Content-Length over the limit is rejected before any read.
    2. Otherwise the bytes actually received are counted as they stream in, so
       a request without Content-Length cannot be parsed past the limit.
    """

    def __init__(self, app, max_bytes: int) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        length = dict(scope.get("headers") or []).get(b"content-length")
        if length is not None and (not length.isdigit() or int(length) > self.max_bytes):
            await self._reject(scope, receive, send)
            return

        received = 0
        started = False

        async def counting_receive():
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > self.max_bytes:
                    raise RequestTooLarge
            return message

        async def tracking_send(message):
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, counting_receive, tracking_send)
        except RequestTooLarge:
            if not started:
                await self._reject(scope, receive, send)

    @staticmethod
    async def _reject(scope, receive, send) -> None:
        await Response("Request is too large.", status_code=413)(scope, receive, send)
