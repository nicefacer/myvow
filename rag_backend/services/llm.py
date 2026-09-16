"""
The model call.

The OpenAI SDK is used as a client for any OpenAI-compatible endpoint; which
endpoint is entirely a matter of configuration, and config.py refuses to start
without one chosen explicitly and its data terms confirmed.

`instructor` wraps the client so the reply is parsed into CounselingResponse
rather than trusted as free text.
"""
from __future__ import annotations

import logging
from functools import lru_cache

import instructor
from openai import AsyncOpenAI

from core.config import Settings
from core.models import CounselingResponse

logger = logging.getLogger("rag_backend.llm")

# Bounded so a hung provider turns into a 503 rather than a held connection.
REQUEST_TIMEOUT_SECONDS = 30.0

SYSTEM_PROMPT = """You are a careful Christian marriage counseling assistant.

<CONTEXT>
{context}
</CONTEXT>

RULES:
1. You may ONLY provide advice based on the provided <CONTEXT>.
2. You MUST NOT invent, paraphrase, or summarize scripture. Quote only words that appear in the <CONTEXT>, exactly.
3. For every verse you cite, list it in `verses_cited` and put the words you quote from it at the same position in `exact_quotes`.
4. Do not mention any verse in `pastoral_advice` that is not in `verses_cited`.
5. If the user's question cannot be answered using the provided context, output an empty `verses_cited` array and state in your advice: 'I need to direct you to a human pastoral counselor.'
"""


@lru_cache(maxsize=1)
def _client(base_url: str, model_key: str) -> instructor.AsyncInstructor:
    # Keyed on the URL and key so a changed configuration (in tests) gets a
    # fresh client rather than a stale one.
    raw = AsyncOpenAI(api_key=model_key, base_url=base_url, timeout=REQUEST_TIMEOUT_SECONDS)
    return instructor.from_openai(raw, mode=instructor.Mode.JSON)


async def generate_counseling_response(
    settings: Settings,
    query: str,
    context: str,
    retry_feedback: str | None = None,
) -> CounselingResponse:
    prompt = SYSTEM_PROMPT.format(context=context)
    if retry_feedback:
        prompt += f"\n\nERROR ON PREVIOUS ATTEMPT: {retry_feedback}\nYou MUST correct this."

    client = _client(settings.llm_base_url, settings.llm_api_key.get_secret_value())
    try:
        return await client.chat.completions.create(
            model=settings.llm_model,
            messages=[
                {"role": "system", "content": prompt},
                {"role": "user", "content": query},
            ],
            response_model=CounselingResponse,
            temperature=0.1,
        )
    except Exception as exc:
        # The exception type only: provider errors can echo the request, and
        # the request is a member's message.
        logger.error("LLM request to %s failed: %s", settings.llm_provider, type(exc).__name__)
        raise
