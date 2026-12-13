import hashlib
import math
from abc import ABC, abstractmethod

import httpx
from fastapi import status

from app.core.config import Settings
from app.core.errors import AppError


class EmbeddingProvider(ABC):
    """Provider-agnostic text embedding interface."""

    @property
    @abstractmethod
    def provider_name(self) -> str:
        """Identifier such as 'gemini' or 'mock'."""

    @property
    @abstractmethod
    def model_name(self) -> str:
        """Model identifier recorded in verse_embeddings."""

    @property
    @abstractmethod
    def dimensions(self) -> int:
        """Embedding vector size."""

    @abstractmethod
    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        """Embed a batch of texts into fixed-dimension float vectors."""


class DeterministicMockEmbeddingProvider(EmbeddingProvider):
    """Offline normalized trigram-hash embedding provider for CI and local testing."""

    def __init__(self, *, dimensions: int = 768) -> None:
        self._dimensions = dimensions

    @property
    def provider_name(self) -> str:
        return "mock"

    @property
    def model_name(self) -> str:
        return "deterministic-trigram-hash"

    @property
    def dimensions(self) -> int:
        return self._dimensions

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        vectors: list[list[float]] = []
        for text in texts:
            vec = [0.0] * self._dimensions
            lowered = text.lower().strip()
            if not lowered:
                vectors.append(vec)
                continue
            padded = f"  {lowered}  "
            for idx in range(len(padded) - 2):
                trigram = padded[idx : idx + 3]
                digest = hashlib.blake2b(trigram.encode("utf-8"), digest_size=4).digest()
                bucket = int.from_bytes(digest, "little") % self._dimensions
                vec[bucket] += 1.0
            norm = math.sqrt(sum(v * v for v in vec)) or 1.0
            vectors.append([v / norm for v in vec])
        return vectors


class GeminiEmbeddingProvider(EmbeddingProvider):
    """Gemini REST API embedding provider."""

    def __init__(self, *, api_key: str, model: str, dimensions: int = 768) -> None:
        if not api_key or api_key.startswith("change_me"):
            raise AppError(
                code="embedding_provider_unconfigured",
                message="GEMINI_API_KEY is not configured for Gemini embeddings.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        self._api_key = api_key
        self._model = model
        self._dimensions = dimensions

    @property
    def provider_name(self) -> str:
        return "gemini"

    @property
    def model_name(self) -> str:
        return self._model

    @property
    def dimensions(self) -> int:
        return self._dimensions

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self._model}:batchEmbedContents"
        )
        requests_payload = [
            {
                "model": f"models/{self._model}",
                "content": {"parts": [{"text": t}]},
                "outputDimensionality": self._dimensions,
            }
            for t in texts
        ]
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                url,
                params={"key": self._api_key},
                json={"requests": requests_payload},
            )
        if resp.status_code >= 400:
            raise AppError(
                code="embedding_provider_error",
                message=f"Gemini embedding request failed with status {resp.status_code}.",
                status_code=status.HTTP_502_BAD_GATEWAY,
            )
        data = resp.json()
        return [item["values"] for item in data.get("embeddings", [])]


def get_embedding_provider(settings: Settings) -> EmbeddingProvider:
    provider = settings.embedding_provider.lower()
    if provider == "mock":
        return DeterministicMockEmbeddingProvider(dimensions=settings.embedding_dimensions)
    if provider == "gemini":
        return GeminiEmbeddingProvider(
            api_key=settings.gemini_api_key,
            model=settings.gemini_embedding_model,
            dimensions=settings.embedding_dimensions,
        )
    raise AppError(
        code="unsupported_embedding_provider",
        message=f"Unsupported embedding provider: {settings.embedding_provider}",
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )
