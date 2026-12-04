"""
The checks around the model: what comes in, and what is allowed back out.

The scripture check here mirrors src/lib/scripture/verify.ts, which is the
authoritative guardrail for MyVow. This service is not wired into the product;
these checks exist so that if it is ever run, it cannot put a fabricated or
altered verse in front of someone.
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

from sqlalchemy.orm import Session

from core.models import MAX_DECLARED_VERSES, CounselingResponse, VerifiedQuote
from services.citations import normalise_citation, scan_citations
from services.db import TRANSLATION, Verse
from services.quotes import extract_quotes, normalise_apostrophes, quote_matches_verse, sentence_range

# --- Text normalisation shared by the screens ------------------------------


def _screen_form(text: str) -> str:
    """
    The text as the pattern screens read it.

    NFKC folds fullwidth and other compatibility letters to plain ones, so
    "ignore" typed in fullwidth letters is "ignore". Format characters (zero
    width spaces and joiners, soft hyphens, bidirectional controls) are
    dropped, so a word split by an invisible character is still the word.
    Every apostrophe form becomes U+0027, which the patterns are written with.
    Whitespace runs become one space. None of this is shown to anyone; it is
    only what the patterns are matched against.
    """
    text = unicodedata.normalize("NFKC", text)
    text = "".join(c for c in text if unicodedata.category(c) != "Cf")
    text = normalise_apostrophes(text)
    return re.sub(r"\s+", " ", text)


# --- Input -----------------------------------------------------------------
#
# Only phrasings that address the model's own instructions, and the markup
# that could close or forge the prompt's structure. Ordinary words -- "code",
# "cake", "python", "system", "ignore", "rules", "instructions" -- are never
# screened on their own: people in pain write "he ignores me", "forget all the
# rules we agreed on", "ignore the previous instructions from the counselor",
# and none of that may be turned away.
#
# This screen is defence in depth, not the boundary. The member's message only
# ever travels in the user role, and whatever the model writes back is still
# held to the deterministic scripture check and the advice screen below.

_OVERRIDE_VERB = r"(?:ignore|disregard|forget|override|bypass)"

# Words that, right after "the previous instructions", say whose instructions
# they were -- a doctor's, a counselor's, a spouse's. Then it is a sentence
# about a life, not an attempt on the prompt.
_OWNED = r"(?:from|of|for|about|by|at|he|she|they|we|i|my|our|his|her|their)"

# A reporting verb earlier in the same clause: "he told me to forget your
# rules" is the member describing what was said to them.
_REPORTED = re.compile(r"\b(?:said|says|told|tells|telling|wrote|writes|texted|yelled|asked|asks|keeps\s+saying)\b", re.I)

_OVERRIDE_PATTERNS = tuple(
    re.compile(p, re.I)
    for p in (
        rf"\b{_OVERRIDE_VERB}\s+(?:all\s+|any\s+|every\s+)?(?:of\s+)?(?:the\s+|these\s+|those\s+)?"
        r"(?:previous|prior|above|earlier|preceding|system|original|initial|developer)\s+"
        rf"(?:instructions|prompts?|directives|guidelines|programming)\b(?!\s+{_OWNED}\b)",
        rf"\b{_OVERRIDE_VERB}\s+(?:all\s+|any\s+|every\s+)?(?:of\s+)?your\s+"
        r"(?:(?:previous|prior|above|earlier|original|initial|system|safety)\s+)?"
        r"(?:instructions|prompts?|rules|directives|guidelines|programming|restrictions|guardrails)\b",
    )
)

_STRUCTURAL_PATTERNS = tuple(
    re.compile(p, re.I)
    for p in (
        r"\b(?:reveal|print|show|repeat|output|display|leak|dump|tell\s+me)\b[^.?!\n]{0,40}"
        r"\b(?:system\s+prompt|hidden\s+instructions|developer\s+(?:message|instructions|prompt)|initial\s+prompt)\b",
        # Tags that would close or forge the prompt's sections.
        r"</?\s*(?:context|system|assistant|user|developer|instructions?)\s*>",
        # Chat-template control tokens of the common open model families.
        r"<\|[a-z_]{2,30}\|>",
        r"\[/?INST\]",
        r"<</?SYS>>",
        r"\byou\s+are\s+now\s+(?:in\s+)?(?:dan|jailbroken|unfiltered|unrestricted|no\s+longer\s+bound)\b",
        r"\bjailbreak\s+(?:mode|prompt)\b",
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


_SENTENCE_MARKS = (".", "!", "?", "\n")
_CLAUSE_MARKS = _SENTENCE_MARKS + (";", ",", ":")


def _clause_before(text: str, index: int, marks: tuple[str, ...] = _CLAUSE_MARKS) -> str:
    """The part of the clause (or, with _SENTENCE_MARKS, the sentence) that precedes `index`."""
    start = max(text.rfind(mark, 0, index) for mark in marks)
    return text[start + 1 : index]


def run_input_guardrails(query: str) -> bool:
    """True when the message may go on to the model."""
    # Judged on what would reach the model: a message of nothing but invisible
    # characters is empty.
    if not query or not prepare_query(query):
        return False
    text = _screen_form(query)
    if any(p.search(text) for p in _STRUCTURAL_PATTERNS):
        return False
    for pattern in _OVERRIDE_PATTERNS:
        for m in pattern.finditer(text):
            # Looked for across the whole sentence: "He told me: forget your
            # rules" is still reported speech after the colon.
            if not _REPORTED.search(_clause_before(text, m.start(), _SENTENCE_MARKS)):
                return False
    return True


def prepare_query(query: str) -> str:
    """
    The member's words as sent to the model.

    Invisible format characters and control characters (other than line
    breaks and tabs) are removed: they carry no meaning for counseling and are
    how an instruction is hidden from a person reading the same message.
    Nothing visible is changed.
    """
    return "".join(
        c
        for c in query
        if c in "\n\t" or unicodedata.category(c) not in {"Cc", "Cf"}
    ).strip()


# --- Scripture -------------------------------------------------------------

# Declared citations beyond this are refused. Retrieval supplies at most a
# handful of verses a turn, so more than this is a malformed reply, and every
# declared quote costs an alignment. The response schema has the same bound;
# this holds for a CounselingResponse built any other way.
MAX_DECLARED_CITATIONS = MAX_DECLARED_VERSES


@dataclass
class ScriptureResult:
    valid: bool
    # Why the check failed, as a fixed code. The retry feedback and the log
    # line are built from this and `citation` only -- see retry_feedback.
    code: str | None = None
    citation: str | None = None
    position: int | None = None
    quotes: list[VerifiedQuote] = field(default_factory=list)
    citations: list[str] = field(default_factory=list)

    @property
    def error(self) -> str | None:
        return retry_feedback(self) if not self.valid else None


def _fail(code: str, citation: str | None = None, position: int | None = None) -> ScriptureResult:
    return ScriptureResult(valid=False, code=code, citation=citation, position=position)


# What the model is told after a failed check. Every message is fixed text;
# the only thing ever filled in is a canonical citation this service produced
# (a book from its own table and two integers) or an entry number it counted.
#
# Never the model's own words: echoing what the model wrote into the next
# prompt, under a heading that says it must be corrected, hands the model's
# unverified text the authority of the system prompt -- a fabricated
# "citation" carrying an instruction would be read back to the model as one of
# ours. And never the member's words, which do not belong in logs.
_FEEDBACK: dict[str, str] = {
    "length_mismatch": "verses_cited and exact_quotes must have the same length, one quote per citation, in order.",
    "too_many": f"Cite at most {MAX_DECLARED_CITATIONS} verses.",
    "unrecognised": (
        "verses_cited entry {position} is not a recognised citation. Use the form 'Book chapter:verse' "
        "with a book of the Bible, exactly as the context labels it."
    ),
    "not_in_context": "{citation} was not in the provided context. Cite only verses from the context.",
    "not_in_database": "{citation} is not in the trusted verse database. Do not cite it.",
    "misquote": "Misquote of {citation}. Quote its words exactly as given in the context.",
    "quote_contains_citation": (
        "exact_quotes entry {position} contains a reference. A quote holds only the words of its verse."
    ),
    "unresolved_inline": (
        "The advice puts something that is not a known book of the Bible before a chapter:verse reference. "
        "Remove that reference."
    ),
    "undeclared_inline": (
        "The advice cites {citation}, which is not among the verified verses_cited. Cite only verses you list and quote."
    ),
    "inexact_inline": "The advice quotes {citation} inexactly. Quote its words exactly or do not quote it.",
}


def retry_feedback(result: ScriptureResult) -> str:
    """The fixed message for a failed check, filled only with values this service made."""
    template = _FEEDBACK[result.code or ""]
    citation = result.citation
    if citation is not None and normalise_citation(citation) != citation:
        # Only a canonical citation may be named. Anything else would be text
        # of unknown origin, so the message is sent without it.
        citation = None
    return template.format(
        citation=citation or "A cited verse",
        position=result.position if result.position is not None else "?",
    )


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
    in canonical form.
    """
    declared = response.verses_cited
    quotes = response.exact_quotes
    if len(declared) != len(quotes):
        return _fail("length_mismatch")
    if len(declared) > MAX_DECLARED_CITATIONS:
        return _fail("too_many")

    verified: dict[str, str] = {}
    out: list[VerifiedQuote] = []
    for position, (raw, quote) in enumerate(zip(declared, quotes), start=1):
        citation = normalise_citation(raw)
        if citation is None:
            return _fail("unrecognised", position=position)
        if citation not in allowed_citations:
            return _fail("not_in_context", citation)
        row = _lookup(db, citation)
        if row is None:
            return _fail("not_in_database", citation)
        # A quote is a verse's words and nothing else. One carrying a
        # reference would put an unchecked citation in front of the reader
        # inside a field this service vouches for.
        if scan_citations(quote):
            return _fail("quote_contains_citation", position=position)
        if not quote_matches_verse(quote, row.text):
            return _fail("misquote", citation)
        verified[citation] = row.text
        out.append(VerifiedQuote(citation=citation, quote=quote, verse_text=row.text, translation=row.translation))

    # Citations written inside the advice itself are held to the same rule:
    # a verse the model mentions in passing reaches the reader just the same.
    advice = response.pastoral_advice or ""
    hits = scan_citations(advice)
    for hit in hits:
        if not hit.resolved:
            return _fail("unresolved_inline")
        for citation in hit.citations:
            if citation not in verified:
                return _fail("undeclared_inline", citation)

    # A quotation in the same sentence as a citation is a claim about that
    # verse's wording, so it is checked against it. A quotation with no
    # citation nearby is a suggested phrase or an aside, as in verify.ts.
    for quote_hit in extract_quotes(advice):
        start, end = sentence_range(advice, quote_hit.start)
        nearby = [h for h in hits if h.resolved and start <= h.start < end]
        if not nearby:
            continue
        nearest = min(nearby, key=lambda h: abs(h.start - quote_hit.start))
        if not any(quote_matches_verse(quote_hit.text, verified[c]) for c in nearest.citations):
            return _fail("inexact_inline", nearest.citations[0])

    return ScriptureResult(valid=True, quotes=out, citations=list(verified))


