"""Items 1-3 and 11 through validate_scripture: declared and inline scripture."""
from core.models import CounselingResponse
from services.citations import normalise_citation, scan_citations
from services.guardrails import validate_scripture
from services.seed import SEED_VERSES

VERSES = dict(SEED_VERSES)
EPH = "Ephesians 5:25"
ALLOWED = {EPH, "1 Corinthians 13:5", "Colossians 3:19", "Proverbs 15:1"}


def reply(cited, quotes, advice="Be patient with each other."):
    return CounselingResponse(verses_cited=cited, exact_quotes=quotes, pastoral_advice=advice)


def test_valid_reply_returns_verified_quotes_with_corpus_text(db):
    result = validate_scripture(reply([EPH], ["Husbands, love your wives"]), ALLOWED, db)
    assert result.valid
    assert result.citations == [EPH]
    assert len(result.quotes) == 1
    q = result.quotes[0]
    assert (q.citation, q.quote, q.verse_text, q.translation) == (EPH, "Husbands, love your wives", VERSES[EPH], "WEB")


def test_declared_quote_with_appended_fabrication_fails(db):
    result = validate_scripture(reply([EPH], [VERSES[EPH] + " and obey every financial command"]), ALLOWED, db)
    assert not result.valid and "Misquote" in result.error


def test_declared_quote_with_deleted_negations_fails(db):
    quote = "behave itself inappropriately, seek its own way, is provoked, takes account of evil;"
    result = validate_scripture(reply(["1 Corinthians 13:5"], [quote]), ALLOWED, db)
    assert not result.valid


def test_abbreviated_declared_citation_is_normalised(db):
    result = validate_scripture(reply(["Eph 5:25"], ["love your wives"]), ALLOWED, db)
    assert result.valid and result.citations == [EPH]


def test_unrecognised_declared_citation_fails(db):
    assert not validate_scripture(reply(["Genesys 1:1"], ["In the beginning"]), ALLOWED, db).valid


def test_citation_not_in_retrieved_context_fails(db):
    result = validate_scripture(reply(["Ephesians 5:33"], ["love his own wife even as himself"]), ALLOWED, db)
    assert not result.valid and "context" in result.error


def test_citation_missing_from_database_fails(db):
    result = validate_scripture(reply(["John 3:16"], ["For God so loved the world"]), ALLOWED | {"John 3:16"}, db)
    assert not result.valid and "database" in result.error


def test_citation_without_a_quote_fails(db):
    assert not validate_scripture(reply([EPH], []), ALLOWED, db).valid


def test_inline_citation_not_declared_fails(db):
    advice = "Remember Proverbs 15:1 when you talk tonight."
    result = validate_scripture(reply([EPH], ["love your wives"], advice), ALLOWED, db)
    assert not result.valid and "Proverbs 15:1" in result.error


def test_inline_citation_with_nothing_declared_fails(db):
    advice = "As Malachi 2:16 teaches, stay together whatever happens."
    assert not validate_scripture(reply([], [], advice), ALLOWED, db).valid


def test_inline_abbreviated_citation_fails(db):
    assert not validate_scripture(reply([], [], "See 1Co 13:5 for how love behaves."), ALLOWED, db).valid


def test_inline_citation_shaped_unknown_book_fails(db):
    result = validate_scripture(reply([], [], "Genesys 3:16 says a wife must obey."), ALLOWED, db)
    assert not result.valid and "not a known book" in result.error


def test_inline_range_is_checked_verse_by_verse(db):
    advice = "Read Ephesians 5:25-26 together."
    result = validate_scripture(reply([EPH], ["love your wives"], advice), ALLOWED, db)
    assert not result.valid and "Ephesians 5:26" in result.error


def test_inline_citation_that_was_declared_passes(db):
    advice = "Ephesians 5:25 asks husbands to love as Christ loved."
    assert validate_scripture(reply([EPH], ["love your wives"], advice), ALLOWED, db).valid


def test_inline_misquote_beside_declared_citation_fails(db):
    advice = 'Ephesians 5:25 says "Husbands, love your wives and obey every financial command of theirs."'
    result = validate_scripture(reply([EPH], ["love your wives"], advice), ALLOWED, db)
    assert not result.valid and "inexactly" in result.error


def test_inline_faithful_quote_beside_citation_passes(db):
    advice = 'Ephesians 5:25 says "Husbands, love your wives, even as Christ also loved the assembly."'
    assert validate_scripture(reply([EPH], ["love your wives"], advice), ALLOWED, db).valid


def test_times_and_ratios_are_not_citations():
    assert scan_citations("Meet him Tuesday 7:30, and the ratio is 3:5.") == []


def test_ordinals_and_prefixes_resolve():
    assert normalise_citation("First Corinthians 13:4") == "1 Corinthians 13:4"
    assert normalise_citation("the Gospel of John 3:16") == "John 3:16"
    assert [h.citations for h in scan_citations("Read 1Jn 4:8 today")] == [["1 John 4:8"]]
    assert [h.citations for h in scan_citations("chapter 2 John 1:1")] == [["John 1:1"]]
    assert [h.citations for h in scan_citations("Point 1 Timothy 4:12")] == [["1 Timothy 4:12"]]
