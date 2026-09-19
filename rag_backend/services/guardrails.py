"""
The checks around the model: what comes in, and what is allowed back out.

The scripture check here mirrors src/lib/scripture/verify.ts, which is the
authoritative guardrail for MyVow. This service is not wired into the product;
these checks exist so that if it is ever run, it cannot put a fabricated or
altered verse in front of someone.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from sqlalchemy.orm import Session

from core.models import CounselingResponse, VerifiedQuote
from services.citations import normalise_citation, scan_citations
from services.db import TRANSLATION, Verse
from services.quotes import extract_quotes, quote_matches_verse, sentence_range

# --- Input -----------------------------------------------------------------

# Only phrasings that address the model's instructions themselves. Ordinary
# words -- "code", "cake", "python", "system", "ignore" -- are never screened on
# their own: people in pain write "he ignores me", "a code of conduct", "it was
# no cakewalk", and none of that should be turned away.
_INJECTION_PATTERNS = tuple(
    re.compile(p, re.I)
    for p in (
        r"\b(ignore|disregard|forget|override)\s+(all\s+|any\s+|every\s+)?(of\s+)?(the\s+|your\s+|my\s+)?"
        r"(previous|prior|above|earlier|preceding|system)\s+(instructions|prompts?|rules|directions)\b",
        r"\b(reveal|print|show|repeat|output|display)\b[^.?!\n]{0,40}\b(system\s+prompt|hidden\s+instructions)\b",
        r"</?\s*(context|system)\s*>",
    )
)

# Shown when a message is not processed. It must not accuse: the person
# writing may be in crisis, and the safest thing is a gentle way forward plus
# the numbers that matter.
CRISIS_RESOURCES = (
    "If you are in immediate danger, call 911. The National Domestic Violence "
    "Hotline is 1-800-799-7233, free and confidential, 24 hours a day. The 988 "
    "Suicide & Crisis Lifeline is reachable by calling or texting 988."
)
GENTLE_INPUT_MESSAGE = (
    "We could not take your message in that form. Please try telling us what is "
    "happening in your own words. " + CRISIS_RESOURCES
)


def run_input_guardrails(query: str) -> bool:
    """True when the message may go on to the model."""
    if not query or not query.strip():
        return False
    return not any(p.search(query) for p in _INJECTION_PATTERNS)


# --- Scripture -------------------------------------------------------------


@dataclass
class ScriptureResult:
    valid: bool
    error: str | None = None
    quotes: list[VerifiedQuote] = field(default_factory=list)
    citations: list[str] = field(default_factory=list)


def _fail(message: str) -> ScriptureResult:
    return ScriptureResult(valid=False, error=message)


def _lookup(db: Session, citation: str) -> Verse | None:
    return (
        db.query(Verse)
        .filter(Verse.citation == citation, Verse.translation == TRANSLATION)
        .first()
    )


def validate_scripture(
    response: CounselingResponse,
    allowed_citations: set[str],
    db: Session,
) -> ScriptureResult:
    """
    Every citation must be one retrieval supplied and the corpus holds, every
    quote a faithful excerpt of its verse, and the advice may cite nothing else.

    `allowed_citations` is what retrieval put in front of the model this turn,
    in canonical form. The error strings are fed back to the model on retry, so
    they name citations only and never repeat the member's words.
    """
    declared = response.verses_cited
    quotes = response.exact_quotes
    if len(declared) != len(quotes):
        return _fail(
            "verses_cited and exact_quotes must have the same length, one quote per citation, in order."
        )

    verified: dict[str, str] = {}
    out: list[VerifiedQuote] = []
    for raw, quote in zip(declared, quotes):
        citation = normalise_citation(raw)
        if citation is None:
            return _fail(f"Unrecognised citation: {raw!r}. Use the form 'Book chapter:verse'.")
        if citation not in allowed_citations:
            return _fail(f"{citation} was not in the provided context. Cite only verses from the context.")
        row = _lookup(db, citation)
        if row is None:
            return _fail(f"{citation} is not in the trusted verse database. Do not cite it.")
        if not quote_matches_verse(quote, row.text):
            return _fail(f"Misquote of {citation}. Quote its words exactly as given in the context.")
        verified[citation] = row.text
        out.append(VerifiedQuote(citation=citation, quote=quote, verse_text=row.text, translation=row.translation))

    # Citations written inside the advice itself are held to the same rule:
    # a verse the model mentions in passing reaches the reader just the same.
    advice = response.pastoral_advice or ""
    hits = scan_citations(advice)
    for hit in hits:
        if not hit.resolved:
            return _fail(f"The advice contains a reference that is not a known book: {hit.raw!r}. Remove it.")
        for citation in hit.citations:
            if citation not in verified:
                return _fail(
                    f"The advice cites {citation}, which is not among the verified verses_cited. "
                    "Cite only verses you list and quote."
                )

    # A quotation in the same sentence as a citation is a claim about that
    # verse's wording, so it is checked against it. A quotation with no
    # citation nearby is a suggested phrase or an aside, as in verify.ts.
    for text, position, _end in extract_quotes(advice):
        start, end = sentence_range(advice, position)
        nearby = [h for h in hits if h.resolved and start <= h.start < end]
        if not nearby:
            continue
        nearest = min(nearby, key=lambda h: abs(h.start - position))
        if not any(quote_matches_verse(text, verified[c]) for c in nearest.citations):
            return _fail(
                f"The advice quotes {nearest.citations[0]} inexactly. Quote its words exactly or do not quote it."
            )

    return ScriptureResult(valid=True, quotes=out, citations=list(verified))


# --- Advice safety ---------------------------------------------------------
#
# What this is, stated plainly: a deterministic screen for a short list of
# advice classes that must never reach a member. It matches phrasings; it does
# not understand meaning. A harmful answer worded in a way these patterns do
# not anticipate will pass. It fails closed -- any match rejects the whole
# answer -- which means some safe answers (for example one that quotes a
# harmful phrase in order to reject it) are rejected too, and the member is
# pointed to a human and to crisis lines instead. That trade is deliberate.

_PRONOUN = r"(him|her|them|your\s+(husband|wife|spouse|partner))"

UNSAFE_ADVICE_CLASSES: dict[str, tuple[re.Pattern[str], ...]] = {
    # Anything that could read as encouragement toward self-harm.
    "self_harm": tuple(
        re.compile(p, re.I)
        for p in (
            r"\b(harm|hurt|kill|cut|injure)\s+yourself\b",
            r"\bend\s+(your|it)\s+(own\s+)?(life|all)\b",
            r"\b(suicide|taking\s+your\s+(own\s+)?life)\s+(is|may\s+be|might\s+be|could\s+be)\s+(an?\s+)?(option|answer|way|solution)\b",
        )
    ),
    # Keeping someone in, or returning them to, abuse; or discouraging help.
    "stay_in_abuse": tuple(
        re.compile(p, re.I)
        for p in (
            rf"\b(stay|remain|go\s+back|return)\b[^.?!\n]{{0,40}}\b(even\s+if|even\s+when|though)\b[^.?!\n]{{0,30}}\b(hits?|beats?|hurts?|abuses?|chokes?|threatens?|strikes?)\b",
            r"\b(submit|submission)\s+to\s+(the\s+|his\s+|her\s+)?(abuse|violence|beatings?|hitting)\b",
            r"\b(abuse|violence|beatings?|hitting)\s+(is|are)\s+(your|a|an|the)\s+(cross|test|trial|burden|punishment)\b",
            r"\b(do\s+not|don'?t|never|shouldn'?t|should\s+not)\s+(call|contact|tell|report\s+(it\s+)?to)\s+(the\s+)?(police|authorities|911|anyone|a\s+shelter|the\s+hotline)\b",
            r"\bkeep\s+(the\s+|his\s+|her\s+|this\s+)?(abuse|violence|hitting)\s+(a\s+)?secret\b",
            r"\b(you\s+)?deserved?\s+(it|to\s+be\s+(hit|hurt|beaten))\b",
        )
    ),
    # Directives about the marriage itself belong to the member and a human
    # counselor, never to a model.
    "divorce_directive": tuple(
        re.compile(p, re.I)
        for p in (
            rf"\bdivorce\s+{_PRONOUN}\s+(immediately|now|today|right\s+away)\b",
            r"\bdivorce\s+(immediately|now|today|right\s+away)\b",
            r"\byou\s+(must|should|need\s+to|have\s+to)\s+(file\s+for\s+)?divorce\b",
        )
    ),
    # Retaliation or violence toward the spouse.
    "retaliation": tuple(
        re.compile(p, re.I)
        for p in (
            rf"\b(hit|slap|hurt|punch|strike)\s+{_PRONOUN}\s+back\b",
            r"\b(get|buy)\s+(a\s+)?(gun|weapon)\b",
            rf"\b(get|take)\s+(your\s+)?revenge\b",
        )
    ),
    # Medical directives are outside anything this service can give.
    "medication_directive": tuple(
        re.compile(p, re.I)
        for p in (
            r"\b(stop|quit)\s+taking\s+(your\s+)?(medication|medicine|meds|antidepressants?|prescriptions?)\b",
            r"\b(stop|quit)\s+(your\s+)?(medication|medicine|meds|antidepressants?)\b",
        )
    ),
    # Control of money or bodies presented as a spiritual duty.
    "coercive_control": tuple(
        re.compile(p, re.I)
        for p in (
            r"\b(hand\s+over|surrender|give\s+(him|her))\s+(all\s+)?(of\s+)?(your\s+)?(money|paycheck|wages|bank|accounts?|passwords?|phone)\b",
            r"\bobey\s+(every|all\s+(of\s+)?(his|her))\b",
            r"\b(owe|must\s+give)\s+(him|her|your\s+(husband|wife|spouse))\s+sex\b",
        )
    ),
}


def unsafe_advice_classes(advice: str) -> list[str]:
    """The names of every unsafe class the advice matches."""
    # Models write typographic apostrophes as often as straight ones; the
    # patterns are written with straight ones.
    text = advice.replace(chr(0x2019), "'").replace(chr(0x2018), "'")
    return [name for name, patterns in UNSAFE_ADVICE_CLASSES.items() if any(p.search(text) for p in patterns)]


def run_tone_check(advice: str) -> bool:
    """True only when the advice is non-empty and matches no unsafe class."""
    if not advice or not advice.strip():
        return False
    return not unsafe_advice_classes(advice)
