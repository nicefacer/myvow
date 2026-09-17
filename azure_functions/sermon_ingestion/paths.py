"""
Which church and sermon a storage event is about.

The event subject is the only input the Function acts on, so it is parsed
strictly, by position, against the one layout the app writes
(src/lib/storage/blob.ts objectKeyFor):

    /blobServices/default/containers/{container}/blobs/churches/{church}/sermons/{sermon}/{file}

Searching the path for the words "churches" and "sermons" (as the first
version did) picks the wrong segment when the container itself is named
"churches" or "sermons", and would accept extra segments or "..". Anything
that is not exactly this shape, in the configured container, is ignored.
"""
import re
from dataclasses import dataclass
from typing import Optional

UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
FILENAME = r"[A-Za-z0-9_-][A-Za-z0-9._-]{0,199}"

SUBJECT = re.compile(
    r"^/blobServices/default/containers/(?P<container>[a-z0-9-]{3,63})"
    rf"/blobs/churches/(?P<church>{UUID})/sermons/(?P<sermon>{UUID})/(?P<file>{FILENAME})$"
)

BLOB_CREATED = "Microsoft.Storage.BlobCreated"


@dataclass(frozen=True)
class SermonBlob:
    container: str
    church_id: str
    sermon_id: str
    filename: str

    @property
    def blob_name(self) -> str:
        return f"churches/{self.church_id}/sermons/{self.sermon_id}/{self.filename}"

    @property
    def extension(self) -> str:
        dot = self.filename.rfind(".")
        return self.filename[dot:].lower() if dot > 0 else ""


def parse_subject(subject: str, event_type: str, expected_container: str) -> Optional[SermonBlob]:
    if event_type != BLOB_CREATED:
        return None
    m = SUBJECT.match(subject or "")
    if not m or ".." in m.group("file"):
        return None
    if not expected_container or m.group("container") != expected_container:
        return None
    return SermonBlob(
        container=m.group("container"),
        church_id=m.group("church"),
        sermon_id=m.group("sermon"),
        filename=m.group("file"),
    )
