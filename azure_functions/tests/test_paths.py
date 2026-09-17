from conftest import CHURCH, OTHER_CHURCH, SERMON
from sermon_ingestion.paths import BLOB_CREATED, parse_subject

PREFIX = "/blobServices/default/containers"


def subject(container="sermons", rest=None):
    rest = rest if rest is not None else f"churches/{CHURCH}/sermons/{SERMON}/sunday.mp3"
    return f"{PREFIX}/{container}/blobs/{rest}"


def test_parses_the_layout_the_app_writes():
    blob = parse_subject(subject(), BLOB_CREATED, "sermons")
    assert blob is not None
    assert (blob.church_id, blob.sermon_id, blob.filename) == (CHURCH, SERMON, "sunday.mp3")
    assert blob.blob_name == f"churches/{CHURCH}/sermons/{SERMON}/sunday.mp3"
    assert blob.extension == ".mp3"


def test_container_named_like_a_path_segment_is_not_confused():
    # The first version searched for the word "churches" and found the container.
    for name in ("churches", "sermons"):
        blob = parse_subject(subject(container=name), BLOB_CREATED, name)
        assert blob is not None
        assert blob.church_id == CHURCH


def test_ignores_other_containers_and_event_types():
    assert parse_subject(subject(container="other"), BLOB_CREATED, "sermons") is None
    assert parse_subject(subject(), "Microsoft.Storage.BlobDeleted", "sermons") is None
    assert parse_subject(subject(), BLOB_CREATED, "") is None


def test_refuses_traversal_and_extra_segments():
    bad = [
        f"churches/{CHURCH}/sermons/{SERMON}/../x.mp3",
        f"churches/{CHURCH}/sermons/{SERMON}/a/b.mp3",
        f"churches/{CHURCH}/../{OTHER_CHURCH}/sermons/{SERMON}/a.mp3",
        f"churches/{CHURCH}/sermons/{SERMON}/a..mp3",
        f"churches/{CHURCH}/sermons/{SERMON}/.hidden",
        f"churches/{CHURCH}/sermons/{SERMON}/a%2Fb.mp3",
        f"x/churches/{CHURCH}/sermons/{SERMON}/a.mp3",
        f"churches/not-a-uuid/sermons/{SERMON}/a.mp3",
        f"churches/{CHURCH.upper()}/sermons/{SERMON}/a.mp3",
        f"sermons/{CHURCH}/{SERMON}/a.mp3",
        "",
    ]
    for rest in bad:
        assert parse_subject(subject(rest=rest), BLOB_CREATED, "sermons") is None, rest
    assert parse_subject(None, BLOB_CREATED, "sermons") is None
