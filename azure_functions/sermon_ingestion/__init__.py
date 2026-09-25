"""
Event Grid trigger: a sermon's audio was uploaded.

Transcribes, chunks and embeds it, writes the passages, and asks the app to
mark it READY. The app decides READY -- only after its own scripture scan has
checked every passage (src/lib/sermons/azure-pipeline.ts) -- so nothing this
Function writes is searchable until then.

Runs only for sermons the app has assigned to this pipeline
(SERMON_AUDIO_PIPELINE=azure-functions). The first report, TRANSCRIBING, is
the handshake: if the app refuses it (wrong pipeline, unknown sermon, another
church, taken down), nothing is transcribed and nothing is paid for.

Failure handling:
  - the app refuses a report      -> stop; retrying the same event cannot help
  - the object is not acceptable  -> report FAILED and stop
  - anything else                 -> report FAILED, then re-raise so Event
                                     Grid redelivers; the redelivery restarts
                                     from TRANSCRIBING, which the app allows
                                     only from FAILED
Nothing logged or reported carries a credential (redact.py).
"""
import logging
import os
import tempfile

import azure.functions as func

from . import chunker, db_client, embedder, storage, webhook_client, whisper_transcriber
from .paths import parse_subject
from .redact import describe_error

log = logging.getLogger("sermon_ingestion")

MAX_TRANSCRIPT_CHARS = 500_000


def _report(blob, status, **extra):
    payload = {"churchId": blob.church_id, "sermonId": blob.sermon_id, "status": status}
    payload.update(extra)
    return webhook_client.send_report(payload)


def _report_failure(blob, err):
    try:
        _report(blob, "FAILED", error=describe_error(err))
    except Exception as report_err:  # noqa: BLE001 -- the original error is what matters
        log.error("Could not report failure for sermon %s: %s", blob.sermon_id, describe_error(report_err))


def main(event: func.EventGridEvent):
    blob = parse_subject(
        event.subject,
        event.event_type,
        os.environ.get("SERMON_STORAGE_CONTAINER_NAME") or "",
    )
    if blob is None:
        # Not a sermon upload in our container. Logged without the subject's
        # contents beyond its length: it is caller-controlled text.
        log.warning("Ignoring event of type %s (subject length %d).", event.event_type, len(event.subject or ""))
        return
    process(blob)


def process(blob):
    try:
        _report(blob, "TRANSCRIBING")
    except webhook_client.WebhookRefused as refused:
        log.info("App refused sermon %s (HTTP %d); not processing.", blob.sermon_id, refused.status)
        return

    fd, temp_path = tempfile.mkstemp(suffix=blob.extension or ".bin")
    try:
        try:
            with os.fdopen(fd, "wb") as f:
                storage.download_audio(blob.container, blob.blob_name, f)

            log.info("Transcribing sermon %s.", blob.sermon_id)
            transcript, duration = whisper_transcriber.transcribe_audio(temp_path)
            if len(transcript) > MAX_TRANSCRIPT_CHARS:
                raise storage.RejectedBlob("Transcript is longer than the app accepts.")
            _report(blob, "CHUNKING")

            chunks = chunker.chunk_transcript(transcript)
            if not chunks:
                raise storage.RejectedBlob("Transcript produced no passages.")
            _report(blob, "EMBEDDING")

            vectors = embedder.embed_texts([c["content"] for c in chunks])
            if len(vectors) != len(chunks):
                raise RuntimeError(f"Got {len(vectors)} embeddings for {len(chunks)} passages.")
            for c, v in zip(chunks, vectors):
                c["embedding"] = v

            saved = db_client.save_chunks(blob.church_id, blob.sermon_id, chunks)
            log.info("Saved %d passages for sermon %s.", saved, blob.sermon_id)

            result = _report(blob, "READY", transcript=transcript, durationSeconds=duration)
            if result.status == 202:
                log.info("Sermon %s awaits the app's scripture check.", blob.sermon_id)
            else:
                log.info("Sermon %s is READY.", blob.sermon_id)
        except webhook_client.WebhookRefused as refused:
            # Taken down, reassigned or superseded mid-run. Its passages, if
            # written, are removed by the app; nothing to retry.
            log.info("App refused sermon %s mid-run (HTTP %d).", blob.sermon_id, refused.status)
        except (storage.RejectedBlob, db_client.OwnershipError) as rejected:
            log.warning("Sermon %s not processed: %s", blob.sermon_id, describe_error(rejected))
            _report_failure(blob, rejected)
        except Exception as err:  # noqa: BLE001 -- reported, then re-raised for redelivery
            log.error("Sermon %s failed: %s", blob.sermon_id, describe_error(err))
            _report_failure(blob, err)
            raise RuntimeError(f"Sermon {blob.sermon_id} failed; see the log line above.") from None
    finally:
        try:
            os.remove(temp_path)
        except OSError:
            pass
