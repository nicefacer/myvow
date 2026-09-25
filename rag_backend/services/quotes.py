"""
Judging quoted words against the verse they claim to come from.

A port of src/lib/scripture/quotes.ts, which is the authoritative version.
It must reach the same verdict as quoteMatchesVerse on every input, and a
shared case table (__tests__/fixtures/scripture-quote-conformance.json) is run
through both -- by Jest against the TypeScript and by pytest against this
file -- so the two cannot drift apart unnoticed again. They did once: this
port kept count-blind negation checks and three apostrophe forms after the
TypeScript was hardened.

Rules, all of which must hold:

  1. order-aware overlap (longest common subsequence) of at least 0.9 of the
     quote's words -- so appended fabrication and reordering both fail, while
     a faithful partial quote passes;
  2. every negation in the quote lines up with one in the verse, judged by
     position: a verse that already says "is not proud" is no licence for a
     second "not" elsewhere;
  3. every negation in the stretch of verse the quote covers lines up with
     one in the quote, judged by position: 1 Corinthians 13:5 says "doesn't"
     twice, and dropping one of the two must fail;
  4. a quote too short to have much order must appear as a contiguous run;
  and a quote that is a word-for-word run of the verse is faithful by
  construction and accepted outright.

Apostrophes of every form are one character to all of these rules.

Every non-ASCII character is built at runtime from its code point: literal
typographic characters and backslash-u escapes are both transliterated when
files are written in this repository, which is how the original asymmetry
between straight and curly apostrophes arose.

Pure: no database, no network, no clock.
"""
from __future__ import annotations

import re
from typing import NamedTuple

MATCH_THRESHOLD = 0.9
MIN_CONTIGUOUS_TOKENS = 4

# Code points people and models use as an apostrophe, the same set as
# APOSTROPHE_CODEPOINTS in quotes.ts. Phone keyboards type U+0027 or U+2019
# depending on a setting; models emit either; some layouts produce the grave
# accent, acute accent or modifier letter; CJK input produces the fullwidth
# form. All of them must tokenise identically, or "don't" typed one way is
# the negation "dont" and typed another way is the two harmless tokens
# "don" and "t".
APOSTROPHE_CODEPOINTS: tuple[int, ...] = (
    0x0027,  # apostrophe (straight)
    0x0060,  # grave accent, typed as an apostrophe on some layouts
    0x00B4,  # acute accent, likewise
    0x02BC,  # modifier letter apostrophe
    0x2018,  # left single quotation mark
    0x2019,  # right single quotation mark (the corpus apostrophe)
    0x201B,  # single high-reversed-9 quotation mark
    0x2032,  # prime, substituted by some autocorrect
    0xFF07,  # fullwidth apostrophe
)
APOSTROPHES: frozenset[str] = frozenset(chr(code) for code in APOSTROPHE_CODEPOINTS)


def normalise_apostrophes(text: str) -> str:
    """Every apostrophe-like character written as U+0027, for verbatim comparisons."""
    return "".join("'" if c in APOSTROPHES else c for c in text)


# Negation words, as tokens() spells them (apostrophes removed). The same list
# as NEGATORS in quotes.ts: every negated contraction in the WEB corpus, the
# pronoun negators, and the remaining negated contractions a member or model
# might type. Inserting any of them reverses a verse just as "not" does.
NEGATORS = frozenset(
    {
        "not", "no", "never", "nor", "neither", "cannot", "none", "without",
        "nothing", "nobody", "nowhere",
        "dont", "doesnt", "didnt", "isnt", "arent", "wasnt", "werent",
        "wont", "cant", "couldnt", "shouldnt", "wouldnt", "hasnt", "havent", "hadnt",
        "aint", "mustnt", "neednt", "shant", "mightnt", "oughtnt",
    }
)

_WORD_CHARS = frozenset("abcdefghijklmnopqrstuvwxyz0123456789")


def is_negator(token: str) -> bool:
    """True when the token reverses meaning."""
    return token in NEGATORS


