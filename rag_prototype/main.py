"""
A standalone scripture-grounded counseling service.

NOT wired into MyVow. The product's scripture guardrail is the TypeScript one
in src/lib/scripture/, and that is authoritative. This service is kept correct
and contained so that running it cannot show a member a fabricated verse, send
their words anywhere unconfigured, or touch the app's database. See README.md.
"""
from __future__ import annotations

import hmac
import logging
import sys
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Security
from fastapi.security import APIKeyHeader
from sqlalchemy.orm import Session

from core.config import ConfigError, Settings, get_settings
from core.models import QueryRequest, QueryResponse
from services.db import create_schema, dispose_engine, get_db, init_engine, open_session
from services.guardrails import (
    CRISIS_RESOURCES,
    GENTLE_INPUT_MESSAGE,
    prepare_query,
    retry_feedback,
    run_input_guardrails,
    run_tone_check,
    unsafe_advice_classes,
    validate_scripture,
)
from services.llm import generate_counseling_response
from services.retriever import close_sermon_pool, get_hybrid_context
from services.seed import seed_verses

logger = logging.getLogger("rag_prototype")

API_KEY_HEADER = "X-API-Key"


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Configuration is validated here, before the first request, so a missing
    # or unsafe setting stops the process with a message naming the variable.
    settings = get_settings()
    engine = init_engine(settings.database_url)
    create_schema(engine)
    db = open_session()
    try:
        written = seed_verses(db)
    finally:
        db.close()
    logger.info("Verse table ready; %d seed rows written", written)
    try:
        yield
    finally:
        close_sermon_pool()
        dispose_engine()


# The interactive docs are off: they would describe the API to anyone who can
# reach the port, before any key is checked.
app = FastAPI(
    title="MyVow RAG backend (unwired)",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

_api_key_header = APIKeyHeader(name=API_KEY_HEADER, auto_error=False)


def require_api_key(
    provided: str | None = Security(_api_key_header),
    settings: Settings = Depends(get_settings),
) -> None:
    expected = settings.api_key.get_secret_value().encode("utf-8")
    # compare_digest takes the same time whatever the first differing byte is,
    # so the key cannot be recovered by timing.
    if not provided or not hmac.compare_digest(provided.encode("utf-8"), expected):
        raise HTTPException(status_code=401, detail="Unauthorized.")


FAILED_VERIFICATION_MESSAGE = (
    "We could not prepare an answer we can stand behind. Please reach out to a "
    "human pastor or counselor. " + CRISIS_RESOURCES
)


@app.post("/api/v1/counsel", response_model=QueryResponse, dependencies=[Depends(require_api_key)])
async def counsel(
    request: QueryRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> QueryResponse:
    if not run_input_guardrails(request.query):
        raise HTTPException(status_code=400, detail=GENTLE_INPUT_MESSAGE)
    query = prepare_query(request.query)

    context = get_hybrid_context(query, settings, db)

    feedback: str | None = None
    for attempt in range(1, settings.max_retries + 2):
        try:
            response = await generate_counseling_response(
                settings, query, context.render(), feedback
            )
        except Exception as exc:
            # Logged by type only; the message could carry the member's words.
            logger.warning("Model unavailable on attempt %d: %s", attempt, type(exc).__name__)
            raise HTTPException(status_code=503, detail="Service unavailable. " + CRISIS_RESOURCES) from None

        result = validate_scripture(response, context.citations, db)
        if not result.valid:
            # The feedback is fixed text naming canonical citations only, never
            # the model's own words (see guardrails.retry_feedback), and it
            # replaces rather than accumulates: each retry is told about the
            # attempt just made. The log carries the code alone.
            feedback = retry_feedback(result)
            logger.info("Scripture check rejected attempt %d: %s", attempt, result.code)
            continue

        if not run_tone_check(response.pastoral_advice):
            logger.warning(
                "Advice rejected by safety screen: %s",
                ",".join(unsafe_advice_classes(response.pastoral_advice)) or "empty",
            )
            raise HTTPException(status_code=422, detail=FAILED_VERIFICATION_MESSAGE)

        return QueryResponse(
            advice=response.pastoral_advice,
            verses=result.citations,
            quotes=result.quotes,
        )

    raise HTTPException(status_code=502, detail=FAILED_VERIFICATION_MESSAGE)


def run() -> None:
    import uvicorn

    logging.basicConfig(level=logging.INFO)
    try:
        settings = get_settings()
    except ConfigError as error:
        print(str(error), file=sys.stderr)
        raise SystemExit(2) from None
    uvicorn.run(app, host=settings.host, port=settings.port)


if __name__ == "__main__":
    run()
