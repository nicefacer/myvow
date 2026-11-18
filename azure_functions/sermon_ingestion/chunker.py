"""
Splits a transcript into overlapping passages.

A line-for-line port of src/lib/sermons/chunking.ts, not a library splitter.
Read that file for why the cuts land where they do; this one only has to agree
with it. tests/test_chunker.py asserts the same fixture as
__tests__/sermon-chunking-conformance.test.ts, and
scripts/generate-sermon-chunking-fixture.ts regenerates it from the app's
chunker. A case that passes there and fails here is drift, and drift is not
cosmetic: the app's scripture scan (scripture-check.ts planChunkFindings)
locates each passage inside the whitespace-normalised transcript to map
findings across passage boundaries. Passages cut any other way cannot be
located, and the scan falls back to judging each passage alone, missing a
citation in one passage whose recitation continues in the next.
"""
import math
from bisect import bisect_left, bisect_right

from .embedding_config import EMBEDDING_MAX_CHARS

# Roughly 700 tokens, inside the recommended 500-800 band.
CHUNK_TARGET_CHARS = 2800
# Roughly 900 tokens. A RETRIEVAL ceiling, not the model's: bge-m3 reads 8192,
# so this is about keeping a vector specific enough to match a question. It is
# clamped to EMBEDDING_MAX_CHARS regardless, so the chunker can never hand the
# embedder something it must refuse.
CHUNK_MAX_CHARS = 3600
# Roughly 130 tokens, inside the recommended 80-120 band at 3 chars/token.
CHUNK_OVERLAP_CHARS = 400

# JavaScript's \s, exactly. Python's differs both ways (it adds U+001C-U+001F
# and U+0085, and omits U+FEFF). Built from code points because this repository
# rewrites non-ASCII characters in source files.
_WHITESPACE = frozenset(
    [0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x20, 0xA0, 0x1680]
    + list(range(0x2000, 0x200B))
    + [0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF]
)

# Line terminators, for telling a paragraph break from a wrapped line.
_LINE_BREAKS = frozenset([0x0A, 0x0B, 0x0C, 0x0D, 0x2028, 0x2029])

_ENDERS = frozenset(".!?")

# May sit between the punctuation and the space: quotes and brackets.
_CLOSERS = frozenset(
    ['"', "'", ")", "]", "}", chr(0x2019), chr(0x201D), chr(0xBB)]
)

_ABBREVIATIONS = frozenset(
    [
        "mr", "mrs", "ms", "dr", "prof", "rev", "fr", "st", "sr", "jr",
        "vs", "vv", "cf", "ch", "chap", "etc", "al", "no", "pp", "ff",
        "esp", "approx", "dept", "inc", "ltd", "co",
        "kjv", "niv", "esv", "nkjv", "nasb", "lxx",
    ]
)

_ASCII_WORD = frozenset(
    "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
)
_ASCII_LETTER = frozenset("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ")

# Offsets here count code points; JavaScript counts UTF-16 units. They agree
# for any text without characters above U+FFFF. Where they differ, passages
# are cut at slightly different places but are still exact substrings of the
# normalised transcript, which is what the scan relies on.


def _read_structure(text):
    """Collapse whitespace, remembering where the original's paragraphs began.

    The collapse must match text.replace(/\\s+/g, ' ').trim() character for
    character, because the scripture scan normalises the transcript that way
    and then looks for each passage inside it.
    """
    out = []
    paragraph_starts = []
    length = 0
    i = 0
    n = len(text)

    while i < n:
        if ord(text[i]) not in _WHITESPACE:
            out.append(text[i])
            length += 1
            i += 1
            continue

        # Walk the whole run of whitespace, counting line terminators. CR LF
        # is one break, or every ordinary line end would look like a paragraph.
        breaks = 0
        j = i
        while j < n and ord(text[j]) in _WHITESPACE:
            c = ord(text[j])
            if c == 0x0D and j + 1 < n and ord(text[j + 1]) == 0x0A:
                breaks += 1
                j += 2
                continue
            if c in _LINE_BREAKS:
                breaks += 1
            j += 1

        # A leading run emits nothing, which is the trim. A trailing run is
        # dropped below for the same reason.
        if length > 0:
            out.append(" ")
            length += 1
            if breaks >= 2:
                paragraph_starts.append(length)
        i = j

    if length > 0 and out[-1] == " ":
        out.pop()
        length -= 1

    # A paragraph start at the very end points past the last character.
    while paragraph_starts and paragraph_starts[-1] >= length:
        paragraph_starts.pop()

    return "".join(out), paragraph_starts


def _is_abbreviation(s, dot):
    """True when the word ending at `dot` is an abbreviation, not a sentence."""
    start = dot
    while start > 0 and s[start - 1] in _ASCII_WORD:
        start -= 1
    word = s[start:dot]
    if not word:
        return False
    # A single letter is an initial: "C. S. Lewis", and the "g" of "e.g.".
    if len(word) == 1 and word in _ASCII_LETTER:
        return True
    return word.lower() in _ABBREVIATIONS