def tokens(text: str) -> list[str]:
    """
    Lowercased word tokens.

    Every apostrophe form is dropped, so "don't" is the single token "dont"
    however it was typed. Every other character that does not lowercase to an
    ASCII letter or digit -- double quotes of every form included -- is a word
    break. Each character is lowercased on its own, exactly as tokenSpans()
    in quotes.ts does, so the two tokenisers agree character for character.
    """
    out: list[str] = []
    current: list[str] = []
    for c in text:
        if c in APOSTROPHES:
            continue
        lower = c.lower()
        if lower and all(ch in _WORD_CHARS for ch in lower):
            current.append(lower)
        elif current:
            out.append("".join(current))
            current = []
    if current:
        out.append("".join(current))
    return out


def _lcs_pairs(a: list[str], b: list[str]) -> list[tuple[int, int]]:
    """
    Longest common subsequence as matched (quote, verse) index pairs.

    The traceback breaks ties exactly as lcsPairs() in quotes.ts does. That is
    not cosmetic: the negation checks judge by position, so a different but
    equally long alignment could reach a different verdict.
    """
    n, m = len(a), len(b)
    dp = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        ai = a[i - 1]
        row, prev = dp[i], dp[i - 1]
        for j in range(1, m + 1):
            row[j] = prev[j - 1] + 1 if ai == b[j - 1] else max(prev[j], row[j - 1])
    pairs: list[tuple[int, int]] = []
    i, j = n, m
    while i > 0 and j > 0:
        if a[i - 1] == b[j - 1]:
            pairs.append((i - 1, j - 1))
            i -= 1
            j -= 1
        elif dp[i - 1][j] >= dp[i][j - 1]:
            i -= 1
        else:
            j -= 1
    pairs.reverse()
    return pairs


def _contains_run(haystack: list[str], needle: list[str]) -> bool:
    """True when `needle` appears as a contiguous run inside `haystack`."""
    if not needle or len(needle) > len(haystack):
        return False
    width = len(needle)
    return any(haystack[i : i + width] == needle for i in range(len(haystack) - width + 1))


def quote_matches_verse(quote: str, verse: str) -> bool:
    q = tokens(quote)
    v = tokens(verse)
    if not q or not v:
        return False

    # An inserted negation flips the meaning while sharing almost every word.
    verse_words = set(v)
    if any(t in NEGATORS and t not in verse_words for t in q):
        return False

    if len(q) < MIN_CONTIGUOUS_TOKENS:
        return _contains_run(v, q)

    # A verbatim run of the verse is faithful by construction: nothing inside
    # it was added or removed. Deciding it here also spares it the alignment
    # below, which can spread a faithful quote across a repeated word ("her"
    # in Proverbs 5:8) and so take in a negation the quote never spanned.
    if _contains_run(v, q):
        return True

    # The alignment can match at most len(v) words, so a quote this much
    # longer than the verse cannot reach the threshold. quotes.ts reaches the
    # same verdict by running the alignment; deciding it here keeps a
    # model-written wall of text from costing a quadratic table.
    if len(v) / len(q) < MATCH_THRESHOLD:
        return False

    pairs = _lcs_pairs(q, v)
    if len(pairs) / len(q) < MATCH_THRESHOLD:
        return False

    matched_quote = {i for i, _ in pairs}
    matched_verse = {j for _, j in pairs}

    # Judged by position: a negation in the quote that the alignment could not
    # place is an inserted one, even when the verse has the same word
    # elsewhere. "Love is not patient" is not 1 Corinthians 13:4 merely
    # because that verse says "is not proud".
    if any(t in NEGATORS and i not in matched_quote for i, t in enumerate(q)):
        return False

    # A DELETED negation leaves a perfect score, because the quote is still a
    # subsequence of the verse. Judged by position, not by word, so one of two
    # "doesn't"s cannot go missing; and only across the stretch of verse the
    # quote spans, so a faithful partial quote is not blamed for a clause it
    # never quoted.
    first, last = pairs[0][1], pairs[-1][1]
    return not any(v[k] in NEGATORS and k not in matched_verse for k in range(first, last + 1))


# --- Quotations inside free text -------------------------------------------
#
# The patterns below are the ones in quotes.ts, translated with care for the
# places Python's regex dialect differs from JavaScript's:
#   - JavaScript's \s is a fixed set; Python's str \s is a different one
#     (it adds U+001C-U+001F and U+0085, and lacks U+FEFF). The class is spelt
#     out so a quotation opens and closes on exactly the same characters.
#   - JavaScript's \p{L}\p{N} is written [^\W_]: Unicode letters and numbers.
#   - JavaScript's String.prototype.trim() strips that same whitespace set.