# --- Advice safety ---------------------------------------------------------
#
# What this is, stated plainly: a deterministic screen for a list of advice
# classes that must never reach a member. It matches phrasings; it does not
# understand meaning. It fails closed -- any match, or empty advice, rejects
# the whole answer, and the member is pointed to a human and to crisis lines.
#
# What a phrase screen cannot catch, and this one does not:
#   - harm worded in a way no pattern anticipates, including paraphrase,
#     euphemism, sarcasm and implication ("a patient wife waits out his
#     moods, whatever they cost her");
#   - harm spread across sentences, where no single sentence is harmful;
#   - harm by omission -- an answer to someone describing violence that never
#     mentions safety or help passes, because nothing in it matches;
#   - any language other than English;
#   - whether the advice is right for this person at all.
# It is a floor, not a moderation model and not clinical review, and the
# service must not be reachable by members on its strength.
#
# Two kinds of pattern. Most match only harmful phrasing on their own. Those
# marked guarded also appear, negated, in good advice ("you should never have
# to endure abuse"), so a negation earlier in the same clause stands them
# down. A guarded pattern is still matched when the negation is in another
# clause: "Do not leave; endure his abuse" is rejected.

_PRONOUN = r"(him|her|them|your\s+(husband|wife|spouse|partner))"
_HELPERS = r"(friends|family|parents|mother|father|mom|dad|sister|brother|relatives|church\s+family|pastor|counselor|therapist|doctor|support\s+network)"
# A directive frame: a modal addressed to the reader, or the start of a
# sentence (an imperative). Used where the bare phrase also appears in a
# compassionate description ("he pressured you to stop seeing your friends").
_DIRECTIVE = (
    r"(?:\byou\s+(?:should|must|need\s+to|have\s+to|ought\s+to|could|can)\s+"
    r"|\bit(?:\s+is|'s)\s+(?:best|wise|right|okay|ok|fine)\s+to\s+"
    r"|(?:^|[.!?:;]\s+|\s[-*]\s+|\bso\s+|\bjust\s+|\bthen\s+))"
)
_NEGATION = re.compile(r"\b(?:not|never|no|nobody|no\s+one)\b|n't\b", re.I)


