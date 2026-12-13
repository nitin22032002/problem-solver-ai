import io
import wave

from httpx import AsyncClient

from app.core.config import Settings


async def _register_and_auth_headers(client: AsyncClient, username: str) -> dict[str, str]:
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "username": username,
            "password": "StrongPassword123!",
            "display_name": f"User {username}",
            "preferred_language": "hinglish",
        },
    )
    assert resp.status_code == 201
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


async def test_voice_capabilities_and_endpoints_require_auth(client: AsyncClient) -> None:
    caps = await client.get("/api/v1/voice/capabilities")
    assert caps.status_code == 200
    assert caps.json()["stt_provider"] == "mock"
    assert caps.json()["cloud_stt_available"] is False

    transcribe_resp = await client.post(
        "/api/v1/voice/transcribe",
        files={"audio": ("clip.webm", b"fake-webm-bytes", "audio/webm")},
        data={"language": "en"},
    )
    assert transcribe_resp.status_code == 401

    synth_resp = await client.post(
        "/api/v1/voice/synthesize",
        json={"text": "Stay steady in your duty.", "language": "en"},
    )
    assert synth_resp.status_code == 401


async def test_voice_transcribe_and_validation(
    client: AsyncClient, test_settings: Settings
) -> None:
    headers = await _register_and_auth_headers(client, "voice_user_01")

    # Happy path with zero audio retention
    resp = await client.post(
        "/api/v1/voice/transcribe",
        headers=headers,
        files={"audio": ("clip.webm", b"\x1a\x45\xdf\xa3mock-audio", "audio/webm;codecs=opus")},
        data={"language": "hinglish"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["language"] == "hinglish"
    assert body["provider"] == "mock"
    assert body["retention_seconds"] == 0
    assert len(body["text"]) > 5

    # Unsupported MIME type -> 415
    bad_mime = await client.post(
        "/api/v1/voice/transcribe",
        headers=headers,
        files={"audio": ("notes.txt", b"not audio", "text/plain")},
        data={"language": "en"},
    )
    assert bad_mime.status_code == 415
    assert bad_mime.json()["error"]["code"] == "unsupported_audio_type"

    # Empty audio payload -> 422
    empty_audio = await client.post(
        "/api/v1/voice/transcribe",
        headers=headers,
        files={"audio": ("empty.webm", b"", "audio/webm")},
        data={"language": "en"},
    )
    assert empty_audio.status_code == 422
    assert empty_audio.json()["error"]["code"] == "empty_audio"

    # Oversized upload -> 413
    original_limit_mb = test_settings.voice_max_upload_mb
    test_settings.voice_max_upload_mb = 1
    try:
        too_big = await client.post(
            "/api/v1/voice/transcribe",
            headers=headers,
            files={"audio": ("large.wav", b"0" * (1024 * 1024 + 64), "audio/wav")},
            data={"language": "en"},
        )
        assert too_big.status_code == 413
        assert too_big.json()["error"]["code"] == "audio_too_large"
    finally:
        test_settings.voice_max_upload_mb = original_limit_mb


async def test_voice_synthesize_returns_valid_wav_and_rate_limits(
    client: AsyncClient, test_settings: Settings
) -> None:
    headers = await _register_and_auth_headers(client, "voice_user_02")

    synth = await client.post(
        "/api/v1/voice/synthesize",
        headers=headers,
        json={"text": "Focus on your effort with a calm mind.", "language": "en"},
    )
    assert synth.status_code == 200
    assert synth.headers["content-type"].startswith("audio/wav")
    assert synth.headers["x-voice-provider"] == "mock"
    assert synth.content[:4] == b"RIFF"

    with wave.open(io.BytesIO(synth.content), "rb") as wav_reader:
        assert wav_reader.getnchannels() == 1
        assert wav_reader.getsampwidth() == 2
        assert wav_reader.getframerate() == 16000
        assert wav_reader.getnframes() > 1000

    # Rate limit enforcement
    original_rate_limit = test_settings.rate_limit_voice_per_minute
    test_settings.rate_limit_voice_per_minute = 2
    try:
        r2 = await client.post(
            "/api/v1/voice/synthesize",
            headers=headers,
            json={"text": "Second clip", "language": "en"},
        )
        assert r2.status_code == 200

        r3 = await client.post(
            "/api/v1/voice/synthesize",
            headers=headers,
            json={"text": "Third clip should be limited", "language": "en"},
        )
        assert r3.status_code == 429
    finally:
        test_settings.rate_limit_voice_per_minute = original_rate_limit
