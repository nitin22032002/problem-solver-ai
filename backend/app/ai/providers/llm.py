import json
import logging
from abc import ABC, abstractmethod
from typing import Any

import httpx
from fastapi import status

from app.core.config import Settings
from app.core.errors import AppError

logger = logging.getLogger(__name__)


class LLMProvider(ABC):
    """Provider-agnostic structured LLM generation interface."""

    @property
    @abstractmethod
    def provider_name(self) -> str:
        """Identifier such as 'gemini' or 'mock'."""

    @property
    @abstractmethod
    def model_name(self) -> str:
        """Configured model name."""

    @abstractmethod
    async def generate_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.3,
        max_output_tokens: int = 1200,
    ) -> dict[str, Any]:
        """Generate a structured JSON object matching the prompt instructions."""


class MockLLMProvider(LLMProvider):
    """Deterministic grounded mock LLM provider for offline tests and CI."""

    @property
    def provider_name(self) -> str:
        return "mock"

    @property
    def model_name(self) -> str:
        return "mock-grounded-v1"

    async def generate_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.3,
        max_output_tokens: int = 1200,
    ) -> dict[str, Any]:
        # Extract first verse_id marker if present in grounded context
        cited_ids: list[str] = []
        for line in user_prompt.splitlines():
            if line.startswith("VERSE_ID: "):
                cited_ids.append(line.removeprefix("VERSE_ID: ").strip())
                if len(cited_ids) >= 2:
                    break

        if not cited_ids:
            return {
                "acknowledgement": "Thank you for asking.",
                "understanding": "You are asking a question outside the Bhagavad Gita corpus.",
                "teaching": (
                    "I could not identify a sufficiently relevant Bhagavad Gita passage for this "
                    "topic, so I am answering directly without forcing a scripture citation."
                ),
                "practical_guidance": [
                    "Clarify if you want to connect this to a duty, mindset, or ethical choice."
                ],
                "reflection_question": None,
                "cited_verses": [],
            }

        return {
            "acknowledgement": "Thank you for reflecting sincerely on this passage.",
            "understanding": "You are seeking clarity on how this Bhagavad Gita teaching applies.",
            "teaching": (
                "Based on the verified verse context provided, the Gita emphasizes steady, "
                "thoughtful action grounded in duty rather than anxious attachment to outcomes."
            ),
            "practical_guidance": [
                "Focus on the part of the situation directly within your control today.",
                "Pause before reacting and review your intention calmly.",
            ],
            "reflection_question": (
                "What single responsible action can you take without worrying about the result?"
            ),
            "cited_verses": [
                {
                    "verse_id": vid,
                    "relevance_explanation": "Directly grounded from the selected scripture scope.",
                }
                for vid in cited_ids
            ],
        }


class GeminiLLMProvider(LLMProvider):
    """Google Gemini REST API provider for structured grounded responses."""

    def __init__(self, *, api_key: str, model: str) -> None:
        if not api_key or api_key.startswith("change_me"):
            raise AppError(
                code="ai_provider_unconfigured",
                message="GEMINI_API_KEY is not configured.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        self._api_key = api_key
        self._model = model

    @property
    def provider_name(self) -> str:
        return "gemini"

    @property
    def model_name(self) -> str:
        return self._model

    async def generate_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.3,
        max_output_tokens: int = 1200,
    ) -> dict[str, Any]:
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self._model}:generateContent"
        )
        body = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {
                "temperature": temperature,
                "maxOutputTokens": max_output_tokens,
                "responseMimeType": "application/json",
            },
        }
        try:
            async with httpx.AsyncClient(timeout=35.0) as client:
                resp = await client.post(url, params={"key": self._api_key}, json=body)
        except httpx.HTTPError as exc:
            logger.warning("Gemini HTTP transport error: %s", exc)
            raise AppError(
                code="ai_provider_unreachable",
                message="Unable to reach the AI provider. Please try again shortly.",
                status_code=status.HTTP_502_BAD_GATEWAY,
            ) from exc

        if resp.status_code >= 400:
            detail_msg = ""
            try:
                err_json = resp.json()
                detail_msg = err_json.get("error", {}).get("message", "")
            except Exception:
                pass
            logger.warning("Gemini API error %s: %s", resp.status_code, detail_msg)
            raise AppError(
                code="ai_provider_error",
                message=(
                    f"AI provider error ({resp.status_code}): {detail_msg}"
                    if detail_msg
                    else f"AI provider returned status {resp.status_code}."
                ),
                status_code=status.HTTP_502_BAD_GATEWAY,
            )

        data = resp.json()
        candidates = data.get("candidates") or []
        if not candidates:
            raise AppError(
                code="ai_empty_response",
                message="AI provider returned no candidates.",
                status_code=status.HTTP_502_BAD_GATEWAY,
            )

        parts = (candidates[0].get("content") or {}).get("parts") or []
        raw_text = "".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
        if raw_text.startswith("```"):
            lines = raw_text.splitlines()
            if lines and lines[0].startswith("```"):
                lines = lines[1:]
            if lines and lines[-1].strip() == "```":
                lines = lines[:-1]
            raw_text = "\n".join(lines).strip()

        try:
            parsed = json.loads(raw_text)
        except json.JSONDecodeError as exc:
            logger.warning("Gemini returned non-JSON text: %s", raw_text[:200])
            raise AppError(
                code="ai_invalid_output",
                message="AI provider returned an unexpected response format.",
                status_code=status.HTTP_502_BAD_GATEWAY,
            ) from exc

        if not isinstance(parsed, dict):
            raise AppError(
                code="ai_invalid_output",
                message="AI provider JSON output must be an object.",
                status_code=status.HTTP_502_BAD_GATEWAY,
            )
        return parsed


def get_llm_provider(settings: Settings) -> LLMProvider:
    provider = settings.ai_provider.lower()
    if provider == "mock":
        return MockLLMProvider()
    if provider == "gemini":
        return GeminiLLMProvider(
            api_key=settings.gemini_api_key,
            model=settings.gemini_llm_model,
        )
    raise AppError(
        code="unsupported_ai_provider",
        message=f"Unsupported AI provider: {settings.ai_provider}",
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )
