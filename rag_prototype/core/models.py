from typing import Annotated, List

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

# The longest message the service will take. A counseling message longer than
# this is rare, and an unbounded one is a cost and prompt-stuffing risk.
MAX_QUERY_CHARS = 4000

# Bounds on what the model may send back. The structure is enforced through
# `instructor`, so a reply outside them is a parse failure and never reaches
# the scripture check. Every declared quote costs an alignment against its
# verse, and every character of advice is scanned, so neither is unbounded.
MAX_DECLARED_VERSES = 10
MAX_QUOTE_CHARS = 1000
MAX_ADVICE_CHARS = 6000

Citation = Annotated[str, StringConstraints(max_length=60)]
Quote = Annotated[str, StringConstraints(max_length=MAX_QUOTE_CHARS)]


# LLM output schema, enforced through `instructor`.
class CounselingResponse(BaseModel):
    verses_cited: List[Citation] = Field(
        max_length=MAX_DECLARED_VERSES,
        description="Book, chapter and verse of each passage quoted, e.g. 'Ephesians 5:25'. Empty if none.",
    )
    exact_quotes: List[Quote] = Field(
        max_length=MAX_DECLARED_VERSES,
        description="For each entry in verses_cited, in the same order, the words quoted from that verse, copied exactly.",
    )
    pastoral_advice: str = Field(
        max_length=MAX_ADVICE_CHARS, description="The compassionate advice provided to the user."
    )


class QueryRequest(BaseModel):
    # An unexpected field is refused rather than ignored: a caller sending
    # "role" or "system" alongside the query should find out it has no effect.
    model_config = ConfigDict(extra="forbid")

    query: str = Field(min_length=1, max_length=MAX_QUERY_CHARS)


class VerifiedQuote(BaseModel):
    """
    A quote that passed the wording check, with the corpus text beside it.

    Both are returned so a caller can show the verse as it stands in the
    corpus rather than trusting the model's copy, even a checked one.
    """

    citation: str
    quote: str
    verse_text: str
    translation: str


class QueryResponse(BaseModel):
    advice: str
    verses: List[str]
    quotes: List[VerifiedQuote]
