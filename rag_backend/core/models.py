from typing import List

from pydantic import BaseModel, Field

# The longest message the service will take. A counseling message longer than
# this is rare, and an unbounded one is a cost and prompt-stuffing risk.
MAX_QUERY_CHARS = 4000


# LLM output schema, enforced through `instructor`.
class CounselingResponse(BaseModel):
    verses_cited: List[str] = Field(
        description="Book, chapter and verse of each passage quoted, e.g. 'Ephesians 5:25'. Empty if none."
    )
    exact_quotes: List[str] = Field(
        description="For each entry in verses_cited, in the same order, the words quoted from that verse, copied exactly."
    )
    pastoral_advice: str = Field(description="The compassionate advice provided to the user.")


class QueryRequest(BaseModel):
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
