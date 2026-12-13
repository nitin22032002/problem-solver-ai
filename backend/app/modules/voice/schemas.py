from typing import Literal

from pydantic import BaseModel, Field

LanguageCode = Literal["en", "hi", "sa", "hinglish"]


class VoiceTranscribeResponse(BaseModel):
    text: str
    language: LanguageCode
    provider: str
    retention_seconds: int = 0


class VoiceSynthesizeRequest(BaseModel):
    text: str = Field(min_length=1, max_length=2500)
    language: LanguageCode = "en"


class VoiceCapabilitiesResponse(BaseModel):
    stt_provider: str
    tts_provider: str
    cloud_stt_available: bool
