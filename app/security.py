"""Security helpers: response headers and a small in-memory rate limiter."""

from __future__ import annotations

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
