from collections import defaultdict, deque
import hmac
import json
import logging
import math
import os
import threading
import time

from fastapi import HTTPException
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.version import ENGINE_VERSION

# A full PV screening request is about 1 KB; 64 KB leaves room for notes and sensitivity lists.
# Hybrid endpoints allow up to 2 MB so users can upload 8760-hour CSV load profiles.
MAX_BODY_BYTES = 64 * 1024
HYBRID_MAX_BODY_BYTES = 2 * 1024 * 1024
DEFAULT_HEAVY_RATE_LIMIT_PER_MIN = 20
DEFAULT_STANDARD_RATE_LIMIT_PER_MIN = 120

HEAVY_RATE_LIMIT_PATHS = frozenset({
    "/v1/pv/sensitivity",
    "/v1/hybrid/simulate",
    "/v1/hybrid/jobs",
    "/v1/hybrid/sweep/jobs",
    "/v1/hybrid/sensitivity",
    "/v1/hybrid/autosize",
    "/v1/hybrid/uncertainty",
    "/v1/hybrid/audit/hourly",
    "/v1/hybrid/audit/export",
    "/v1/hybrid/export/excel",
})

request_log = logging.getLogger("renewablex.request")
if not request_log.handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(message)s"))
    request_log.addHandler(_handler)
    request_log.setLevel(logging.INFO)
    request_log.propagate = False


def too_large_detail(limit: int) -> list[dict]:
    return [{
        "type": "value_error",
        "code": "request_too_large",
        "loc": ["body"],
        "msg": f"The request body is larger than {limit} bytes.",
    }]


class BodyLimit:
    """Answers 413 when the body exceeds the limit, by Content-Length or by bytes actually received."""

    def __init__(self, app: ASGIApp, max_bytes: int = MAX_BODY_BYTES):
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        path = str(scope.get("path", ""))
        limit = HYBRID_MAX_BODY_BYTES if path.startswith("/v1/hybrid/") else self.max_bytes
        declared = dict(scope["headers"]).get(b"content-length", b"")
        if declared.isdigit() and int(declared) > limit:
            response = JSONResponse(status_code=413, content={"detail": too_large_detail(limit)})
            await response(scope, receive, send)
            return
        seen = 0

        async def limited() -> Message:
            nonlocal seen
            message = await receive()
            if message["type"] == "http.request":
                seen += len(message.get("body", b""))
                if seen > limit:
                    # FastAPI re-raises HTTPException from body parsing; any other error becomes a 400.
                    raise HTTPException(413, detail=too_large_detail(limit))
            return message

        await self.app(scope, limited, send)


