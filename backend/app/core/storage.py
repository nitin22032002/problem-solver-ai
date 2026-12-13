import asyncio
import logging
from typing import Any

import boto3
from botocore.client import Config

from app.core.config import Settings

logger = logging.getLogger(__name__)


class ObjectStorageClient:
    """S3-compatible object storage adapter (RustFS locally, AWS S3 in production)."""

    def __init__(self, settings: Settings) -> None:
        self._bucket = settings.s3_bucket_name
        self._client: Any = boto3.client(
            "s3",
            endpoint_url=settings.s3_endpoint_url,
            aws_access_key_id=settings.s3_access_key_id,
            aws_secret_access_key=settings.s3_secret_access_key,
            region_name=settings.s3_region,
            config=Config(signature_version="s3v4"),
        )

    async def put_bytes(self, *, key: str, data: bytes, content_type: str) -> str:
        await asyncio.to_thread(
            self._client.put_object,
            Bucket=self._bucket,
            Key=key,
            Body=data,
            ContentType=content_type,
        )
        return key

    async def get_bytes(self, *, key: str) -> bytes:
        resp = await asyncio.to_thread(
            self._client.get_object,
            Bucket=self._bucket,
            Key=key,
        )
        body = resp["Body"]
        return await asyncio.to_thread(body.read)
