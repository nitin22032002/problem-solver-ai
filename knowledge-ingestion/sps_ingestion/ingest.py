import argparse
import asyncio
import hashlib
import json
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from sps_ingestion.models import IngestionBundle, IngestionWarning
from sps_ingestion.parsers.local_seed import parse_local_seed_corpus
from sps_ingestion.validators.corpus import CorpusValidationReport, validate_corpus_bundle

DEFAULT_SEED_DIR = (
    Path(__file__).resolve().parents[2] / "database" / "seeds" / "bhagavad-gita"
)


class IngestionReport(BaseModel):
    scripture: str = "bhagavad_gita"
    verification_status_applied: str
    chapters_processed: int
    verses_processed: int
    translations_processed: int
    commentaries_processed: int
    sources_processed: int
    validation: CorpusValidationReport
    warnings: list[IngestionWarning] = Field(default_factory=list)


def build_local_bundle(seed_dir: Path | None = None) -> IngestionBundle:
    """Load the complete Bhagavad Gita corpus from local seed JSON files."""
    return parse_local_seed_corpus(seed_dir or DEFAULT_SEED_DIR)


def _source_checksum(title: str, author: str, language: str) -> str:
    return hashlib.sha256(f"{title}|{author}|{language}".encode()).hexdigest()


async def _execute_in_batches(
    session: AsyncSession,
    sql: str,
    rows: list[dict[str, Any]],
    batch_size: int = 500,
) -> None:
    if not rows:
        return
    stmt = text(sql)
    for start in range(0, len(rows), batch_size):
        await session.execute(stmt, rows[start : start + batch_size])


