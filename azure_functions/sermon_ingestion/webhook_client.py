"""
Reports progress to the app, signed.

The app's verifier is src/lib/webhooks/signed-request.ts. The signature is
HMAC-SHA256 over "v1:{timestamp}:{nonce}:" followed by the exact body bytes
sent, so the body is serialised once and those bytes are both signed and
posted. A fresh nonce per attempt: the app refuses a nonce it has seen, so a
retry must not reuse one.

Outcomes the caller acts on:
  accepted  2xx -- the app took the report (202: it will finish READY itself)
  refused   4xx -- the app will not take it; stop processing this sermon
  errors    5xx or no answer after retries -- raise, so the platform retries
"""
import hashlib
import hmac
import json
import os
import secrets
import time
from dataclasses import dataclass
from typing import Callable, Optional

import requests

from .redact import redact

WEBHOOK_PATH = "/api/webhooks/azure-functions/sermon-ingestion"
MIN_SECRET_LENGTH = 32
RETRY_DELAYS_SECONDS = (1, 3, 9)
TIMEOUT_SECONDS = 30


class WebhookError(RuntimeError):
    """The app could not be reached or failed; safe to retry later."""


class WebhookRefused(RuntimeError):
    """The app refused the report; retrying the same report will not help."""

    def __init__(self, status: int, reason: str):
        super().__init__(f"Webhook refused with HTTP {status}: {reason}")
        self.status = status
        self.reason = reason


@dataclass(frozen=True)
class WebhookResult:
    status: int
    body: dict


def sign(secret: str, timestamp: int, nonce: str, body: bytes) -> str:
    mac = hmac.new(secret.encode("utf-8"), digestmod=hashlib.sha256)
    mac.update(f"v1:{timestamp}:{nonce}:".encode("ascii"))
    mac.update(body)
    return "v1=" + mac.hexdigest()


def _config():
    base = (os.environ.get("MYVOW_WEBHOOK_BASE_URL") or "").rstrip("/")
    secret = os.environ.get("AZURE_FUNCTION_WEBHOOK_SECRET") or ""
    if not base.startswith("https://"):
        # A report carries a transcript; it never travels in the clear, and
        # there is no default host to fall back to.
        raise WebhookError("MYVOW_WEBHOOK_BASE_URL must be set to an https:// URL.")
    if len(secret) < MIN_SECRET_LENGTH:
        raise WebhookError("AZURE_FUNCTION_WEBHOOK_SECRET is unset or shorter than 32 characters.")
    return base + WEBHOOK_PATH, secret


def send_report(
    payload: dict,
    post: Callable = requests.post,
    sleep: Callable[[float], None] = time.sleep,
    clock: Callable[[], float] = time.time,
) -> WebhookResult:
    url, secret = _config()
    body = json.dumps(payload, separators=(",", ":"), ensure_ascii=True).encode("utf-8")

    last_error: Optional[str] = None
    for delay in (0,) + RETRY_DELAYS_SECONDS:
        if delay:
            sleep(delay)
        timestamp = int(clock())
        nonce = secrets.token_urlsafe(24)
        headers = {
            "Content-Type": "application/json",
            "X-MyVow-Timestamp": str(timestamp),
            "X-MyVow-Nonce": nonce,
            "X-MyVow-Signature": sign(secret, timestamp, nonce, body),
        }
        try:
            # No redirects: a redirect would resend the transcript to wherever
            # the response pointed.
            res = post(url, data=body, headers=headers, timeout=TIMEOUT_SECONDS, allow_redirects=False)
        except requests.RequestException as err:
            last_error = redact(f"{type(err).__name__}: {err}")
            continue

        try:
            parsed = res.json()
            if not isinstance(parsed, dict):
                parsed = {}
        except ValueError:
            parsed = {}

        if 200 <= res.status_code < 300:
            return WebhookResult(res.status_code, parsed)
        if 400 <= res.status_code < 500:
            reason = redact(parsed.get("reason") or parsed.get("error") or "")
            raise WebhookRefused(res.status_code, reason)
        last_error = f"HTTP {res.status_code}"

    raise WebhookError(f"Webhook failed after {len(RETRY_DELAYS_SECONDS) + 1} attempts: {last_error}")
