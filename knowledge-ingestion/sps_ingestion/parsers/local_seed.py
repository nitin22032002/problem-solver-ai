import json
from pathlib import Path

from sps_ingestion.models import (
    IngestionBundle,
    IngestionWarning,
    ParsedChapter,
    ParsedCommentary,
    ParsedTranslation,
    ParsedVerse,
    SourceSpec,
)
from sps_ingestion.normalizers.text import normalize_unicode


def parse_local_seed_corpus(seed_dir: Path) -> IngestionBundle:
    """Load and normalize the locally stored Bhagavad Gita seed corpus."""
    required = ["sources.json", "chapters.json", "verses.json", "translations.json"]
    for name in required:
        if not (seed_dir / name).is_file():
            raise FileNotFoundError(f"Missing required seed file: {seed_dir / name}")

    sources_raw = json.loads((seed_dir / "sources.json").read_text(encoding="utf-8"))
    chapters_raw = json.loads((seed_dir / "chapters.json").read_text(encoding="utf-8"))
    verses_raw = json.loads((seed_dir / "verses.json").read_text(encoding="utf-8"))
    translations_raw = json.loads((seed_dir / "translations.json").read_text(encoding="utf-8"))

    commentaries_path = seed_dir / "commentaries.json"
    commentaries_raw = (
        json.loads(commentaries_path.read_text(encoding="utf-8"))
        if commentaries_path.is_file()
        else []
    )

    bundle = IngestionBundle()
    for s in sources_raw:
        spec = SourceSpec.model_validate(s)
        bundle.sources[spec.key] = spec

    for c in chapters_raw:
        bundle.chapters.append(ParsedChapter.model_validate(c))

    for v in verses_raw:
        parsed_v = ParsedVerse.model_validate(v)
        parsed_v.sanskrit_text = normalize_unicode(parsed_v.sanskrit_text)
        if parsed_v.transliteration:
            parsed_v.transliteration = normalize_unicode(parsed_v.transliteration)
        bundle.verses.append(parsed_v)

    hinglish_refs: set[tuple[int, int]] = set()
    for t in translations_raw:
        parsed_t = ParsedTranslation.model_validate(t)
        parsed_t.translation_text = normalize_unicode(parsed_t.translation_text)
        if parsed_t.language == "hinglish":
            hinglish_refs.add((parsed_t.chapter_number, parsed_t.verse_number))
        bundle.translations.append(parsed_t)

    for v in bundle.verses:
        if (v.chapter_number, v.verse_number) not in hinglish_refs:
            bundle.warnings.append(
                IngestionWarning(
                    code="missing_hinglish_translation",
                    reference=f"{v.chapter_number}.{v.verse_number}",
                    message="Hinglish translation not present in local seed for this verse.",
                )
            )

    for cm in commentaries_raw:
        parsed_cm = ParsedCommentary.model_validate(cm)
        parsed_cm.commentary_text = normalize_unicode(parsed_cm.commentary_text)
        bundle.commentaries.append(parsed_cm)

    return bundle
