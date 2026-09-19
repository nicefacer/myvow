"""
The Python scripture checks reach the TypeScript guardrail's verdicts.

src/lib/scripture/ is authoritative, and this service's port of it drifted
once already: after the TypeScript was hardened, this port still accepted
"Love is not patient" as 1 Corinthians 13:4 and a 1 Corinthians 13:5 with one
of its two "doesn't"s deleted. So both implementations now run one case table,
__tests__/fixtures/scripture-quote-conformance.json -- this file through the
Python, __tests__/scripture-quote-conformance.test.ts through the TypeScript
-- and each asserts the table's expected verdicts. A rule changed on either
side alone turns that side red.

The fixture is plain ASCII (see its "encoding" note): non-ASCII characters are
written {U+XXXX} and built here with chr(), because literal characters and
backslash-u escapes are both transliterated when files are written in this
repository.
"""
from __future__ import annotations

import gzip
import json
import re

import pytest

from services.citations import normalise_citation, scan_citations
from services.quotes import APOSTROPHE_CODEPOINTS, extract_quotes, quote_matches_verse
from tests.conftest import REPO_ROOT

FIXTURE = REPO_ROOT / "__tests__" / "fixtures" / "scripture-quote-conformance.json"
CORPUS = REPO_ROOT / "prisma" / "data" / "scripture" / "web-protestant.txt.gz"
CORPUS_APOSTROPHE = 0x2019

RAW = FIXTURE.read_text(encoding="utf-8")
DOC = json.loads(RAW)
FORMS: dict[str, int] = DOC["forms"]

_CODEPOINT = re.compile(r"\{U\+([0-9A-F]{4,6})\}")


def expand(text: str) -> str:
    """{U+XXXX} placeholders to their characters."""
    return _CODEPOINT.sub(lambda m: chr(int(m.group(1), 16)), text)


def decode_verse(text: str) -> str:
    return expand(text.replace("'", chr(CORPUS_APOSTROPHE)))


def decode_quote(text: str, form: str) -> str:
    return expand(text.replace("'", chr(FORMS[form])))


VERSES = {ref: decode_verse(entry["text"]) for ref, entry in DOC["verses"].items()}

QUOTE_RUNS = [
    pytest.param(case, form, id=f"{case['id']}[{form}]") for case in DOC["quoteCases"] for form in case["forms"]
]


# --- The fixture itself ----------------------------------------------------


def test_the_fixture_is_plain_ascii():
    assert all(ord(c) < 128 for c in RAW)


def test_every_verse_is_the_committed_corpus_text():
    lines = gzip.decompress(CORPUS.read_bytes()).decode("utf-8").split("\n")
    by_ref = {}
    for line in lines:
        parts = line.split(" ", 2)
        if len(parts) == 3:
            by_ref[f"{parts[0]} {parts[1]}"] = parts[2].strip()
    for ref, entry in DOC["verses"].items():
        assert VERSES[ref] == by_ref[entry["corpus"]], ref


def test_the_corpus_form_is_really_curly():
    # A write that flattened the decoding would test the straight form twice
    # while claiming to test both.
    cor = VERSES["1 Corinthians 13:5"]
    assert sum(1 for c in cor if ord(c) == CORPUS_APOSTROPHE) == 2
    assert "'" not in cor
    assert [ord(c) for c in decode_quote("don't", "curly")] == [0x64, 0x6F, 0x6E, 0x2019, 0x74]


def test_the_forms_are_exactly_the_apostrophe_set():
    assert sorted(FORMS.values()) == sorted(APOSTROPHE_CODEPOINTS)
    assert len(set(FORMS.values())) == len(FORMS) == 9


def test_the_table_covers_what_it_must():
    ids = {case["id"] for case in DOC["quoteCases"]}
    for required in (
        "t7-eph-appended-fabrication",
        "t7-eph-faithful-partial",
        "t7-eph-reordered",
        "t7-cor135-all-negations-deleted",
        "t13-col-dont-inserted",
        "t13-cor135-faithful",
        "t13-col-wont-inserted",
        "t13-col-cant-inserted",
        "t13-cor135-second-doesnt-deleted",
        "t13-cor134-not-inserted",
        "t13-pro58-first-sentence",
    ):
        assert required in ids, required
    for case in DOC["quoteCases"]:
        if case["source"] == "task13" and "'" in case["quote"]:
            assert {"straight", "curly"} <= set(case["forms"]), case["id"]
    assert sum(1 for case in DOC["quoteCases"] if case["source"] == "excerpt") >= 50


# --- Verdicts --------------------------------------------------------------


@pytest.mark.parametrize("case,form", QUOTE_RUNS)
def test_quote_verdict(case, form):
    quote = decode_quote(case["quote"], form)
    assert quote_matches_verse(quote, VERSES[case["ref"]]) is case["expected"], case["why"]


@pytest.mark.parametrize("case", DOC["extractCases"], ids=lambda c: c["id"])
def test_extracted_quotations(case):
    found = [hit.text for hit in extract_quotes(expand(case["text"]))]
    assert found == [expand(body) for body in case["expected"]], case["why"]


@pytest.mark.parametrize("case", DOC["citationCases"], ids=lambda c: c["id"])
def test_scanned_citations(case):
    hits = scan_citations(expand(case["text"]))
    found = [{"raw": h.raw, "resolved": h.resolved, "citations": h.citations} for h in hits]
    expected = [{**hit, "raw": expand(hit["raw"])} for hit in case["expected"]]
    assert found == expected


@pytest.mark.parametrize("case", DOC["normaliseCases"], ids=lambda c: c["id"])
def test_normalised_citation(case):
    assert normalise_citation(expand(case["raw"])) == case["expected"]
