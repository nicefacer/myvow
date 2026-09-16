"""
Judging quoted words against the verse they claim to come from.

A port of src/lib/scripture/quotes.ts, which is the authoritative version.
The rules are the same, and must stay the same:

  1. order-aware overlap (longest common subsequence) of at least 0.9 of the
     quote's words -- so appended fabrication and reordering both fail, while
     a faithful partial quote passes;
  2. every negation in the quote is also in the verse;
  3. no negation in the stretch of verse the quote covers has been dropped;
  4. a quote too short to have much order must appear as a contiguous run.

One deliberate difference: straight apostrophes are dropped along with curly
ones before tokenising. The TypeScript version drops only curly ones, so a
straight "don't" becomes the two tokens "don" and "t", neither of which is a
negation word -- which lets an inserted straight-apostrophe contraction slip
past rule 2 in a long verse. Dropping both makes "don't" the token "dont",
which rule 2 knows.

Pure: no database, no network, no clock.
"""
from __future__ import annotations

import re

MATCH_THRESHOLD = 0.9
MIN_CONTIGUOUS_TOKENS = 4

# Apostrophes and quotation marks removed outright, so a contraction stays one
# token: straight apostrophe, left/right single, left/right double.
_DROPPED = {ord(c): None for c in ("'", chr(0x2018), chr(0x2019), chr(0x201C), chr(0x201D))}
_NON_WORD = re.compile(r"[^a-z0-9\s]")

NEGATORS = frozenset(
    {
        "not", "no", "never", "nor", "neither", "cannot", "none", "without",
        "dont", "doesnt", "didnt", "isnt", "arent", "wasnt", "werent",
        "wont", "cant", "couldnt", "shouldnt", "wouldnt", "hasnt", "havent", "hadnt",
    }
)


def tokens(text: str) -> list[str]:
    """Lowercased word tokens: apostrophes and quote marks dropped, other punctuation flattened."""
    return _NON_WORD.sub(" ", text.lower().translate(_DROPPED)).split()


def _lcs_pairs(a: list[str], b: list[str]) -> list[tuple[int, int]]:
    """
    Longest common subsequence as matched (quote, verse) index pairs.

    The pairs, not just the length, are what let the dropped-negation check
    look only at the stretch of verse the quote actually covers.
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

    pairs = _lcs_pairs(q, v)
    if len(pairs) / len(q) < MATCH_THRESHOLD:
        return False

    # A deleted negation leaves a perfect score, because the quote is still a
    # subsequence of the verse. Only the covered stretch is checked, so a
    # faithful partial quote is not blamed for a clause it never quoted.
    first, last = pairs[0][1], pairs[-1][1]
    quoted = set(q)
    return not any(v[k] in NEGATORS and v[k] not in quoted for k in range(first, last + 1))


# --- Quotations inside free text -------------------------------------------

_LDQ, _RDQ = chr(0x201C), chr(0x201D)
_LSQ, _RSQ = chr(0x2018), chr(0x2019)
_LAQ, _RAQ = chr(0x00AB), chr(0x00BB)

_DOUBLE_RE = re.compile(f'["{_LDQ}]([^"{_LDQ}{_RDQ}]+)["{_RDQ}]')
# Single quotes and backticks are guarded so apostrophes stay apostrophes:
# the opening mark must follow whitespace, a bracket or the start, and the
# closing mark must precede whitespace, punctuation or the end.
_SINGLE_RE = re.compile(f"(^|[\\s(\\[])['{_LSQ}]([^'{_LSQ}{_RSQ}]+)['{_RSQ}](?=$|[\\s).,;:!?\\]])")
_BACKTICK_RE = re.compile(r"(^|[\s(\[])`([^`]+)`(?=$|[\s).,;:!?\]])")
_GUILLEMET_RE = re.compile(f"(^|[\\s(\\[]){_LAQ}([^{_LAQ}{_RAQ}]+){_RAQ}(?=$|[\\s).,;:!?\\]])")


def extract_quotes(text: str) -> list[tuple[str, int]]:
    """(quoted text, offset of its opening mark), in order of appearance."""
    if not text:
        return []
    hits: list[tuple[str, int]] = []
    for m in _DOUBLE_RE.finditer(text):
        body = m.group(1).strip()
        if body:
            hits.append((body, m.start()))
    for pattern in (_SINGLE_RE, _BACKTICK_RE, _GUILLEMET_RE):
        for m in pattern.finditer(text):
            body = m.group(2).strip()
            if body:
                hits.append((body, m.start() + len(m.group(1))))
    hits.sort(key=lambda h: h[1])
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
