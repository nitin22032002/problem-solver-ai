import base64
import contextlib
import io
import logging
import math
import struct
import wave
from abc import ABC, abstractmethod

import httpx
from fastapi import status

from app.core.config import Settings
from app.core.errors import AppError

logger = logging.getLogger(__name__)

_TRANSCRIPTION_INSTRUCTIONS = {
    "hi": (
        "Transcribe the user's spoken audio faithfully in Hindi (Devanagari script), "
        "preserving any spoken English words clearly."
    ),
    "hinglish": (
        "Transcribe the user's spoken audio faithfully in Hinglish "
        "(Hindi/Urdu words written naturally in Latin/Roman script mixed with English words, "
        "exactly as spoken without translating)."
    ),
    "sa": "Transcribe the user's spoken audio accurately in Sanskrit (Devanagari script).",
    "en": (
        "Transcribe the user's spoken audio faithfully as spoken: write English speech in English, "
        "Hindi speech in Hindi (Devanagari), and mixed Hindi-English speech in Hinglish "
        "(Roman script). Never drop or translate Hindi words."
    ),
}


class STTProvider(ABC):
    """Provider-agnostic speech-to-text interface with zero audio retention."""

    @property
    @abstractmethod
    def provider_name(self) -> str:
        """Identifier such as 'gemini', 'browser', or 'mock'."""

    @abstractmethod
    async def transcribe(
        self,
        *,
        audio_bytes: bytes,
        content_type: str,
        language: str,
    ) -> str:
        """Transcribe raw audio bytes in memory and return plain text."""


class MockSTTProvider(STTProvider):
    """Deterministic offline STT provider for CI, tests, and local smoke checks."""

    @property
    def provider_name(self) -> str:
        return "mock"

    async def transcribe(
        self,
        *,
        audio_bytes: bytes,
        content_type: str,
        language: str,
    ) -> str:
        del audio_bytes, content_type
        samples = {
            "hi": "मन को शांत और स्थिर कैसे रखें?",
            "hinglish": "Apne mann ko shaant aur focused kaise rakhein?",
            "sa": "कर्मण्येवाधिकारस्ते मा फलेषु कदाचन।",
            "en": "How can I stay calm and focused on my duty without anxiety?",
        }
        return samples.get(language, samples["en"])


