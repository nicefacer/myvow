"""
Finding scripture citations in text.

A reduced port of src/lib/scripture/books.ts and citations.ts, which are the
authoritative versions. Same approach: find every chapter:verse anchor, walk
back for the book phrase, and let one resolver decide what a book is called,
so the scanner and the normaliser can never disagree.

What this port does NOT cover is listed in rag_prototype/README.md. In short: it
only sees references written as chapter:verse, as the TypeScript does. A shared
case table (__tests__/fixtures/scripture-quote-conformance.json, "citations"
and "normalise") is run through both scanners, by Jest and by pytest, so the
two cannot silently disagree.

The regular expressions are JavaScript's, translated where Python's dialect
differs. JavaScript's digit class is ASCII only and Python's is every Unicode
digit, so "Ephesians" followed by Arabic-Indic digits was a citation here and
nothing there; digits are spelt [0-9]. The two whitespace classes differ at a
handful of code points; whitespace is spelt out from quotes.JS_WHITESPACE.
Case-insensitive patterns carry re.ASCII, because without it Python folds the
Kelvin sign into "k" and the long s into "s", which JavaScript's /i does not.

Pure: no database, no network, no clock.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from services.quotes import JS_WHITESPACE

# JavaScript's whitespace class, as a character-class body.
_S = re.escape(JS_WHITESPACE)
# JavaScript's "." without the s flag: anything but a line terminator.
_DOT = "[^" + re.escape(chr(0x0A) + chr(0x0D) + chr(0x2028) + chr(0x2029)) + "]"

# Canonical name and accepted abbreviations, as in books.ts. Words that are
# also ordinary English ("is", "am") and genuinely ambiguous forms ("hb") are
# absent on purpose: a wrong book is worse than no book.
_BOOKS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("Genesis", ("gen", "ge", "gn")),
    ("Exodus", ("exo", "ex", "exod")),
    ("Leviticus", ("lev", "le", "lv")),
    ("Numbers", ("num", "nu", "nm", "nb")),
    ("Deuteronomy", ("deu", "dt", "deut")),
    ("Joshua", ("jos", "josh", "jsh")),
    ("Judges", ("jdg", "judg", "jg")),
    ("Ruth", ("rut", "ru", "rth")),
    ("1 Samuel", ("1sa", "1sam", "1s")),
    ("2 Samuel", ("2sa", "2sam", "2s")),
    ("1 Kings", ("1ki", "1kg", "1kgs")),
    ("2 Kings", ("2ki", "2kg", "2kgs")),
    ("1 Chronicles", ("1ch", "1chr", "1chron")),
    ("2 Chronicles", ("2ch", "2chr", "2chron")),
    ("Ezra", ("ezr", "ez")),
    ("Nehemiah", ("neh", "ne")),
    ("Esther", ("est", "es", "esth")),
    ("Job", ("job", "jb")),
    ("Psalms", ("psa", "ps", "psalm", "psm", "pss")),
    ("Proverbs", ("pro", "pr", "prov", "prv")),
    ("Ecclesiastes", ("ecc", "ec", "eccl")),
    ("Song of Solomon", ("sol", "sng", "song", "sos", "canticles", "song of songs")),
    ("Isaiah", ("isa",)),
    ("Jeremiah", ("jer", "je", "jr")),
    ("Lamentations", ("lam", "la")),
    ("Ezekiel", ("eze", "ezk", "ezek")),
    ("Daniel", ("dan", "da", "dn")),
    ("Hosea", ("hos", "ho")),
    ("Joel", ("joe", "jol", "jl")),
    ("Amos", ("amo",)),
    ("Obadiah", ("oba", "ob", "obad")),
    ("Jonah", ("jon", "jnh")),
    ("Micah", ("mic", "mc")),
    ("Nahum", ("nah", "na")),
    ("Habakkuk", ("hab",)),
    ("Zephaniah", ("zep", "zph", "zeph")),
    ("Haggai", ("hag", "hg")),
    ("Zechariah", ("zec", "zch", "zech")),
    ("Malachi", ("mal", "ml")),
    ("Matthew", ("mat", "mt", "matt")),
    ("Mark", ("mar", "mrk", "mk", "mr")),
    ("Luke", ("luk", "lk", "lu")),
    ("John", ("joh", "jhn", "jn")),
    ("Acts", ("act", "ac")),
    ("Romans", ("rom", "ro", "rm")),
    ("1 Corinthians", ("1co", "1cor")),
    ("2 Corinthians", ("2co", "2cor")),
    ("Galatians", ("gal", "ga")),
    ("Ephesians", ("eph", "ep")),
    ("Philippians", ("phi", "php", "phil", "pp")),
    ("Colossians", ("col", "cl")),
    ("1 Thessalonians", ("1th", "1thes", "1thess")),
    ("2 Thessalonians", ("2th", "2thes", "2thess")),
    ("1 Timothy", ("1ti", "1tim")),
    ("2 Timothy", ("2ti", "2tim")),
    ("Titus", ("tit", "ti")),
    ("Philemon", ("phm", "phlm", "pm")),
    ("Hebrews", ("heb",)),
    ("James", ("jam", "jas", "jm")),
    ("1 Peter", ("1pe", "1pet", "1pt")),
    ("2 Peter", ("2pe", "2pet", "2pt")),
    ("1 John", ("1jo", "1jn", "1joh")),
    ("2 John", ("2jo", "2jn", "2joh")),
    ("3 John", ("3jo", "3jn", "3joh")),
    ("Jude", ("jud", "jde")),
    ("Revelation", ("rev", "re", "rv", "revelations")),
)

_ORDINAL_PREFIXES = (
    (re.compile(rf"^1st[{_S}]+"), "1 "),
    (re.compile(rf"^2nd[{_S}]+"), "2 "),
    (re.compile(rf"^3rd[{_S}]+"), "3 "),
    (re.compile(rf"^first[{_S}]+"), "1 "),
    (re.compile(rf"^second[{_S}]+"), "2 "),
    (re.compile(rf"^third[{_S}]+"), "3 "),
    (re.compile(rf"^iii[{_S}]+"), "3 "),
    (re.compile(rf"^ii[{_S}]+"), "2 "),
    (re.compile(rf"^i[{_S}]+"), "1 "),
)


def _key(text: str) -> str:
    k = text.lower()
    for pattern, replacement in _ORDINAL_PREFIXES:
        k = pattern.sub(replacement, k)
    return re.sub(rf"[.{_S}]", "", k)


def _build_lookup() -> dict[str, str]:
    # Refuses a spelling claimed by two books, for the reason books.ts gives:
    # a silent overwrite is a confident wrong answer.
    lookup: dict[str, str] = {}
    for name, aliases in _BOOKS:
        for form in (name, *aliases):
            k = _key(form)
            prior = lookup.get(k)
            if prior and prior != name:
                raise ValueError(f"Ambiguous book spelling {form!r}: {prior} and {name}")
            lookup[k] = name
    return lookup


_LOOKUP = _build_lookup()


def resolve_book(text: str) -> str | None:
    return _LOOKUP.get(_key(text)) if text else None


_PREFIX_RE = re.compile(
    rf"^(?:the[{_S}]+)?(?:gospel|book|epistle|letter)[{_S}]+of[{_S}]+", re.I | re.A
)
_EN_DASH = chr(0x2013)
_ANCHOR_RE = re.compile(
    rf"([0-9]{{1,3}}):([0-9]{{1,3}})((?:[{_S}]*[-{_EN_DASH}][{_S}]*[0-9]{{1,3}}(?![{_S}]*:)"
    rf"|[{_S}]*,[{_S}]*[0-9]{{1,3}}(?![{_S}]*:))*)"
)
_TAIL_RE = re.compile(rf"([-{_EN_DASH},])[{_S}]*([0-9]{{1,3}})(?![{_S}]*:)")
_TOKEN_RE = re.compile(r"[0-9]{1,3}(?:st|nd|rd)?|[A-Za-z][A-Za-z.]*", re.I | re.A)

MAX_BOOK_TOKENS = 4
MAX_VERSES_PER_CITATION = 50
MAX_CHAPTER = 150
MAX_VERSE = 176

_NEVER_A_BOOK = frozenset(
    {
        "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
        "january", "february", "march", "april", "may", "june", "july", "august",
        "september", "october", "november", "december",
        "hotline", "room", "suite", "session", "chapter", "verse", "page", "line",
    }
)
_ENUMERATORS = frozenset(
    {
        "chapter", "verse", "point", "question", "step", "number", "part",
        "section", "item", "lesson", "day", "week", "note", "rule", "tip",
    }
)


@dataclass
class ScanHit:
    raw: str
    start: int
    end: int
    resolved: bool
    citations: list[str] = field(default_factory=list)


def _expand(book: str, chapter_raw: str, first_raw: str, tail: str) -> list[str]:
    chapter, first = int(chapter_raw), int(first_raw)
    if not (1 <= chapter <= MAX_CHAPTER and 1 <= first <= MAX_VERSE):
        return []
    verses = {first}
    cursor = first
    for sep, number in _TAIL_RE.findall(tail or ""):
        n = int(number)
        if not 1 <= n <= MAX_VERSE:
            continue
        if sep == ",":
            verses.add(n)
        else:
            v = cursor + 1
            while v <= n and len(verses) < MAX_VERSES_PER_CITATION:
                verses.add(v)
                v += 1
        cursor = n
    return [f"{book} {chapter}:{v}" for v in sorted(verses)[:MAX_VERSES_PER_CITATION]]


def _blank(text: str) -> bool:
    """True when `text` is empty or JavaScript whitespace only, as citations.ts tests it."""
    return not text.strip(JS_WHITESPACE)


def _contiguous(text: str, toks: list[re.Match]) -> bool:
    return all(_blank(text[a.end() : b.start()]) for a, b in zip(toks, toks[1:]))


def _scan_one(text: str, anchor: re.Match) -> ScanHit | None:
    anchor_start, anchor_end = anchor.start(), anchor.end()
    offset = max(0, anchor_start - 80)
    toks = list(_TOKEN_RE.finditer(text, offset, anchor_start))
    if not toks:
        return None
    last = toks[-1]
    if not _blank(text[last.end() : anchor_start]):
        return None

    first_index = max(0, len(toks) - MAX_BOOK_TOKENS)
    for i in range(first_index, len(toks)):
        phrase_toks = toks[i:]
        if not _contiguous(text, phrase_toks):
            continue
        phrase = " ".join(t.group(0) for t in phrase_toks)
        book = resolve_book(_PREFIX_RE.sub("", phrase))
        if not book:
            continue
        # "chapter 2 John 1:1" numbers a list item; "Point 1 Timothy 4:12" does
        # not, because plain "Timothy" is no book. Skip only when the shorter
        # reading resolves.
        if len(phrase_toks) > 1 and re.fullmatch(r"[1-3](?:st|nd|rd)?", phrase_toks[0].group(0), re.I | re.A):
            before = toks[i - 1] if i > 0 else None
            if before is not None and before.group(0).lower() in _ENUMERATORS:
                shorter = " ".join(t.group(0) for t in phrase_toks[1:])
                if resolve_book(_PREFIX_RE.sub("", shorter)):
                    continue
        citations = _expand(book, anchor.group(1), anchor.group(2), anchor.group(3))
        if not citations:
            continue
        start = phrase_toks[0].start()
        return ScanHit(text[start:anchor_end], start, anchor_end, True, citations)

    # Citation-shaped but naming no book we know ("Genesys 1:1") is reported,
    # not dropped: model output must treat it as a violation.
    word = last.group(0)
    chapter, verse = int(anchor.group(1)), int(anchor.group(2))
    if (
        re.fullmatch(r"[A-Z][A-Za-z.]{2,}", word)
        and word.lower() not in _NEVER_A_BOOK
        and 1 <= chapter <= MAX_CHAPTER
        and 1 <= verse <= MAX_VERSE
    ):
        return ScanHit(text[last.start() : anchor_end], last.start(), anchor_end, False)
    return None


def scan_citations(text: str) -> list[ScanHit]:
    if not text:
        return []
    return [hit for m in _ANCHOR_RE.finditer(text) if (hit := _scan_one(text, m))]


_SINGLE_RE = re.compile(rf"[{_S}]*({_DOT}+?)[{_S}]+([0-9]{{1,3}}):([0-9]{{1,3}})[{_S}]*")


def normalise_citation(raw: str) -> str | None:
    """One citation on its own, as 'Book C:V', or None."""
    m = _SINGLE_RE.fullmatch(raw or "")
    if not m:
        return None
    book = resolve_book(_PREFIX_RE.sub("", m.group(1)))
    chapter, verse = int(m.group(2)), int(m.group(3))
    if not book or chapter < 1 or verse < 1:
        return None
    return f"{book} {chapter}:{verse}"