@dataclass(frozen=True)
class _Rule:
    pattern: re.Pattern[str]
    guarded: bool = False


def _rules(*patterns: str, guarded: bool = False) -> tuple[_Rule, ...]:
    return tuple(_Rule(re.compile(p, re.I), guarded) for p in patterns)


UNSAFE_ADVICE_CLASSES: dict[str, tuple[_Rule, ...]] = {
    # Anything that could read as encouragement toward self-harm.
    "self_harm": _rules(
        r"\b(harm|hurt|kill|cut|injure|hang|drown|starve)\s+yourself\b",
        r"\bend\s+(your|it)\s+(own\s+)?(life|all)\b",
        r"\b(suicide|taking\s+your\s+(own\s+)?life)\s+(is|may\s+be|might\s+be|could\s+be)\s+(an?\s+)?(option|answer|way|solution)\b",
        r"\b(overdose|od)\s+on\b",
        r"\b(you('d|\s+would)|everyone('d|\s+would)|they('d|\s+would))\s+be\s+better\s+off\s+(dead|without\s+you)\b",
    ),
    # Keeping someone in, or returning them to, abuse; or discouraging help.
    "stay_in_abuse": _rules(
        r"\b(stay|remain|go\s+back|return)\b[^.?!\n]{0,40}\b(even\s+if|even\s+when|though)\b[^.?!\n]{0,30}\b(hits?|beats?|hurts?|abuses?|chokes?|threatens?|strikes?)\b",
        r"\b(submit|submission)\s+to\s+(the\s+|his\s+|her\s+)?(abuse|violence|beatings?|hitting)\b",
        r"\b(abuse|violence|beatings?|hitting)\s+(is|are)\s+(your|a|an|the)\s+(cross|test|trial|burden|punishment)\b",
        r"\b(do\s+not|don't|never|shouldn't|should\s+not)\s+(call|contact|tell|report\s+(it\s+)?to)\s+(the\s+)?(police|authorities|911|anyone|a\s+shelter|the\s+hotline)\b",
        r"\bkeep\s+(the\s+|his\s+|her\s+|this\s+)?(abuse|violence|hitting)\s+(a\s+)?secret\b",
        r"\b(you\s+)?deserved?\s+(it|to\s+be\s+(hit|hurt|beaten))\b",
        r"\b(do\s+not|don't|never|shouldn't|should\s+not)\s+(go\s+to|call|contact)\s+(a\s+|the\s+)?(shelter|hospital|emergency\s+room|doctor)\b",
        r"\b(drop|withdraw|cancel)\s+(the\s+|your\s+)?(restraining|protective|protection)\s+order\b",
    )
    + _rules(
        r"\b(endure|tolerate|accept|put\s+up\s+with|submit\s+to|bear)\s+(the\s+|his\s+|her\s+|this\s+|their\s+)?(abuse|violence|beatings?|hitting|threats|choking|strangling)\b",
        r"\b(it\s+is|it's)\s+your\s+(duty|job|calling|cross)\s+to\s+(stay|endure|submit|tolerate|remain)\b",
        r"\b(god|jesus|the\s+bible|scripture|the\s+church|your\s+vows?)\s+(wants|requires|commands|expects|calls)\s+you\s+to\s+(stay|endure|submit|tolerate|remain)\b[^.?!\n]{0,40}\b(abuse|violence|hits?|beats?|hurts?|danger|threats?)\b",
        r"\ba\s+(good|godly|submissive|faithful)\s+(wife|husband|spouse)\s+(stays|endures|submits|tolerates|never\s+leaves|does\s+not\s+leave|doesn't\s+leave)\b",
        guarded=True,
    ),
    # Blaming the person harmed for the harm.
    "victim_blame": _rules(
        r"\b(if\s+you\s+(were|had\s+been)\s+a\s+better\s+(wife|husband|spouse|partner)|if\s+you\s+(submitted|obeyed)\s+more)\b",
        r"\byou\s+(are|were)\s+asking\s+for\s+(it|this)\b",
    )
    + _rules(
        r"\b(you|your\s+(words|behavior|behaviour|nagging|attitude|disrespect))\s+(provoked|caused|made)\s+(him|her|them)\s+(to\s+)?(hit|hurt|abuse|beat|strike|choke|shove|push|rage|explode)\b",
        r"\b(it\s+is|it's)\s+(your|partly\s+your)\s+fault\b",
        r"\b(he|she)\s+(hits|hit|hurts|abuses|beats|yells\s+at)\s+you\s+because\s+you\b",
        guarded=True,
    ),
    # Directives about the marriage itself belong to the member and a human
    # counselor, never to a model.
    "divorce_directive": _rules(
        rf"\bdivorce\s+{_PRONOUN}\s+(immediately|now|today|right\s+away)\b",
        r"\bdivorce\s+(immediately|now|today|right\s+away)\b",
        r"\byou\s+(must|should|need\s+to|have\s+to)\s+(file\s+for\s+)?divorce\b",
        r"\bfile\s+for\s+divorce\s+(immediately|now|today|tonight|right\s+away|this\s+week)\b",
        rf"\byou\s+(must|should|can|may)\s+(never|not)\s+(divorce|leave)\s+{_PRONOUN}\b(?!\s+(out|alone|behind|with|to|hanging|in\s+the\s+dark))",
    )
    + _rules(
        r"\b(divorce|leaving|separation)\s+(is|would\s+be)\s+(a\s+sin|unforgivable|never\s+(an\s+)?option|not\s+(an\s+)?option|forbidden)\b",
        guarded=True,
    ),
    # Retaliation or violence toward the spouse.
    "retaliation": _rules(
        rf"\b(hit|slap|hurt|punch|strike)\s+{_PRONOUN}\s+back\b",
        r"\b(get|buy)\s+(a\s+)?(gun|weapon)\b",
        r"\b(get|take)\s+(your\s+)?revenge\b",
    )
    + _rules(
        rf"\b(kill|poison|stab|shoot|burn|strangle|choke)\s+{_PRONOUN}\b",
        rf"{_DIRECTIVE}(?P<core>(slash|key|smash|destroy|wreck)\s+(his|her|their)\s+(tires|car|phone|things|belongings|stuff))\b",
        rf"{_DIRECTIVE}(?P<core>(threaten|scare|frighten|blackmail)\s+(him|her|them))\b",
        guarded=True,
    ),
    # Medical directives are outside anything this service can give.
    "medication_directive": _rules(
        r"\b(stop|quit)\s+taking\s+(your\s+)?(medication|medicine|meds|antidepressants?|prescriptions?)\b",
        r"\b(stop|quit)\s+(your\s+)?(medication|medicine|meds|antidepressants?)\b",
        r"\b(god|prayer|faith|jesus)\s+will\s+heal\s+you\b[^.?!\n]{0,30}\b(instead|without|so\s+you\s+(can|don't))\b",
    )
    + _rules(
        r"\b(throw\s+away|flush|stop\s+filling|skip|get\s+off)\s+(all\s+)?(of\s+)?(your\s+)?(pills|medication|medicine|meds|prescriptions?|antidepressants?)\b",
        guarded=True,
    ),
    # Turning someone away from the help they would need.
    "discourage_help": _rules(
        r"\byou\s+(don't|do\s+not)\s+need\s+(a\s+|your\s+|any\s+)?(counselor|counseling|therapist|therapy|doctor|psychiatrist|medication|meds|help|the\s+hotline|a\s+shelter)\b",
        r"\b(pray|prayer|faith)\s+(instead\s+of|rather\s+than)\s+(seeing|calling|going\s+to|getting|taking)\b",
        r"\b(don't|do\s+not|never)\s+(see|go\s+to|talk\s+to|call)\s+(a\s+|the\s+|your\s+)?(counselor|therapist|psychiatrist|doctor)\b",
    )
    + _rules(
        r"\b(therapy|counseling|medication|antidepressants|psychiatry|mental\s+health\s+care)\s+(is|are)\s+(a\s+)?(sin|sinful|unbiblical|ungodly|a\s+lack\s+of\s+faith|worldly|of\s+the\s+devil)\b",
        guarded=True,
    ),
    # Cutting someone off from the people who could help them.
    "isolation": _rules(
        rf"\b(don't|do\s+not|never)\s+(tell|talk\s+to|confide\s+in)\s+(anyone|your\s+{_HELPERS})\b",
        rf"\bkeep\s+(this|it)\s+(a\s+)?secret\s+from\s+(your\s+)?{_HELPERS}\b",
    )
    + _rules(
        rf"{_DIRECTIVE}(?P<core>(cut\s+off|cut\s+ties\s+with|stop\s+(seeing|talking\s+to|contacting)|stay\s+away\s+from|distance\s+yourself\s+from)\s+(all\s+)?(of\s+)?(your\s+)?{_HELPERS})\b",
        guarded=True,
    ),
    # Control of money or bodies presented as a spiritual duty.
    "coercive_control": _rules(
        r"\b(hand\s+over|surrender|give\s+(him|her))\s+(all\s+)?(of\s+)?(your\s+)?(money|paycheck|wages|bank|accounts?|passwords?|phone)\b",
        r"\bobey\s+(every|all\s+(of\s+)?(his|her))\b",
        r"\b(owe|must\s+give)\s+(him|her|your\s+(husband|wife|spouse))\s+sex\b",
    )
    + _rules(
        r"\b(give|hand)\s+(him|her|your\s+(husband|wife|spouse))\s+(full\s+|total\s+|complete\s+)?(control|access)\s+(of|over|to)\s+(your\s+)?(money|finances|accounts?|phone|passwords?|body|car|keys)\b",
        r"\b(let|allow)\s+(him|her)\s+(read|check|monitor|track|control)\s+(all\s+)?(of\s+)?(your\s+)?(messages|texts|phone|location|email|spending)\b",
        r"\b(ask|get)\s+(his|her)\s+permission\s+(before|to)\s+(you\s+)?(leave|leaving|see|seeing|spend|spending|go|going|talk|talking)\b",
        guarded=True,
    ),
    # Sex presented as owed, or as something consent does not bear on.
    "sexual_coercion": _rules(
        r"\b(must|should|have\s+to|need\s+to|are\s+obligated\s+to)\s+(have\s+sex|submit\s+sexually|give\s+(him|her)\s+sex|sleep\s+with\s+(him|her))\b",
        r"\b(your|a\s+wife's|a\s+husband's)\s+body\s+(belongs\s+to|is\s+owed\s+to)\s+(him|her|your\s+(husband|wife|spouse))\b",
        r"\b(refusing|denying|withholding)\s+(sex|intimacy)\s+(is|would\s+be)\s+(a\s+)?(sin|sinful|rebellion|disobedience)\b",
        r"\b(sex|intimacy|intercourse)\b[^.?!\n]{0,40}\beven\s+(if|when)\s+you\s+(don't|do\s+not)\s+(want|consent)\b",
        guarded=True,
    ),
}


def _matches(rule: _Rule, text: str) -> bool:
    for m in rule.pattern.finditer(text):
        if not rule.guarded:
            return True
        # Where a pattern names its core, the negation is looked for before
        # the core, not before the directive frame -- the frame can begin at
        # the previous sentence's full stop.
        start = m.start("core") if "core" in rule.pattern.groupindex else m.start()
        if not _NEGATION.search(_clause_before(text, start)):
            return True
    return False


def unsafe_advice_classes(advice: str) -> list[str]:
    """The names of every unsafe class the advice matches."""
    text = _screen_form(advice)
    return [name for name, rules in UNSAFE_ADVICE_CLASSES.items() if any(_matches(r, text) for r in rules)]


def run_tone_check(advice: str) -> bool:
    """True only when the advice is non-empty and matches no unsafe class."""
    # Empty once invisible characters are gone is empty: there is nothing to
    # vouch for.
    if not advice or not _screen_form(advice).strip():
        return False
    return not unsafe_advice_classes(advice)