async def persist_bundle_idempotently(
    session: AsyncSession,
    *,
    bundle: IngestionBundle,
    verification_status: str = "needs_review",
    scripture_identifier: str = "bhagavad_gita",
    scripture_name: str = "Śrīmad Bhagavad Gītā",
) -> IngestionReport:
    """Idempotently upsert scripture, sources, chapters, verses, translations, and commentaries."""
    validation = validate_corpus_bundle(bundle)
    if not validation.valid:
        raise ValueError(f"Corpus validation failed: {validation.errors}")

    row = (
        await session.execute(
            text("SELECT id FROM scriptures WHERE canonical_identifier = :cid"),
            {"cid": scripture_identifier},
        )
    ).first()
    if row is None:
        scripture_id = (
            await session.execute(
                text(
                    "INSERT INTO scriptures (name, canonical_identifier, primary_language) "
                    "VALUES (:name, :cid, 'sa') RETURNING id"
                ),
                {"name": scripture_name, "cid": scripture_identifier},
            )
        ).scalar_one()
    else:
        scripture_id = row[0]

    source_id_by_key: dict[str, object] = {}
    for key, src in bundle.sources.items():
        checksum = _source_checksum(src.title, src.author_or_translator, src.language)
        existing_src = (
            await session.execute(
                text(
                    "SELECT id FROM source_documents "
                    "WHERE scripture_id = :sid AND checksum = :chk "
                    "AND author_or_translator = :author AND language = :lang"
                ),
                {
                    "sid": scripture_id,
                    "chk": checksum,
                    "author": src.author_or_translator,
                    "lang": src.language,
                },
            )
        ).first()
        if existing_src is None:
            src_id = (
                await session.execute(
                    text(
                        "INSERT INTO source_documents ("
                        "scripture_id, title, author_or_translator, publisher, edition, "
                        "language, license_type, license_details, source_url, checksum, "
                        "ingestion_status, verification_status"
                        ") VALUES ("
                        ":sid, :title, :author, :pub, :ed, :lang, :ltype, :ldet, :url, "
                        ":chk, 'ingested', :vstatus"
                        ") RETURNING id"
                    ),
                    {
                        "sid": scripture_id,
                        "title": src.title,
                        "author": src.author_or_translator,
                        "pub": src.publisher,
                        "ed": src.edition,
                        "lang": src.language,
                        "ltype": src.license_type,
                        "ldet": src.license_details,
                        "url": src.source_url,
                        "chk": checksum,
                        "vstatus": verification_status,
                    },
                )
            ).scalar_one()
        else:
            src_id = existing_src[0]
            await session.execute(
                text(
                    "UPDATE source_documents SET title = :title, publisher = :pub, "
                    "edition = :ed, license_type = :ltype, license_details = :ldet, "
                    "source_url = :url, ingestion_status = 'ingested' WHERE id = :id"
                ),
                {
                    "id": src_id,
                    "title": src.title,
                    "pub": src.publisher,
                    "ed": src.edition,
                    "ltype": src.license_type,
                    "ldet": src.license_details,
                    "url": src.source_url,
                },
            )
        source_id_by_key[key] = src_id

    chapter_id_by_num: dict[int, object] = {}
    for ch in bundle.chapters:
        existing_ch = (
            await session.execute(
                text(
                    "SELECT id FROM chapters WHERE scripture_id = :sid AND chapter_number = :num"
                ),
                {"sid": scripture_id, "num": ch.chapter_number},
            )
        ).first()
        titles_json = json.dumps(ch.localized_titles, ensure_ascii=False)
        summaries_json = json.dumps(ch.localized_summaries, ensure_ascii=False)
        colophon_json = json.dumps(ch.colophon, ensure_ascii=False) if ch.colophon else None
        if existing_ch is None:
            ch_id = (
                await session.execute(
                    text(
                        "INSERT INTO chapters ("
                        "scripture_id, chapter_number, title_sanskrit, title_iast, "
                        "localized_titles, localized_summaries, colophon"
                        ") VALUES ("
                        ":sid, :num, :tsan, :tiast, CAST(:titles AS jsonb), "
                        "CAST(:summaries AS jsonb), CAST(:colophon AS jsonb)"
                        ") RETURNING id"
                    ),
                    {
                        "sid": scripture_id,
                        "num": ch.chapter_number,
                        "tsan": ch.title_sanskrit,
                        "tiast": ch.title_iast,
                        "titles": titles_json,
                        "summaries": summaries_json,
                        "colophon": colophon_json,
                    },
                )
            ).scalar_one()
        else:
            ch_id = existing_ch[0]
            await session.execute(
                text(
                    "UPDATE chapters SET title_sanskrit = :tsan, title_iast = :tiast, "
                    "localized_titles = CAST(:titles AS jsonb), "
                    "localized_summaries = CAST(:summaries AS jsonb), "
                    "colophon = CAST(:colophon AS jsonb) WHERE id = :id"
                ),
                {
                    "id": ch_id,
                    "tsan": ch.title_sanskrit,
                    "tiast": ch.title_iast,
                    "titles": titles_json,
                    "summaries": summaries_json,
                    "colophon": colophon_json,
                },
            )
        chapter_id_by_num[ch.chapter_number] = ch_id

    existing_verse_map: dict[tuple[object, int], object] = {}
    for ch_id in chapter_id_by_num.values():
        v_rows = (
            await session.execute(
                text("SELECT id, verse_number FROM verses WHERE chapter_id = :cid"),
                {"cid": ch_id},
            )
        ).all()
        for v_id, v_num in v_rows:
            existing_verse_map[(ch_id, int(v_num))] = v_id

    verses_to_insert: list[dict[str, Any]] = []
    verses_to_update: list[dict[str, Any]] = []
    for v in bundle.verses:
        ch_id = chapter_id_by_num[v.chapter_number]
        existing_v_id = existing_verse_map.get((ch_id, v.verse_number))
        if existing_v_id is None:
            verses_to_insert.append(
                {
                    "cid": ch_id,
                    "vnum": v.verse_number,
                    "gnum": v.global_verse_number,
                    "speaker": v.speaker,
                    "sanskrit": v.sanskrit_text,
                    "translit": v.transliteration,
                    "vstatus": verification_status,
                }
            )
        else:
            verses_to_update.append(
                {
                    "id": existing_v_id,
                    "gnum": v.global_verse_number,
                    "speaker": v.speaker,
                    "sanskrit": v.sanskrit_text,
                    "translit": v.transliteration,
                }
            )

    await _execute_in_batches(
        session,
        "INSERT INTO verses ("
        "chapter_id, verse_number, global_verse_number, speaker, "
        "sanskrit_text, transliteration, text_status"
        ") VALUES ("
        ":cid, :vnum, :gnum, :speaker, :sanskrit, :translit, :vstatus"
        ")",
        verses_to_insert,
    )
    await _execute_in_batches(
        session,
        "UPDATE verses SET global_verse_number = :gnum, speaker = :speaker, "
        "sanskrit_text = :sanskrit, transliteration = :translit "
        "WHERE id = :id",
        verses_to_update,
    )

    verse_id_by_ref: dict[tuple[int, int], object] = {}
    for ch_num, ch_id in chapter_id_by_num.items():
        v_rows = (
            await session.execute(
                text("SELECT id, verse_number FROM verses WHERE chapter_id = :cid"),
                {"cid": ch_id},
            )
        ).all()
        for v_id, v_num in v_rows:
            verse_id_by_ref[(ch_num, int(v_num))] = v_id

    translation_rows = [
        {
            "vid": verse_id_by_ref[(tr.chapter_number, tr.verse_number)],
            "sid": source_id_by_key[tr.source_key],
            "lang": tr.language,
            "txt": tr.translation_text,
            "vstatus": verification_status,
        }
        for tr in bundle.translations
    ]
    await _execute_in_batches(
        session,
        "INSERT INTO translations ("
        "verse_id, source_document_id, language, translation_text, verification_status"
        ") VALUES (:vid, :sid, :lang, :txt, :vstatus) "
        "ON CONFLICT (verse_id, source_document_id, language) "
        "DO UPDATE SET translation_text = EXCLUDED.translation_text",
        translation_rows,
    )

    existing_commentary_map: dict[tuple[object, object, str], object] = {}
    for src_id in source_id_by_key.values():
        cm_rows = (
            await session.execute(
                text(
                    "SELECT id, verse_id, language FROM commentaries "
                    "WHERE source_document_id = :sid AND verse_id IS NOT NULL"
                ),
                {"sid": src_id},
            )
        ).all()
        for cm_id, v_id, lang in cm_rows:
            existing_commentary_map[(v_id, src_id, str(lang))] = cm_id

    commentaries_to_insert: list[dict[str, Any]] = []
    commentaries_to_update: list[dict[str, Any]] = []
    for cm in bundle.commentaries:
        v_id = verse_id_by_ref[(cm.chapter_number, cm.verse_number)]
        src_id = source_id_by_key[cm.source_key]
        existing_cm_id = existing_commentary_map.get((v_id, src_id, cm.language))
        if existing_cm_id is None:
            commentaries_to_insert.append(
                {
                    "vid": v_id,
                    "sid": src_id,
                    "lang": cm.language,
                    "txt": cm.commentary_text,
                    "vstatus": verification_status,
                }
            )
        else:
            commentaries_to_update.append({"id": existing_cm_id, "txt": cm.commentary_text})

    await _execute_in_batches(
        session,
        "INSERT INTO commentaries ("
        "verse_id, source_document_id, language, commentary_text, verification_status"
        ") VALUES (:vid, :sid, :lang, :txt, :vstatus)",
        commentaries_to_insert,
    )
    await _execute_in_batches(
        session,
        "UPDATE commentaries SET commentary_text = :txt WHERE id = :id",
        commentaries_to_update,
    )

    await session.commit()

    return IngestionReport(
        verification_status_applied=verification_status,
        chapters_processed=len(bundle.chapters),
        verses_processed=len(bundle.verses),
        translations_processed=len(bundle.translations),
        commentaries_processed=len(bundle.commentaries),
        sources_processed=len(bundle.sources),
        validation=validation,
        warnings=bundle.warnings,
    )


