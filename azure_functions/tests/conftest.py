"""
Makes the Function package importable and gives each test a clean
environment. No test reaches the network or a database: the storage, OpenAI,
HTTP and Postgres clients are all injected fakes.
"""
import os
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

ENV_VARS = (
    "MYVOW_WEBHOOK_BASE_URL",
    "AZURE_FUNCTION_WEBHOOK_SECRET",
    "SERMON_INGEST_DATABASE_URL",
    "SERMON_STORAGE_ACCOUNT_URL",
    "SERMON_STORAGE_CONNECTION_STRING",
    "SERMON_STORAGE_CONTAINER_NAME",
    "SERMON_STORAGE_MANAGED_IDENTITY_CLIENT_ID",
    "OPENAI_API_KEY",
    "AzureWebJobsStorage",
)

SECRET = "a-test-webhook-secret-that-is-long-enough-0123456789"
CHURCH = "aaaaaaaa-0000-4000-8000-000000000001"
OTHER_CHURCH = "cccccccc-0000-4000-8000-000000000003"
SERMON = "bbbbbbbb-0000-4000-8000-000000000002"


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    for name in ENV_VARS:
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("MYVOW_WEBHOOK_BASE_URL", "https://app.example.org")
    monkeypatch.setenv("AZURE_FUNCTION_WEBHOOK_SECRET", SECRET)
    monkeypatch.setenv("SERMON_STORAGE_CONTAINER_NAME", "sermons")
    yield
