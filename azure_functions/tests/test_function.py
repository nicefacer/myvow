"""
The Function end to end, with every external client faked.
"""
import logging
import os
from types import SimpleNamespace

import pytest

from sermon_ingestion.embedding_config import EMBEDDING_DIMENSIONS

from conftest import CHURCH, SECRET, SERMON
import sermon_ingestion as fn
from sermon_ingestion import storage, webhook_client
from sermon_ingestion.paths import BLOB_CREATED
from sermon_ingestion.redact import redact

OPENAI_KEY = "sk-proj-THISISASECRETOPENAIKEY0123456789"
SUBJECT = f"/blobServices/default/containers/sermons/blobs/churches/{CHURCH}/sermons/{SERMON}/sunday.mp3"


class Harness:
    """Records every report and stands in for storage, OpenAI and Postgres."""

    def __init__(self, monkeypatch, refuse=None, ready_status=200):
        self.reports = []
        self.saved = None
        self.downloaded = []
        self.refuse = refuse or {}
        self.ready_status = ready_status
        self.temp_paths = []

        def send_report(payload):
            self.reports.append(payload)
            status = self.refuse.get(payload["status"])
            if status:
                raise webhook_client.WebhookRefused(status, "refused")
            return webhook_client.WebhookResult(self.ready_status if payload["status"] == "READY" else 200, {})

        def download_audio(container, blob_name, destination):
            self.downloaded.append((container, blob_name))
            destination.write(b"ID3" + b"\x00" * 32)
            return "audio/mpeg"

        def transcribe(path):
            assert os.path.exists(path)
            return ("Marriage is a covenant. " * 10).strip(), 61

        def embed(texts):
            # The real width, so this fake cannot hide a mismatch the column
            # would reject.
            return [[0.0] * EMBEDDING_DIMENSIONS for _ in texts]

        def save(church_id, sermon_id, chunks):
            self.saved = (church_id, sermon_id, chunks)
            return len(chunks)

        real_mkstemp = fn.tempfile.mkstemp

        def mkstemp(*args, **kwargs):
            fd, path = real_mkstemp(*args, **kwargs)
            self.temp_paths.append(path)
            return fd, path

        monkeypatch.setattr(fn.tempfile, "mkstemp", mkstemp)
        monkeypatch.setattr(fn.webhook_client, "send_report", send_report)
        monkeypatch.setattr(fn.storage, "download_audio", download_audio)
        monkeypatch.setattr(fn.whisper_transcriber, "transcribe_audio", transcribe)
        monkeypatch.setattr(fn.embedder, "embed_texts", embed)
        monkeypatch.setattr(fn.db_client, "save_chunks", save)

    def statuses(self):
        return [r["status"] for r in self.reports]


def event(subject=SUBJECT, event_type=BLOB_CREATED):
    return SimpleNamespace(subject=subject, event_type=event_type)


def test_happy_path_reports_in_order_and_asks_for_ready_with_the_transcript(monkeypatch):
    h = Harness(monkeypatch)
    fn.main(event())
    assert h.statuses() == ["TRANSCRIBING", "CHUNKING", "EMBEDDING", "READY"]
    assert h.downloaded == [("sermons", f"churches/{CHURCH}/sermons/{SERMON}/sunday.mp3")]
    church, sermon, chunks = h.saved
    assert (church, sermon) == (CHURCH, SERMON)
    ready = h.reports[-1]
    assert ready["transcript"].startswith("Marriage is a covenant.")
    assert ready["durationSeconds"] == 61
    assert all(r["churchId"] == CHURCH and r["sermonId"] == SERMON for r in h.reports)
    # The temp file keeps the real extension (Whisper decodes by it) and is removed.
    assert h.temp_paths[0].endswith(".mp3")
    assert not os.path.exists(h.temp_paths[0])


def test_the_function_never_reports_ready_before_writing_passages(monkeypatch):
    h = Harness(monkeypatch)
    order = []
    original_save = fn.db_client.save_chunks
    monkeypatch.setattr(fn.db_client, "save_chunks", lambda *a: (order.append("save"), original_save(*a))[1])
    original_send = fn.webhook_client.send_report
    monkeypatch.setattr(
        fn.webhook_client, "send_report", lambda p: (order.append(p["status"]), original_send(p))[1]
    )
    fn.main(event())
    assert order.index("save") < order.index("READY")


def test_a_202_is_accepted_the_app_finishes_ready_itself(monkeypatch):
    h = Harness(monkeypatch, ready_status=202)
    fn.main(event())
    assert h.statuses()[-1] == "READY"


def test_a_refused_handshake_costs_nothing(monkeypatch):
    h = Harness(monkeypatch, refuse={"TRANSCRIBING": 409})
    fn.main(event())
    assert h.statuses() == ["TRANSCRIBING"]
    assert h.downloaded == []
    assert h.saved is None


def test_a_refusal_mid_run_stops_without_failing_or_raising(monkeypatch):
    h = Harness(monkeypatch, refuse={"EMBEDDING": 404})
    fn.main(event())
    assert h.statuses() == ["TRANSCRIBING", "CHUNKING", "EMBEDDING"]
    assert h.saved is None