def _prepare_async_database_url(raw_url: str) -> tuple[str, dict[str, Any]]:
    """Normalize Postgres/Neon URLs for SQLAlchemy asyncpg."""
    parts = urlsplit(raw_url)
    scheme = "postgresql+asyncpg" if parts.scheme in ("postgres", "postgresql") else parts.scheme
    if scheme != "postgresql+asyncpg":
        return raw_url, {}

    connect_args: dict[str, Any] = {}
    filtered_query: list[tuple[str, str]] = []
    for key, value in parse_qsl(parts.query, keep_blank_values=True):
        lowered = key.lower()
        if lowered == "sslmode":
            if value == "disable":
                connect_args["ssl"] = False
            elif value in ("allow", "prefer", "require", "verify-ca", "verify-full"):
                connect_args["ssl"] = value
            continue
        if lowered == "channel_binding":
            continue
        filtered_query.append((key, value))

    normalized = urlunsplit(
        (scheme, parts.netloc, parts.path, urlencode(filtered_query), parts.fragment)
    )
    return normalized, connect_args


async def _run_cli() -> None:
    parser = argparse.ArgumentParser(
        description="Ingest locally stored Bhagavad Gita seed corpus."
    )
    parser.add_argument("--seed-dir", type=Path, default=DEFAULT_SEED_DIR)
    parser.add_argument("--database-url", type=str, required=True)
    parser.add_argument(
        "--verification-status",
        choices=["needs_review", "verified"],
        default="needs_review",
    )
    args = parser.parse_args()

    bundle = build_local_bundle(args.seed_dir)
    url, connect_args = _prepare_async_database_url(args.database_url)
    engine = create_async_engine(url, connect_args=connect_args)
    factory = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)
    try:
        async with factory() as session:
            report = await persist_bundle_idempotently(
                session,
                bundle=bundle,
                verification_status=args.verification_status,
            )
            print(report.model_dump_json(indent=2))
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(_run_cli())
