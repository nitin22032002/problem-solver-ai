from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Response, UploadFile, status

from app.ai.providers.voice import get_stt_provider, get_tts_provider
from app.core.config import Settings, get_settings
from app.core.dependencies import enforce_voice_rate_limit, get_current_user
from app.core.errors import AppError
from app.modules.auth.models import User
from app.modules.voice.schemas import (
    LanguageCode,
    VoiceCapabilitiesResponse,
    VoiceSynthesizeRequest,
    VoiceTranscribeResponse,
)

router = APIRouter(prefix="/voice", tags=["voice"])

_ALLOWED_AUDIO_MIME_TYPES = {
    "audio/webm",
    "audio/ogg",
    "audio/wav",
    "audio/x-wav",
    "audio/wave",
    "audio/mpeg",
    "audio/mp3",
    "audio/mp4",
    "audio/m4a",
    "audio/x-m4a",
    "audio/flac",
}


def _normalize_mime_type(content_type: str | None) -> str:
    return (content_type or "").split(";", 1)[0].strip().lower()


@router.get("/capabilities", response_model=VoiceCapabilitiesResponse)
async def get_voice_capabilities(
    settings: Annotated[Settings, Depends(get_settings)],
) -> VoiceCapabilitiesResponse:
    stt = settings.stt_provider.lower().strip()
    cloud_ready = stt in {"gemini", "browser"} and bool(
        settings.stt_api_key or settings.gemini_api_key
    )
    return VoiceCapabilitiesResponse(
        stt_provider=stt,
        tts_provider=settings.tts_provider.lower().strip(),
        cloud_stt_available=cloud_ready,
    )


@router.post(
    "/transcribe",
    response_model=VoiceTranscribeResponse,
    dependencies=[Depends(enforce_voice_rate_limit)],
)
async def transcribe_voice(
    audio: Annotated[UploadFile, File(...)],
    current_user: Annotated[User, Depends(get_current_user)],
    settings: Annotated[Settings, Depends(get_settings)],
    language: Annotated[LanguageCode, Form()] = "en",
) -> VoiceTranscribeResponse:
    del current_user
    mime_type = _normalize_mime_type(audio.content_type)
    if mime_type not in _ALLOWED_AUDIO_MIME_TYPES:
        raise AppError(
            code="unsupported_audio_type",
            message=(
                "Unsupported audio format. Please upload WebM, OGG, WAV, MP3, MP4, or FLAC audio."
            ),
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
        )

    max_bytes = max(1, settings.voice_max_upload_mb) * 1024 * 1024
    # Read strictly in memory in bounded chunks so raw audio is never written to disk or S3.
    audio_bytes = await audio.read(max_bytes + 1)
    await audio.close()

    if not audio_bytes:
        raise AppError(
            code="empty_audio",
            message="Recorded audio was empty. Please speak clearly and try again.",
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        )
    if len(audio_bytes) > max_bytes:
        raise AppError(
            code="audio_too_large",
            message=f"Audio upload exceeds the {settings.voice_max_upload_mb} MB limit.",
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
        )

    provider = get_stt_provider(settings)
    transcript = await provider.transcribe(
        audio_bytes=audio_bytes,
        content_type=mime_type,
        language=language,
    )
    return VoiceTranscribeResponse(
        text=transcript,
        language=language,
        provider=provider.provider_name,
        retention_seconds=0,
    )


@router.post(
    "/synthesize",
    dependencies=[Depends(enforce_voice_rate_limit)],
    responses={200: {"content": {"audio/wav": {}}}},
)
async def synthesize_voice(
    payload: VoiceSynthesizeRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> Response:
    del current_user
    provider = get_tts_provider(settings)
    audio_bytes = await provider.synthesize(text=payload.text, language=payload.language)
    return Response(
        content=audio_bytes,
        media_type="audio/wav",
        headers={
            "Cache-Control": "no-store",
            "X-Voice-Provider": provider.provider_name,
        },
    )
