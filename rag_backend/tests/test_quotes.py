"""Item 1 and 2: a quote must be a faithful excerpt, and negations must survive."""
from services.quotes import extract_quotes, quote_matches_verse, sentence_range
from services.seed import RSQUO, SEED_VERSES

VERSES = dict(SEED_VERSES)
EPH_5_25 = VERSES["Ephesians 5:25"]
COR_13_5 = VERSES["1 Corinthians 13:5"]
COL_3_13 = VERSES["Colossians 3:13"]


def test_appended_fabrication_fails():
    assert not quote_matches_verse(EPH_5_25 + " and obey every financial command", EPH_5_25)


def test_faithful_partial_passes():
    assert quote_matches_verse("Husbands, love your wives, even as Christ also loved the assembly", EPH_5_25)


def test_reordered_words_fail():
    assert not quote_matches_verse("Christ also loved the assembly, husbands, love your wives even as", EPH_5_25)


def test_whole_verse_passes():
    assert quote_matches_verse(EPH_5_25, EPH_5_25)


def test_deleted_negations_fail():
    stripped = "behave itself inappropriately, seek its own way, is provoked, takes account of evil;"
    assert not quote_matches_verse(stripped, COR_13_5)


def test_single_deleted_negation_fails():
    assert not quote_matches_verse(
        f"doesn{RSQUO}t behave itself inappropriately, doesn{RSQUO}t seek its own way, is provoked, takes no account of evil",
        COR_13_5,
    )


def test_faithful_quote_of_negated_verse_passes_with_either_apostrophe():
    assert quote_matches_verse(COR_13_5, COR_13_5)
    assert quote_matches_verse(COR_13_5.replace(RSQUO, "'"), COR_13_5)


def test_partial_quote_is_not_blamed_for_negation_outside_its_span():
    assert quote_matches_verse("is not provoked, takes no account of evil", COR_13_5)


def test_inserted_straight_apostrophe_negation_fails_in_a_long_verse():
    # Two inserted tokens in a 26-token verse would clear the 0.9 overlap bar;
    # only the negation rule stops it.
    altered = COL_3_13.replace("and forgiving", "and don't forgiving")
    assert not quote_matches_verse(altered, COL_3_13)


def test_inserted_word_negation_fails():
    assert not quote_matches_verse("Husbands, never love your wives, even as Christ also loved the assembly", EPH_5_25)


def test_short_quote_must_be_contiguous():
    assert quote_matches_verse("love your wives", EPH_5_25)
    assert not quote_matches_verse("husbands loved her", EPH_5_25)


def test_empty_quote_fails():
    assert not quote_matches_verse("", EPH_5_25)
    assert not quote_matches_verse("   ", EPH_5_25)


def test_extract_quotes_finds_double_and_guarded_single_quotes():
    text = "It says \"love your wives\" and 'bear with one another' but Christ's love stands."
    assert [hit.text for hit in extract_quotes(text)] == ["love your wives", "bear with one another"]


def test_extract_quotes_reports_where_each_quotation_ends():
    text = 'He said "love your wives" once.'
    (hit,) = extract_quotes(text)
    assert text[hit.start : hit.end] == '"love your wives"'


def test_a_wall_of_text_is_refused_without_aligning_it():
    # Far longer than the verse, so the 0.9 bar is out of reach; the port
    # decides it before building the alignment table.
    assert not quote_matches_verse("love your wives " * 2000, EPH_5_25)


def test_sentence_range():
    text = "First one. Second one here. Third."
    start, end = sentence_range(text, text.index("Second"))
    assert text[start:end].strip() == "Second one here."


def test_the_apostrophe_set_is_really_nine_code_points():
    # Built with chr() because literal and escaped characters are both
    # flattened to U+0027 when files are written in this repository; a
    # flattened set would collapse and still look right in an editor.
    from services.quotes import APOSTROPHE_CODEPOINTS, APOSTROPHES

    assert len(APOSTROPHES) == len(APOSTROPHE_CODEPOINTS) == 9
    assert sorted(ord(c) for c in APOSTROPHES) == sorted(APOSTROPHE_CODEPOINTS)
    assert {0x0027, 0x2019, 0x02BC, 0xFF07} <= set(APOSTROPHE_CODEPOINTS)
