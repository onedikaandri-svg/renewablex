import os

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.gzip import GZipMiddleware

from app.api.hybrid import router as hybrid_router
from app.api.pv import router as pv_router
from app.api.sensitivity import router as sensitivity_router
from app.middleware import BodyLimit, EngineAuth, RateLimiter, RequestLog, SecurityHeaders
from app.version import ENGINE_VERSION

app = FastAPI(
    title="RenewableX Calculation Engine",
    version=ENGINE_VERSION,
    description="Preliminary PV screening and hybrid energy system simulation API.",
)

# Browsers may call the API only from these origins (comma separated in ALLOWED_ORIGINS).
origins = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",") if o.strip()]
# Innermost to outermost: GZip -> BodyLimit -> RateLimiter -> EngineAuth -> CORS -> SecurityHeaders -> RequestLog.
app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(BodyLimit)
app.add_middleware(RateLimiter)
app.add_middleware(EngineAuth)
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "X-Engine-Secret"],
    expose_headers=["Content-Disposition", "Retry-After"],
)
app.add_middleware(SecurityHeaders)
app.add_middleware(RequestLog)
app.include_router(pv_router)
app.include_router(sensitivity_router)
app.include_router(hybrid_router)


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, exc: RequestValidationError):
    """Same items as FastAPI's default, plus a stable `code`, and without echoing the input."""
    items = []
    for e in exc.errors():
        ctx = dict(e.get("ctx") or {})
        cause = ctx.pop("error", None)
        item = {"type": e["type"], "code": getattr(cause, "code", e["type"]), "loc": list(e["loc"]), "msg": e["msg"]}
        if ctx:
            item["ctx"] = ctx
        items.append(item)
    return JSONResponse(status_code=422, content={"detail": jsonable_encoder(items)})


@app.get("/health")
def health():
    return {"status": "ok", "service": "renewablex-calculation-engine", "engine_version": ENGINE_VERSION}