def test_ignores_events_that_are_not_our_sermon_uploads(monkeypatch):
    h = Harness(monkeypatch)
    fn.main(event(subject=SUBJECT.replace("/sermons/blobs/", "/other/blobs/")))
    fn.main(event(event_type="Microsoft.Storage.BlobDeleted"))
    fn.main(event(subject=SUBJECT.replace("sunday.mp3", "../x.mp3")))
    assert h.reports == []


def test_a_rejected_object_is_reported_failed_and_not_retried(monkeypatch):
    h = Harness(monkeypatch)

    def too_big(container, blob_name, destination):
        raise storage.RejectedBlob("Object is 99999999 bytes; the limit is 26214400.")

    monkeypatch.setattr(fn.storage, "download_audio", too_big)
    fn.main(event())
    assert h.statuses() == ["TRANSCRIBING", "FAILED"]
    assert "RejectedBlob" in h.reports[-1]["error"]


def test_an_unexpected_error_is_reported_redacted_then_raised(monkeypatch, caplog):
    monkeypatch.setenv("OPENAI_API_KEY", OPENAI_KEY)
    h = Harness(monkeypatch)

    def boom(path):
        raise RuntimeError(f"Incorrect API key provided: {OPENAI_KEY} for Bearer {SECRET}")

    monkeypatch.setattr(fn.whisper_transcriber, "transcribe_audio", boom)
    caplog.set_level(logging.DEBUG)
    with pytest.raises(RuntimeError) as info:
        fn.main(event())
    assert h.statuses() == ["TRANSCRIBING", "FAILED"]
    failure = h.reports[-1]["error"]
    everything = failure + str(info.value) + caplog.text
    assert OPENAI_KEY not in everything
    assert SECRET not in everything
    assert "sk-proj" not in everything
    assert info.value.__cause__ is None


def test_storage_refuses_oversize_and_non_audio_objects():
    class Blob:
        def __init__(self, size, content_type):
            self.props = SimpleNamespace(
                size=size, etag='"e"', content_settings=SimpleNamespace(content_type=content_type)
            )
            self.downloaded = False

        def get_blob_properties(self):
            return self.props

        def download_blob(self, **kw):
            self.downloaded = True
            return SimpleNamespace(chunks=lambda: iter([b"x"]))

    for size, ctype in [(storage.MAX_BLOB_BYTES + 1, "audio/mpeg"), (0, "audio/mpeg"), (10, "text/html"), (10, None)]:
        blob = Blob(size, ctype)
        client = SimpleNamespace(get_blob_client=lambda container, blob, b=blob: b)
        with pytest.raises(storage.RejectedBlob):
            storage.download_audio("sermons", "k", open(os.devnull, "wb"), client_factory=lambda c=client: c)
        assert blob.downloaded is False


def test_storage_stops_a_body_that_outgrows_its_size():
    big = b"x" * (storage.MAX_BLOB_BYTES // 2 + 1)
    calls = {}

    class Blob:
        def get_blob_properties(self):
            return SimpleNamespace(size=100, etag='"e"', content_settings=SimpleNamespace(content_type="audio/mpeg"))

        def download_blob(self, **kw):
            calls.update(kw)
            return SimpleNamespace(chunks=lambda: iter([big, big, big]))

    client = SimpleNamespace(get_blob_client=lambda container, blob: Blob())
    with pytest.raises(storage.RejectedBlob):
        storage.download_audio("sermons", "k", open(os.devnull, "wb"), client_factory=lambda: client)
    # The download is pinned to the version whose size was checked.
    assert calls["etag"] == '"e"'


def test_storage_never_uses_the_functions_runtime_account(monkeypatch):
    monkeypatch.setenv("AzureWebJobsStorage", "DefaultEndpointsProtocol=https;AccountName=runtime;AccountKey=abc")
    with pytest.raises(RuntimeError):
        storage.service_client()
    monkeypatch.setenv("SERMON_STORAGE_ACCOUNT_URL", "http://insecure.example.org")
    with pytest.raises(RuntimeError):
        storage.service_client()


def test_redact_removes_the_credentials_clients_quote():
    samples = [
        "DefaultEndpointsProtocol=https;AccountName=a;AccountKey=c2VjcmV0a2V5;EndpointSuffix=core.windows.net",
        "https://a.blob.core.windows.net/c/b?sv=2025-01-05&se=2026&sp=r&sig=abcDEF%2B123",
        "connection to postgresql://ingest:hunter2hunter2@db.example.org failed",
        "host=db user=ingest password=hunter2hunter2",
        "Incorrect API key provided: sk-proj-abc***xyz",
        "Authorization: Bearer eyJhbGciOi.payload.sig",
    ]
    for s in samples:
        out = redact(s)
        for secret in ("c2VjcmV0a2V5", "abcDEF%2B123", "hunter2hunter2", "sk-proj-abc", "eyJhbGciOi"):
            assert secret not in out, (s, out)


def test_no_hardcoded_secrets_or_hosts_in_the_package():
    root = os.path.dirname(fn.__file__)
    for name in os.listdir(root):
        if not name.endswith(".py"):
            continue
        with open(os.path.join(root, name), encoding="utf-8") as f:
            text = f.read()
        assert "localhost:3000" not in text, name
        assert "AzureWebJobsStorage\")" not in text, name
        assert "AccountKey=" not in text or name == "redact.py", name