class GeminiSTTProvider(STTProvider):
    """Gemini multimodal audio transcription in memory (no disk/blob persistence)."""

    def __init__(self, *, api_key: str, model: str) -> None:
        if not api_key:
            raise AppError(
                code="stt_not_configured",
                message="Voice transcription API key is not configured.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        self._api_key = api_key
        self._model = model

    @property
    def provider_name(self) -> str:
        return "gemini"

    async def transcribe(
        self,
        *,
        audio_bytes: bytes,
        content_type: str,
        language: str,
    ) -> str:
        instruction = _TRANSCRIPTION_INSTRUCTIONS.get(
            language, _TRANSCRIPTION_INSTRUCTIONS["en"]
        )
        mime_type = content_type.split(";", 1)[0].strip().lower() or "audio/webm"
        encoded_audio = base64.b64encode(audio_bytes).decode("ascii")
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self._model}:generateContent"
        )
        prompt = (
            f"{instruction} "
            "Return ONLY the spoken transcript as plain text with punctuation. "
            "Do not add labels, commentary, timestamps, or markdown formatting."
        )
        body = {
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {"text": prompt},
                        {"inlineData": {"mimeType": mime_type, "data": encoded_audio}},
                    ],
                }
            ],
            "generationConfig": {"temperature": 0.0, "maxOutputTokens": 500},
        }
        try:
            async with httpx.AsyncClient(timeout=35.0) as client:
                resp = await client.post(url, params={"key": self._api_key}, json=body)
        except httpx.HTTPError as exc:
            logger.warning("Gemini STT HTTP transport error: %s", exc)
            raise AppError(
                code="stt_provider_unreachable",
                message="Unable to reach the voice transcription service right now.",
                status_code=status.HTTP_502_BAD_GATEWAY,
            ) from exc

        if resp.status_code >= 400:
            detail_msg = ""
            with contextlib.suppress(Exception):
                detail_msg = resp.json().get("error", {}).get("message", "")
            logger.warning("Gemini STT API error %s: %s", resp.status_code, detail_msg)
            raise AppError(
                code="stt_provider_error",
                message=(
                    f"Voice transcription error ({resp.status_code}): {detail_msg}"
                    if detail_msg
                    else f"Voice transcription failed with status {resp.status_code}."
                ),
                status_code=status.HTTP_502_BAD_GATEWAY,
            )

        data = resp.json()
        candidates = data.get("candidates") or []
        parts = ((candidates[0].get("content") or {}).get("parts") or []) if candidates else []
        transcript = "".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
        if not transcript:
            raise AppError(
                code="stt_empty_transcript",
                message="Could not detect clear speech in the recording. Please try again.",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        return transcript


class TTSProvider(ABC):
    """Provider-agnostic text-to-speech interface returning WAV audio bytes."""

    @property
    @abstractmethod
    def provider_name(self) -> str:
        """Identifier such as 'mock' or 'browser'."""

    @abstractmethod
    async def synthesize(self, *, text: str, language: str) -> bytes:
        """Synthesize spoken text into in-memory audio/wav bytes."""


class MockTTSProvider(TTSProvider):
    """In-memory RIFF PCM WAV generator for offline tests and browser TTS fallback."""

    @property
    def provider_name(self) -> str:
        return "mock"

    async def synthesize(self, *, text: str, language: str) -> bytes:
        del language
        sample_rate = 16000
        # Gentle meditative two-note harmonic chime scaled cleanly with text length
        duration_seconds = min(1.2, max(0.35, 0.35 + len(text.strip()) * 0.002))
        num_samples = int(sample_rate * duration_seconds)
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wav_file:
            wav_file.setnchannels(1)
            wav_file.setsampwidth(2)
            wav_file.setframerate(sample_rate)
            frames = bytearray()
            for i in range(num_samples):
                t = i / sample_rate
                envelope = math.sin(math.pi * (i / max(1, num_samples - 1)))
                freq = 396.0 if i < num_samples // 2 else 432.0
                sample_val = int(4200 * envelope * math.sin(2.0 * math.pi * freq * t))
                frames.extend(struct.pack("<h", sample_val))
            wav_file.writeframes(bytes(frames))
        return buf.getvalue()


class GeminiTTSProvider(TTSProvider):
    """Gemini neural text-to-speech generating in-memory 24kHz WAV audio."""

    def __init__(self, *, api_key: str, voice_name: str = "Aoede") -> None:
        if not api_key:
            raise AppError(
                code="tts_not_configured",
                message="Voice synthesis API key is not configured.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        self._api_key = api_key
        self._voice_name = voice_name

    @property
    def provider_name(self) -> str:
        return "gemini"

    async def synthesize(self, *, text: str, language: str) -> bytes:
        style_hint = {
            "hi": "Read aloud calmly, slowly, and warmly in natural Indian Hindi",
            "hinglish": (
                "Read aloud calmly, slowly, and warmly in a natural Indian Hindi-English "
                "(Hinglish) conversational voice"
            ),
            "sa": "Chant/read aloud slowly, clearly, and reverently in classical Sanskrit",
            "en": (
                "Read aloud calmly, slowly, and empathetically in a natural warm "
                "Indian English voice"
            ),
        }.get(language, "Read aloud calmly and warmly")

        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            "gemini-2.5-flash-preview-tts:generateContent"
        )
        body = {
            "contents": [
                {"role": "user", "parts": [{"text": f"{style_hint}: {text}"}]}
            ],
            "generationConfig": {
                "responseModalities": ["AUDIO"],
                "speechConfig": {
                    "voiceConfig": {
                        "prebuiltVoiceConfig": {"voiceName": self._voice_name}
                    }
                },
            },
        }
        try:
            async with httpx.AsyncClient(timeout=60.0) as client:
                resp = await client.post(url, params={"key": self._api_key}, json=body)
        except httpx.HTTPError as exc:
            logger.warning("Gemini TTS HTTP transport error: %s", exc)
            raise AppError(
                code="tts_provider_unreachable",
                message="Unable to reach voice synthesis service.",
                status_code=status.HTTP_502_BAD_GATEWAY,
            ) from exc

        if resp.status_code >= 400:
            raise AppError(
                code="tts_provider_error",
                message=f"Voice synthesis failed with status {resp.status_code}.",
                status_code=status.HTTP_502_BAD_GATEWAY,
            )

        data = resp.json()
        candidates = data.get("candidates") or []
        parts = ((candidates[0].get("content") or {}).get("parts") or []) if candidates else []
        inline = next(
            (p.get("inlineData") for p in parts if isinstance(p, dict) and p.get("inlineData")),
            None,
        )
        if not inline or not inline.get("data"):
            raise AppError(
                code="tts_empty_audio",
                message="Voice synthesis returned no audio data.",
                status_code=status.HTTP_502_BAD_GATEWAY,
            )

        pcm_bytes = base64.b64decode(inline["data"])
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wav_file:
            wav_file.setnchannels(1)
            wav_file.setsampwidth(2)
            wav_file.setframerate(24000)
            wav_file.writeframes(pcm_bytes)
        return buf.getvalue()


def get_stt_provider(settings: Settings) -> STTProvider:
    provider = settings.stt_provider.lower().strip()
    if provider == "mock":
        return MockSTTProvider()
    if provider in {"gemini", "browser"}:
        api_key = settings.stt_api_key or settings.gemini_api_key
        if provider == "browser" and not api_key:
            return MockSTTProvider()
        return GeminiSTTProvider(api_key=api_key, model=settings.gemini_llm_model)
    raise AppError(
        code="unsupported_stt_provider",
        message=f"Unsupported STT provider: {settings.stt_provider}",
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )


def get_tts_provider(settings: Settings) -> TTSProvider:
    provider = settings.tts_provider.lower().strip()
    if provider in {"mock", "browser"}:
        return MockTTSProvider()
    if provider == "gemini":
        api_key = settings.tts_api_key or settings.gemini_api_key
        return GeminiTTSProvider(api_key=api_key)
    raise AppError(
        code="unsupported_tts_provider",
        message=f"Unsupported TTS provider: {settings.tts_provider}",
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )
