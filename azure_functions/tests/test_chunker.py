import json
import os

import pytest

from sermon_ingestion.chunker import chunk_transcript

FIXTURE = os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
    "__tests__",
    "fixtures",
    "sermon-chunking-cases.json",
)

with open(FIXTURE, encoding="utf-8") as f:
    CASES = json.load(f)["cases"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_matches_the_typescript_chunker(case):
    opts = case["opts"]
    got = chunk_transcript(
        case["text"],
        target_chars=opts.get("targetChars", 1000),
        overlap_chars=opts.get("overlapChars", 150),
    )
    assert got == case["expected"]


def test_every_passage_is_a_substring_of_the_normalised_transcript():
    text = " ".join(f"Sentence {i} about grace and truth." for i in range(200))
    chunks = chunk_transcript(text)
    assert len(chunks) > 1
    for c in chunks:
        assert c["content"] in text
