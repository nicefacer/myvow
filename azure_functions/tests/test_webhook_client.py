import json

import pytest
import requests

from conftest import CHURCH, SECRET, SERMON
from sermon_ingestion import webhook_client
from sermon_ingestion.webhook_client import WebhookError, WebhookRefused, send_report, sign


class Response:
    def __init__(self, status, body=None):
        self.status_code = status
        self._body = body

    def json(self):
        if self._body is None:
            raise ValueError("no json")
        return self._body


def recorder(*responses):
    calls = []
    queue = list(responses)

    def post(url, data, headers, timeout, allow_redirects):
        calls.append({"url": url, "data": data, "headers": dict(headers), "allow_redirects": allow_redirects})
        item = queue.pop(0)
        if isinstance(item, Exception):
            raise item
        return item

    return calls, post


PAYLOAD = {"churchId": CHURCH, "sermonId": SERMON, "status": "TRANSCRIBING"}


def test_matches_the_shared_test_vector():
    # Asserted in __tests__/azure-sermon-pipeline.integration.test.ts too.
    body = (
        b'{"churchId":"aaaaaaaa-0000-4000-8000-000000000001",'
        b'"sermonId":"bbbbbbbb-0000-4000-8000-000000000002","status":"TRANSCRIBING"}'
    )
    assert (
        sign("test-vector-secret-0123456789abcdef-XYZ", 1789560000, "nonce_0123456789abcdef", body)
        == "v1=4624221789c1bcd5762bb85c71c793f6fd85f7568a40d1c801107ce04112537d"
    )


def test_signs_exactly_the_bytes_it_sends():
    calls, post = recorder(Response(200, {"applied": True}))
    result = send_report(PAYLOAD, post=post, sleep=lambda s: None, clock=lambda: 1789560000.5)
    assert result.status == 200
    call = calls[0]
    assert call["url"] == "https://app.example.org/api/webhooks/azure-functions/sermon-ingestion"
    assert call["allow_redirects"] is False
    h = call["headers"]
    assert h["X-MyVow-Timestamp"] == "1789560000"
    assert len(h["X-MyVow-Nonce"]) >= 16
    assert h["X-MyVow-Signature"] == sign(SECRET, 1789560000, h["X-MyVow-Nonce"], call["data"])
    assert json.loads(call["data"]) == PAYLOAD
    # The secret travels only as a MAC, never as itself.
    assert SECRET not in json.dumps(h)
    assert "Authorization" not in h


def test_retries_server_errors_with_a_fresh_nonce_each_time():
    calls, post = recorder(Response(503), requests.ConnectionError("down"), Response(202, {"applied": False}))
    slept = []
    result = send_report(PAYLOAD, post=post, sleep=slept.append, clock=lambda: 1789560000)
    assert result.status == 202
    assert len(calls) == 3
    assert len({c["headers"]["X-MyVow-Nonce"] for c in calls}) == 3
    assert slept == [1, 3]


def test_a_refusal_is_final():
    calls, post = recorder(Response(409, {"reason": "The Azure pipeline is not enabled."}))
    with pytest.raises(WebhookRefused) as info:
        send_report(PAYLOAD, post=post, sleep=lambda s: None)
    assert info.value.status == 409
    assert len(calls) == 1


def test_gives_up_after_retries_without_leaking_the_url_credentials(monkeypatch):
    monkeypatch.setenv("MYVOW_WEBHOOK_BASE_URL", "https://app.example.org")
    err = requests.ConnectionError(f"failed for https://user:{SECRET}@app.example.org")
    calls, post = recorder(err, err, err, err)
    with pytest.raises(WebhookError) as info:
        send_report(PAYLOAD, post=post, sleep=lambda s: None)
    assert len(calls) == 4
    assert SECRET not in str(info.value)


def test_refuses_to_send_without_https_or_a_real_secret(monkeypatch):
    calls, post = recorder(Response(200, {}))
    monkeypatch.setenv("MYVOW_WEBHOOK_BASE_URL", "http://app.example.org")
    with pytest.raises(WebhookError):
        send_report(PAYLOAD, post=post)
    monkeypatch.delenv("MYVOW_WEBHOOK_BASE_URL")
    with pytest.raises(WebhookError):
        send_report(PAYLOAD, post=post)
    monkeypatch.setenv("MYVOW_WEBHOOK_BASE_URL", "https://app.example.org")
    monkeypatch.setenv("AZURE_FUNCTION_WEBHOOK_SECRET", "Tiny-Secret-9")
    with pytest.raises(WebhookError) as info:
        send_report(PAYLOAD, post=post)
    assert "Tiny-Secret-9" not in str(info.value)
    assert calls == []


def test_no_default_host():
    assert "localhost" not in webhook_client.WEBHOOK_PATH