def _read_sentence_starts(s):
    """Offsets where a sentence begins, ascending. 0 is not included."""
    out = []
    n = len(s)
    for i, ch in enumerate(s):
        if ch not in _ENDERS:
            continue
        j = i + 1
        while j < n and s[j] in _CLOSERS:
            j += 1
        # Only a space proves the sentence ended: "3.5" and "5:25a" do not.
        if j >= n or s[j] != " ":
            continue
        if ch == "." and _is_abbreviation(s, i):
            continue
        out.append(j + 1)
    return out


def _floor_of(xs, x):
    """The largest value in ascending `xs` that is <= x, or -1."""
    i = bisect_right(xs, x)
    return xs[i - 1] if i > 0 else -1


def _ceil_of(xs, x):
    """The smallest value in ascending `xs` that is >= x, or -1."""
    i = bisect_left(xs, x)
    return xs[i] if i < len(xs) else -1


def chunk_transcript(text, target_chars=None, overlap_chars=None, max_chars=None):
    # None means "not supplied", which is what the TypeScript reads from an
    # absent option. The ceiling follows the target when a caller tunes it,
    # and is the model's window when it does not -- so passing the default
    # target explicitly must behave exactly like passing nothing.
    asked = CHUNK_TARGET_CHARS if target_chars is None else target_chars
    overlap = CHUNK_OVERLAP_CHARS if overlap_chars is None else overlap_chars
    if max_chars is None:
        if target_chars is None:
            max_chars = CHUNK_MAX_CHARS
        else:
            # JavaScript's Math.round: a half rounds up, not to even.
            max_chars = int(math.floor(asked * 1.2 + 0.5))
    # Never above what the embedder will take in one piece. The TARGET is
    # clamped as well as the ceiling: clamping only the ceiling leaves the cut
    # aiming past it, and a boundary found out there is accepted on its merits.
    maximum = min(EMBEDDING_MAX_CHARS, max(asked, max_chars))
    target = min(asked, maximum)

    normalised, paragraph_starts = _read_structure(text)
    if not normalised:
        return []
    if len(normalised) <= maximum:
        return [
            {
                "ordinal": 0,
                "content": normalised,
                "charStart": 0,
                "charEnd": len(normalised),
                "continuesPrev": False,
                "continuesNext": False,
            }
        ]

    sentence_starts = _read_sentence_starts(normalised)
    pools = (paragraph_starts, sentence_starts)
    paragraph_set = frozenset(paragraph_starts)
    length = len(normalised)

    # Refuse a passage so short it is mostly overlap, even to reach a boundary.
    minimum = -(-target // 2)

    def choose_end(start):
        if length - start <= maximum:
            return length
        soft = start + target
        hard = start + maximum

        # A boundary inside the target size. The last one fills the passage.
        for pool in pools:
            b = _floor_of(pool, soft)
            if b >= start + minimum:
                return b
        # None: spend the slack up to the ceiling rather than cut a sentence.
        for pool in pools:
            b = _ceil_of(pool, soft + 1)
            if b != -1 and b <= hard:
                return b
        # Unpunctuated text. A word boundary, then the ceiling for a word that
        # is somehow longer than the whole window.
        at_soft = normalised.rfind(" ", 0, soft + 1)
        if at_soft > start:
            return at_soft
        at_hard = normalised.rfind(" ", 0, hard + 1)
        if at_hard > start:
            return at_hard
        return hard

    def next_start(start, end):
        # A paragraph break needs no overlap: a sentence does not straddle one,
        # and starting here gives the next point a passage of its own.
        if end in paragraph_set:
            return end

        rewound = max(end - overlap, start + 1)
        # At or before the rewind point, so the overlap is at least as asked.
        for pool in pools:
            b = _floor_of(pool, rewound)
            if start < b < end:
                return b
        # Otherwise the nearest boundary after it: a little less overlap beats
        # beginning the passage halfway through a sentence.
        for pool in pools:
            b = _ceil_of(pool, rewound)
            if b != -1 and start < b < end:
                return b
        space = normalised.find(" ", rewound)
        return rewound if space == -1 or space >= end else space + 1

    chunks = []
    start = 0
    ordinal = 0

    while start < length:
        end = choose_end(start)

        # Offsets are of the trimmed content, so they locate exactly what is
        # stored. The keys are camelCase to match the TypeScript's object and
        # therefore the conformance fixture, not Python convention.
        raw = normalised[start:end]
        lead = len(raw) - len(raw.lstrip(" "))
        content = raw.strip(" ")

        if content:
            char_start = start + lead
            chunks.append(
                {
                    "ordinal": ordinal,
                    "content": content,
                    "charStart": char_start,
                    "charEnd": char_start + len(content),
                    # A paragraph break is a clean edge: the preacher finished
                    # a thought. Anything else means this passage holds a
                    # fragment its neighbour also holds part of.
                    "continuesPrev": start != 0 and start not in paragraph_set,
                    "continuesNext": end < length and end not in paragraph_set,
                }
            )
            ordinal += 1
        if end >= length:
            break
        start = next_start(start, end)

    return chunks
