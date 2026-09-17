"""
Transcribes sermon audio with the same model and response shape as the app
(src/lib/sermons/ai.ts): verbose_json, for the duration as well as the text.
"""
import os

from openai import OpenAI

TRANSCRIPTION_MODEL = "whisper-1"


def _client() -> OpenAI:
    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        raise RuntimeError("OPENAI_API_KEY is not set.")
    return OpenAI(api_key=api_key)


def transcribe_audio(file_path: str, client_factory=_client):
    """Returns (text, duration_seconds or None)."""
    with open(file_path, "rb") as audio_file:
        result = client_factory().audio.transcriptions.create(
            model=TRANSCRIPTION_MODEL,
            file=audio_file,
            response_format="verbose_json",
        )
    text = getattr(result, "text", None)
    if not isinstance(text, str) or not text.strip():
        raise RuntimeError("Transcription returned no text.")
    duration = getattr(result, "duration", None)
    seconds = int(round(float(duration))) if isinstance(duration, (int, float)) and duration >= 0 else None
    return text, seconds
