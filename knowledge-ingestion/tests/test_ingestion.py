import json
from pathlib import Path

from sps_ingestion.ingest import (
    DEFAULT_SEED_DIR,
    _prepare_async_database_url,
    build_local_bundle,
)
from sps_ingestion.normalizers.text import is_colophon_slok, strip_verse_number_prefix
from sps_ingestion.parsers.local_seed import parse_local_seed_corpus
from sps_ingestion.validators.corpus import EXPECTED_GITA_VERSE_COUNTS, validate_corpus_bundle


def test_normalizer_preserves_sanskrit_and_strips_prefix() -> None:
    raw = "।।2.47।। कर्मण्येवाधिकारस्ते मा फलेषु कदाचन"
    cleaned = strip_verse_number_prefix(raw, 2, 47)
    assert cleaned == "कर्मण्येवाधिकारस्ते मा फलेषु कदाचन"
    assert is_colophon_slok("ॐ तत्सदिति श्रीमद्भगवद्गीतासूपनिषत्सु ब्रह्मविद्यायां")
    assert not is_colophon_slok(cleaned)


def test_local_seed_fixture_parses_and_flags_missing_hinglish(tmp_path: Path) -> None:
    (tmp_path / "sources.json").write_text(
        json.dumps(
            [
                {
                    "key": "local_spine_en",
                    "title": "Local Corpus (EN)",
                    "author_or_translator": "Local Curated Multilingual Edition",
                    "language": "en",
                    "license_type": "MIT",
                    "license_details": "MIT-licensed local corpus.",
                }
            ]
        ),
        encoding="utf-8",
    )
    (tmp_path / "chapters.json").write_text(
        json.dumps(
            [
                {
                    "chapter_number": 17,
                    "title_sanskrit": "श्रद्धात्रयविभागयोगः",
                    "localized_titles": {"english": "Threefold Faith"},
                    "localized_summaries": {"english": "Summary"},
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    (tmp_path / "verses.json").write_text(
        json.dumps(
            [
                {
                    "chapter_number": 17,
                    "verse_number": 28,
                    "global_verse_number": 622,
                    "speaker": "Śrī Bhagavān",
                    "sanskrit_text": "अश्रद्धया हुतं दत्तं",
                    "transliteration": "aśraddhayā hutaṃ dattaṃ",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    (tmp_path / "translations.json").write_text(
        json.dumps(
            [
                {
                    "chapter_number": 17,
                    "verse_number": 28,
                    "source_key": "local_spine_en",
                    "language": "en",
                    "translation_text": "Whatever is offered without faith...",
                }
            ]
        ),
        encoding="utf-8",
    )

    bundle = parse_local_seed_corpus(tmp_path)
    assert len(bundle.verses) == 1
    assert any(w.code == "missing_hinglish_translation" for w in bundle.warnings)
    # Verse 28 without 1..27 fails completeness validation as expected
    report = validate_corpus_bundle(bundle, expected_counts={17: 1})
    assert report.valid is False


def test_committed_local_seed_corpus_validates_700_verses() -> None:
    assert DEFAULT_SEED_DIR.exists()
    bundle = build_local_bundle()
    report = validate_corpus_bundle(bundle, expected_counts=EXPECTED_GITA_VERSE_COUNTS)
    assert report.valid is True, report.errors
    assert report.chapter_count == 18
    assert report.verse_count == 700
    assert report.translation_count == 2099
    assert report.commentary_count == 10500
    for src in bundle.sources.values():
        assert src.source_url is None


def test_prepare_async_database_url_normalizes_neon_url() -> None:
    url, connect_args = _prepare_async_database_url(
        "postgresql://user:pass@ep-host.neon.tech/neondb?sslmode=require&channel_binding=require"
    )
    assert url == "postgresql+asyncpg://user:pass@ep-host.neon.tech/neondb"
    assert connect_args == {"ssl": "require"}
