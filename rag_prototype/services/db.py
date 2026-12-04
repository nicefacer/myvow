"""
This service's own verse table.

Nothing happens at import. The engine is created, and the table created, only
when startup asks for it with a URL that config.py has already checked is not
the app's. Creating tables at import is what made this module dangerous: any
process that merely imported it, with the app's environment loaded, would have
written a `verses` table into the app's database.
"""
from __future__ import annotations

from collections.abc import Iterator

from sqlalchemy import Column, String, create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, declarative_base, sessionmaker

# The only translation this service stores or checks against. The MyVow
# scripture corpus is the World English Bible, which is public domain;
# ESV, NIV, NASB and NKJV are copyrighted and are not in it.
TRANSLATION = "WEB"

Base = declarative_base()


class Verse(Base):
    """One verse, keyed by canonical citation, e.g. 'Ephesians 5:25'."""

    __tablename__ = "verses"
    citation = Column(String, primary_key=True, index=True)
    text = Column(String, nullable=False)
    translation = Column(String, nullable=False, default=TRANSLATION)


_engine: Engine | None = None
_session_factory: sessionmaker | None = None


def init_engine(database_url: str) -> Engine:
    global _engine, _session_factory
    connect_args = {"check_same_thread": False} if database_url.startswith("sqlite") else {}
    _engine = create_engine(database_url, connect_args=connect_args, pool_pre_ping=True)
    _session_factory = sessionmaker(autocommit=False, autoflush=False, bind=_engine)
    return _engine


def create_schema(engine: Engine) -> None:
    """The explicit startup step that creates the verse table if absent."""
    Base.metadata.create_all(bind=engine)


def open_session() -> Session:
    if _session_factory is None:
        raise RuntimeError("Database not initialised; the service startup step has not run.")
    return _session_factory()


def get_db() -> Iterator[Session]:
    db = open_session()
    try:
        yield db
    finally:
        db.close()


def dispose_engine() -> None:
    global _engine, _session_factory
    if _engine is not None:
        _engine.dispose()
    _engine = None
    _session_factory = None
