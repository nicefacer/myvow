"""
The real llm module against a mocked HTTP endpoint.

Exercises the OpenAI SDK and instructor together, so a dependency upgrade that
changes how the structured reply is parsed fails here rather than in use.
"""
import asyncio
import json

import httpx2
import pytest

from core.config import get_settings
from services import llm


def _completion(content: str) -> dict:
    return {
        "id": "cmpl-test",
        "object": "chat.completion",
        "created": 0,
        "model": "test-model",
        "choices": [
            {"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": content}}
        ],
        "usage": {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2},
    }


@pytest.fixture
def endpoint(rag_env, monkeypatch):
    seen = []

    def install(content: str):
        def handler(request: httpx2.Request) -> httpx2.Response:
            seen.append(request)
            return httpx2.Response(200, json=_completion(content))

        real = llm.AsyncOpenAI

        def patched(**kwargs):
            return real(http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler)), **kwargs)

        monkeypatch.setattr(llm, "AsyncOpenAI", patched)
        llm._client.cache_clear()
        return seen

    yield install
    llm._client.cache_clear()


def test_structured_reply_is_parsed_from_the_configured_endpoint(endpoint):
    seen = endpoint(
        json.dumps(
            {
                "verses_cited": ["Ephesians 5:25"],
                "exact_quotes": ["Husbands, love your wives"],
                "pastoral_advice": "Try one calm talk tonight.",
            }
        )
    )
    reply = asyncio.run(llm.generate_counseling_response(get_settings(), "we keep fighting", "[Ephesians 5:25] text", "fix it"))

    assert reply.verses_cited == ["Ephesians 5:25"]
    assert reply.pastoral_advice == "Try one calm talk tonight."
    request = seen[0]
    assert str(request.url) == "https://llm.example.test/v1/chat/completions"
    assert request.headers["authorization"] == "Bearer test-llm-key"
    body = json.loads(request.content)
    assert body["model"] == "test-model"
    assert f"{llm.RETRY_HEADING}: fix it" in body["messages"][0]["content"]
    # The feedback rides in the system message, and the member's words only
    # ever in the user message.
    assert "we keep fighting" not in body["messages"][0]["content"]
    assert body["messages"][-1] == {"role": "user", "content": "we keep fighting"}


def test_unparseable_reply_raises(endpoint):
    endpoint("not json at all")
    with pytest.raises(Exception):
        asyncio.run(llm.generate_counseling_response(get_settings(), "q", "ctx"))
