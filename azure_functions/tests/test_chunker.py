"""
The Python port cuts passages exactly as the app's chunker does.

The fixture is generated from src/lib/sermons/chunking.ts by
scripts/generate-sermon-chunking-fixture.ts and asserted on both sides; see
__tests__/sermon-chunking-conformance.test.ts. The invariant tests below
repeat the few properties the rest of the subsystem depends on, so a drift
that the fixture happens not to cover still fails here.
"""
import json
import os
import re

import pytest

from sermon_ingestion.embedding_config import EMBEDDING_MAX_CHARS
from sermon_ingestion.chunker import (
    CHUNK_MAX_CHARS,
    CHUNK_OVERLAP_CHARS,
    CHUNK_TARGET_CHARS,
    chunk_transcript,
)

FIXTURE = os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
    "__tests__",
    "fixtures",
    "sermon-chunking-cases.json",
)

with open(FIXTURE, encoding="utf-8") as f:
    CASES = json.load(f)["cases"]

_BODIES = (
    "The husband is called to love his wife as Christ loved the church and gave himself up for her",
    "Ephesians five twenty five does not describe a feeling but a surrender of self",
    "Peter tells husbands to live with their wives in an understanding way",
    "Consider what that sacrifice cost and what it asks of you this week at home",
)


def sermon(n):
    """Well-punctuated sermon prose, n sentences long."""
    return " ".join("%s %d." % (_BODIES[i % len(_BODIES)], i) for i in range(n))


def normalise(text):
    """The whitespace normalisation the scripture scan also performs."""
    return re.sub(r"\s+", " ", text).strip()


def locate(text, chunks):
    """Where each passage sits in the normalised transcript, in order."""
    norm = normalise(text)
    spans = []
    frm = 0
    for c in chunks:
        at = norm.find(c["content"], frm)
        assert at >= 0, "passage %d is not a substring" % c["ordinal"]
        spans.append((at, at + len(c["content"])))
        frm = at + 1
    return spans


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_matches_the_typescript_chunker(case):
    opts = case["opts"]
    got = chunk_transcript(
        case["text"],
        target_chars=opts.get("targetChars"),
        overlap_chars=opts.get("overlapChars"),
        max_chars=opts.get("maxChars"),
    )
    assert got == case["expected"]


def test_fixture_covers_the_cases_that_differ_between_languages():
    texts = "".join(c["text"] for c in CASES)
    # U+00A0, U+FEFF are whitespace to JavaScript; U+0085, U+001C are not.
    for code in (0xA0, 0xFEFF, 0x85, 0x1C):
        assert chr(code) in texts, "fixture lost U+%04X" % code
    assert len(CASES) >= 8


# The invariant the scripture scan depends on: planChunkFindings locates each
# stored passage inside the normalised transcript to map findings across
# passage boundaries. A passage that is not an exact substring cannot be
# located, and the scan degrades to judging each passage alone.
def test_every_passage_is_a_substring_of_the_normalised_transcript():
    text = "First point.\n\n%s\r\n\r\nSecond point. %s" % (sermon(200), sermon(200))
    norm = normalise(text)
    chunks = chunk_transcript(text)
    assert len(chunks) > 1
    for c in chunks:
        assert c["content"] in norm


def test_covers_the_whole_transcript_with_no_gap():
    text = sermon(400)
    spans = locate(text, chunk_transcript(text))
    assert spans[0][0] == 0
    assert spans[-1][1] == len(normalise(text))
    for (_, end), (nxt, _) in zip(spans, spans[1:]):
        assert nxt <= end


def test_passages_are_located_in_increasing_order():
    text = sermon(400)
    spans = locate(text, chunk_transcript(text))
    for (a, _), (b, _) in zip(spans, spans[1:]):
        assert b > a


# The embedding server truncates silently (truncate: true), so a passage past
# the model's window keeps its tail in the database and loses it from the
# vector. Nothing would surface that.
def test_no_passage_exceeds_the_embedding_ceiling():
    for text in (sermon(400), "word " * 2000, "covenant" * 500):
        for c in chunk_transcript(text):
            assert len(c["content"]) <= CHUNK_MAX_CHARS


def test_ends_passages_at_sentence_boundaries():
    for c in chunk_transcript(sermon(400)):
        assert re.search(r'[.!?]["\')\]]?$', c["content"]), c["content"][-40:]


def test_does_not_cut_at_an_abbreviation():
    text = "%s Dr. Lloyd Jones and Mr. Spurgeon read vv. 25 to 33 this way. %s" % (
        sermon(40),
        sermon(40),
    )
    for c in chunk_transcript(text, target_chars=300, overlap_chars=80):
        assert not re.search(r"\b(Dr|Mr|Mrs|vv|cf)\.$", c["content"])


def test_tuning_constants_are_coherent():
    assert 0 < CHUNK_OVERLAP_CHARS < CHUNK_TARGET_CHARS <= CHUNK_MAX_CHARS
    # The ceiling is a retrieval choice, but it must never exceed what the
    # embedder takes in one piece, or the server clips and says nothing.
    assert CHUNK_MAX_CHARS <= EMBEDDING_MAX_CHARS
    # The recommended band is 500-800 tokens; roughly 3 chars per token.
    assert 500 <= CHUNK_TARGET_CHARS / 3.0 <= 1000
