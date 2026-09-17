"""
Removes credentials from text before it is logged or reported.

Exception messages from the storage, OpenAI and database clients can quote a
connection string, an API key or a signed URL. Everything the Function logs
or sends to the webhook passes through here first.
"""
import os
import re

_SECRET_ENV = (
    "OPENAI_API_KEY",
    "AZURE_FUNCTION_WEBHOOK_SECRET",
    "SERMON_INGEST_DATABASE_URL",
    "SERMON_STORAGE_CONNECTION_STRING",
)

# (pattern, replacement). Group 1, where present, is kept.
_PATTERNS = [
    # OpenAI keys, including the provider's own partially masked echo.
    (re.compile(r"sk-[A-Za-z0-9_*\-]{6,}"), "[redacted]"),
    # Storage connection strings and shared keys.
    (re.compile(r"((?:AccountKey|SharedAccessSignature)=)[^;\s]+", re.IGNORECASE), r"\1[redacted]"),
    # SAS query parameters.
    (re.compile(r"([?&](?:sig|se|sp|sv|skoid|sktid|skt|ske|sks|skv)=)[^&\s]+", re.IGNORECASE), r"\1[redacted]"),
    # userinfo in any URL (postgres://user:password@host).
    (re.compile(r"([a-z][a-z0-9+.\-]*://)[^/\s@]+@", re.IGNORECASE), r"\1[redacted]@"),
    # password=... in a libpq keyword string.
    (re.compile(r"(password\s*=\s*)\S+", re.IGNORECASE), r"\1[redacted]"),
    (re.compile(r"(Bearer\s+)[A-Za-z0-9._~+/=\-]+", re.IGNORECASE), r"\1[redacted]"),
]

MAX_LENGTH = 1000


def redact(text) -> str:
    out = "" if text is None else str(text)
    for name in _SECRET_ENV:
        value = os.environ.get(name)
        if value and len(value) >= 8:
            out = out.replace(value, "[redacted]")
    for pattern, replacement in _PATTERNS:
        out = pattern.sub(replacement, out)
    return out[:MAX_LENGTH]


def describe_error(err: BaseException) -> str:
    """Class name plus redacted message: enough to act on, nothing to steal."""
    return redact(f"{type(err).__name__}: {err}")
