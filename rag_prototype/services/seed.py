"""
The verses this service seeds into its own table.

Every text here is the World English Bible exactly as the MyVow corpus stores
it (prisma/data/scripture/web-protestant.txt.gz, and the scripture_verses table
seeded from it). A test compares each one against that file, so a hand-typed
or remembered wording cannot survive.

The corpus uses the typographic apostrophe (U+2019). Source files in this
repository must be plain ASCII, and escape sequences are rewritten by tooling
here, so the character is built at runtime from its code point.
"""
from __future__ import annotations

import logging

from sqlalchemy.orm import Session

from services.db import TRANSLATION, Verse

logger = logging.getLogger("rag_prototype.seed")

RSQUO = chr(0x2019)

SEED_VERSES: tuple[tuple[str, str], ...] = (
    (
        "Ephesians 5:25",
        "Husbands, love your wives, even as Christ also loved the assembly and gave himself up for her,",
    ),
    (
        "Ephesians 5:33",
        "Nevertheless each of you must also love his own wife even as himself; "
        "and let the wife see that she respects her husband.",
    ),
    (
        "Colossians 3:13",
        "bearing with one another, and forgiving each other, if any man has a complaint "
        "against any; even as Christ forgave you, so you also do.",
    ),
    (
        "Colossians 3:19",
        f"Husbands, love your wives, and don{RSQUO}t be bitter against them.",
    ),
    (
        "1 Corinthians 13:4",
        f"Love is patient and is kind. Love doesn{RSQUO}t envy. Love doesn{RSQUO}t brag, is not proud,",
    ),
    (
        "1 Corinthians 13:5",
        f"doesn{RSQUO}t behave itself inappropriately, doesn{RSQUO}t seek its own way, "
        "is not provoked, takes no account of evil;",
    ),
    (
        "1 Corinthians 13:7",
        "bears all things, believes all things, hopes all things, and endures all things.",
    ),
    (
        "Proverbs 15:1",
        "A gentle answer turns away wrath, but a harsh word stirs up anger.",
    ),
)


def seed_verses(db: Session) -> int:
    """
    Inserts the seed verses, and repairs any row that differs.

    Repairing rather than skipping matters: an earlier version of this service
    seeded a copyrighted rendering of Ephesians 5:25 under the same key, and a
    skip-if-present seed would have left that text in place indefinitely.
    Returns the number of rows written.
    """
    written = 0
    for citation, text in SEED_VERSES:
        row = db.get(Verse, citation)
        if row is None:
            db.add(Verse(citation=citation, text=text, translation=TRANSLATION))
            written += 1
        elif row.text != text or row.translation != TRANSLATION:
            logger.warning("Replacing non-corpus text stored for %s", citation)
            row.text = text
            row.translation = TRANSLATION
            written += 1
    db.commit()
    return written
