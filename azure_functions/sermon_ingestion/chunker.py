"""
Splits a transcript into overlapping passages.

A line-for-line port of src/lib/sermons/chunking.ts, not a library splitter.
The app's scripture scan (scripture-check.ts planChunkFindings) locates each
passage inside the whitespace-normalised transcript to map findings across
passage boundaries; passages cut any other way cannot be located, and the scan
falls back to judging each passage alone, missing a citation in one passage
whose recitation continues in the next. tests/test_chunker.py runs the same
cases as __tests__/sermon-chunking-conformance.test.ts.
"""
import re

CHUNK_TARGET_CHARS = 1000
CHUNK_OVERLAP_CHARS = 150

# JavaScript's \s, exactly. Python's differs both ways (it adds U+001C-U+001F
# and U+0085, and omits U+FEFF). Built from code points because this repository
# rewrites non-ASCII characters in source files.
_JS_WHITESPACE = (
    [0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x20, 0xA0, 0x1680]
    + list(range(0x2000, 0x200B))
    + [0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF]
)
_WS = re.compile("[" + "".join(re.escape(chr(c)) for c in _JS_WHITESPACE) + "]+")

# Offsets here count code points; JavaScript counts UTF-16 units. They agree
# for any text without characters above U+FFFF. Where they differ, passages
# are cut at slightly different places but are still exact substrings of the
# normalised transcript, which is what the scan relies on.


def _last_index_of_space(text: str, end: int) -> int:
    # JS lastIndexOf(' ', end) searches positions <= end.
    return text.rfind(" ", 0, end + 1)


def chunk_transcript(text: str, target_chars: int = CHUNK_TARGET_CHARS, overlap_chars: int = CHUNK_OVERLAP_CHARS):
    normalised = _WS.sub(" ", text).strip(" ")
    if not normalised:
        return []
    if len(normalised) <= target_chars:
        return [{"ordinal": 0, "content": normalised}]

    chunks = []
    start = 0
    ordinal = 0
    length = len(normalised)

    while start < length:
        end = min(start + target_chars, length)

        if end < length:
            last_space = _last_index_of_space(normalised, end)
            if last_space > start:
                end = last_space

        content = normalised[start:end].strip(" ")
        if content:
            chunks.append({"ordinal": ordinal, "content": content})
            ordinal += 1

        if end >= length:
            break

        rewound = max(end - overlap_chars, start + 1)
        space_after = normalised.find(" ", rewound)
        start = rewound if space_after == -1 or space_after >= end else space_after + 1

    return chunks