class RequestLog:
    """One JSON line per request: method, path, status, duration, engine version. Never the body or query."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = time.perf_counter()
        status = 500

        async def capture(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)

        try:
            await self.app(scope, receive, capture)
        finally:
            request_log.info(json.dumps({
                "method": scope["method"],
                "path": scope["path"],
                "status": status,
                "duration_ms": round((time.perf_counter() - started) * 1000, 2),
                "engine_version": ENGINE_VERSION,
            }))


def is_heavy_rate_limit_path(path: str) -> bool:
    """Returns True for CPU-intensive simulation, optimization, sensitivity, and export routes."""
    return path in HEAVY_RATE_LIMIT_PATHS


def _extract_client_ip(scope: Scope) -> str:
    headers = dict(scope.get("headers") or ())
    forwarded = headers.get(b"x-forwarded-for", b"").decode("latin-1").strip()
    if forwarded:
        first_hop = forwarded.split(",", 1)[0].strip()
        if first_hop:
            return first_hop
    client = scope.get("client")
    if client and len(client) >= 1 and client[0]:
        return str(client[0])
    return "unknown"


class EngineAuth:
    """Enforces X-Engine-Secret on /v1/* routes whenever ENGINE_API_SECRET is configured."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        method = str(scope.get("method", "GET")).upper()
        path = str(scope.get("path", ""))
        secret = os.getenv("ENGINE_API_SECRET", "").strip()
        if secret and method != "OPTIONS" and path.startswith("/v1/"):
            headers = dict(scope.get("headers") or ())
            provided = headers.get(b"x-engine-secret", b"").decode("utf-8", errors="ignore").strip()
            if not provided or not hmac.compare_digest(provided, secret):
                response = JSONResponse(
                    status_code=401,
                    content={
                        "detail": [{
                            "type": "value_error",
                            "code": "unauthorized_engine_request",
                            "loc": ["header", "x-engine-secret"],
                            "msg": "Missing or invalid engine API secret.",
                        }]
                    },
                )
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)


class RateLimiter:
    """Sliding-window per-IP rate limiter for /v1/* routes (heavy vs standard tier)."""

    _instances: list["RateLimiter"] = []

    def __init__(
        self,
        app: ASGIApp,
        heavy_per_min: int | None = None,
        standard_per_min: int | None = None,
        enabled: bool | None = None,
    ):
        self.app = app
        self.heavy_per_min = (
            heavy_per_min
            if heavy_per_min is not None
            else int(os.getenv("RATE_LIMIT_HEAVY_PER_MIN", str(DEFAULT_HEAVY_RATE_LIMIT_PER_MIN)))
        )
        self.standard_per_min = (
            standard_per_min
            if standard_per_min is not None
            else int(os.getenv("RATE_LIMIT_STANDARD_PER_MIN", str(DEFAULT_STANDARD_RATE_LIMIT_PER_MIN)))
        )
        self.enabled = (
            enabled
            if enabled is not None
            else os.getenv("RATE_LIMIT_ENABLED", "true").strip().lower() not in {"0", "false", "no"}
        )
        self._window_seconds = 60.0
        self._lock = threading.Lock()
        self._hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)
        RateLimiter._instances.append(self)

    @classmethod
    def reset_all(cls) -> None:
        """Clears sliding-window buckets across all RateLimiter instances (for test isolation)."""
        for inst in cls._instances:
            with inst._lock:
                inst._hits.clear()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if not self.enabled or scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        method = str(scope.get("method", "GET")).upper()
        path = str(scope.get("path", ""))
        if method == "OPTIONS" or not path.startswith("/v1/"):
            await self.app(scope, receive, send)
            return

        tier = "heavy" if is_heavy_rate_limit_path(path) else "standard"
        limit = self.heavy_per_min if tier == "heavy" else self.standard_per_min
        if limit <= 0:
            await self.app(scope, receive, send)
            return

        client_ip = _extract_client_ip(scope)
        key = (client_ip, tier)
        now = time.monotonic()
        cutoff = now - self._window_seconds

        retry_after = 0
        with self._lock:
            bucket = self._hits[key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                oldest = bucket[0]
                retry_after = max(1, int(math.ceil(oldest + self._window_seconds - now)))
            else:
                bucket.append(now)
                if len(self._hits) > 2048:
                    stale = [k for k, q in self._hits.items() if not q or q[-1] <= cutoff]
                    for k in stale:
                        del self._hits[k]

        if retry_after > 0:
            response = JSONResponse(
                status_code=429,
                headers={"Retry-After": str(retry_after)},
                content={
                    "detail": [{
                        "type": "value_error",
                        "code": "rate_limit_exceeded",
                        "loc": ["header", "x-forwarded-for"],
                        "msg": f"Rate limit exceeded ({limit} requests/minute for {tier} tier). Retry in {retry_after}s.",
                    }]
                },
            )
            await response(scope, receive, send)
            return

        await self.app(scope, receive, send)


class SecurityHeaders:
    """Adds baseline HTTP security headers to all responses."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = list(message.get("headers") or [])
                existing = {k.lower() for k, _ in headers}
                if b"x-content-type-options" not in existing:
                    headers.append((b"x-content-type-options", b"nosniff"))
                if b"x-frame-options" not in existing:
                    headers.append((b"x-frame-options", b"DENY"))
                message["headers"] = headers
            await send(message)

        await self.app(scope, receive, send_with_headers)
