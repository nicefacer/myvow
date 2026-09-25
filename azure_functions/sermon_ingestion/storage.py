"""
Reads the uploaded sermon audio.

Authentication, in order:
  1. Managed identity (SERMON_STORAGE_ACCOUNT_URL, and for a user-assigned
     identity SERMON_STORAGE_MANAGED_IDENTITY_CLIENT_ID). Preferred: the
     Function runs on Azure, so no secret is needed, and the role assignment
     can be Storage Blob Data Reader on the one container.
  2. SERMON_STORAGE_CONNECTION_STRING, for a deployment without an identity.

AzureWebJobsStorage is deliberately not used. It is the Functions runtime's
own storage account, which need not be (and should not be) the account the
sermons live in.

The object is checked before it is read: it must be within the size the
transcription service accepts and carry an audio type the app would have
stored. The app refuses anything else at upload; this is the Function not
trusting that.
"""
import os

from azure.storage.blob import BlobServiceClient

MAX_BLOB_BYTES = 25 * 1024 * 1024
ALLOWED_CONTENT_TYPES = {"audio/mpeg", "audio/mp4", "audio/wav", "audio/webm", "audio/ogg"}


class RejectedBlob(RuntimeError):
    """The object is not one this pipeline will process."""


def service_client() -> BlobServiceClient:
    account_url = os.environ.get("SERMON_STORAGE_ACCOUNT_URL") or ""
    if account_url:
        if not account_url.startswith("https://"):
            raise RuntimeError("SERMON_STORAGE_ACCOUNT_URL must be an https:// URL.")
        from azure.identity import ManagedIdentityCredential

        client_id = os.environ.get("SERMON_STORAGE_MANAGED_IDENTITY_CLIENT_ID") or None
        credential = ManagedIdentityCredential(client_id=client_id) if client_id else ManagedIdentityCredential()
        return BlobServiceClient(account_url=account_url, credential=credential)

    conn_str = os.environ.get("SERMON_STORAGE_CONNECTION_STRING") or ""
    if conn_str:
        return BlobServiceClient.from_connection_string(conn_str)
    raise RuntimeError("Set SERMON_STORAGE_ACCOUNT_URL (managed identity) or SERMON_STORAGE_CONNECTION_STRING.")


def download_audio(container: str, blob_name: str, destination, client_factory=service_client) -> str:
    """Streams the blob into an open binary file. Returns its content type."""
    blob = client_factory().get_blob_client(container=container, blob=blob_name)
    props = blob.get_blob_properties()
    size = int(props.size or 0)
    content_type = (props.content_settings.content_type or "").lower() if props.content_settings else ""
    if size <= 0 or size > MAX_BLOB_BYTES:
        raise RejectedBlob(f"Object is {size} bytes; the limit is {MAX_BLOB_BYTES}.")
    if content_type not in ALLOWED_CONTENT_TYPES:
        raise RejectedBlob("Object is not an accepted audio type.")

    # Pinned to the version just checked, so a replaced object cannot slip a
    # different body past the size check.
    downloader = blob.download_blob(etag=props.etag, match_condition=_if_match())
    written = 0
    for chunk in downloader.chunks():
        written += len(chunk)
        if written > MAX_BLOB_BYTES:
            raise RejectedBlob("Object grew past the size limit while downloading.")
        destination.write(chunk)
    return content_type


def _if_match():
    from azure.core import MatchConditions

    return MatchConditions.IfNotModified