JS_WHITESPACE = "".join(
    chr(code)
    for code in (
        0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x20, 0xA0, 0x1680,
        *range(0x2000, 0x200B),
        0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF,
    )
)
_WS_CHARS = re.escape(JS_WHITESPACE)

_LDQ, _RDQ, _FW_DQ = chr(0x201C), chr(0x201D), chr(0xFF02)
_LSQ, _RSQ, _FW_SQ = chr(0x2018), chr(0x2019), chr(0xFF07)
_LAQ, _RAQ = chr(0x00AB), chr(0x00BB)

# Where a guarded quotation may open, and what may follow its close.
_OPEN_GUARD = rf"(^|[{_WS_CHARS}(\[])"
_CLOSE_GUARD = rf"(?=\Z|[{_WS_CHARS}).,;:!?\]])"


def _internal(marks: str) -> str:
    """A mark sitting between two letters or digits is an apostrophe, not a quote mark."""
    return rf"(?<=[^\W_])[{marks}](?=[^\W_])"


# Double quotes: straight, both curly forms, and fullwidth. Apostrophes of any
# form are ordinary body characters here.
_DOUBLE_RE = re.compile(f'["{_LDQ}{_FW_DQ}]([^"{_LDQ}{_RDQ}{_FW_DQ}]+)["{_RDQ}{_FW_DQ}]')

# Single quotes, guarded so apostrophes stay apostrophes, and allowed to hold
# the same marks inside a word. Without that, 'Love doesn't envy' -- in either
# apostrophe form -- was never extracted, and an unextracted quote is an
# unchecked quote. A trailing plural possessive ('the saints' love') still
# ends the quotation early; that fails closed, because the shorter span is
# still judged.
_SINGLE_MARKS = f"'{_LSQ}{_RSQ}{_FW_SQ}"
_SINGLE_RE = re.compile(
    f"{_OPEN_GUARD}['{_LSQ}{_FW_SQ}]((?:[^{_SINGLE_MARKS}]|{_internal(_SINGLE_MARKS)})+)"
    f"['{_RSQ}{_FW_SQ}]{_CLOSE_GUARD}"
)

# Backtick pairs, guarded the same way. A model that fenced a fabricated verse
# in backticks beside a citation still needs its wording checked. Some
# keyboards type the backtick as an apostrophe, so one inside a word does not
# end the quotation.
_BACKTICK_RE = re.compile(f"{_OPEN_GUARD}`((?:[^`]|{_internal('`')})+)`{_CLOSE_GUARD}")

_GUILLEMET_RE = re.compile(f"{_OPEN_GUARD}{_LAQ}([^{_LAQ}{_RAQ}]+){_RAQ}{_CLOSE_GUARD}")


def _js_trim(text: str) -> str:
    return text.strip(JS_WHITESPACE)


class QuoteHit(NamedTuple):
    text: str
    # Offsets of the quotation including its marks, so a caller can cut by index.
    start: int
    end: int


def extract_quotes(text: str) -> list[QuoteHit]:
    """Every quotation in the text, in order of appearance."""
    if not text:
        return []
    hits: list[QuoteHit] = []
    for m in _DOUBLE_RE.finditer(text):
        body = _js_trim(m.group(1))
        if body:
            hits.append(QuoteHit(body, m.start(), m.end()))
    for pattern in (_SINGLE_RE, _BACKTICK_RE, _GUILLEMET_RE):
        for m in pattern.finditer(text):
            body = _js_trim(m.group(2))
            if body:
                hits.append(QuoteHit(body, m.start() + len(m.group(1)), m.end()))
    # Stable, like Array.prototype.sort, so ties keep the order found above.
    hits.sort(key=lambda h: h.start)
    return hits


_TERMINATORS = frozenset(".!?\n")


def sentence_range(text: str, index: int) -> tuple[int, int]:
    """The sentence containing `index`, as offsets into `text`."""
    start = 0
    for i in range(min(index, len(text) - 1), 0, -1):
        if text[i] in _TERMINATORS and i < index:
            start = i + 1
            break
    end = len(text)
    for i in range(index, len(text)):
        if text[i] in _TERMINATORS:
            end = i + 1
            break
    return start, end
