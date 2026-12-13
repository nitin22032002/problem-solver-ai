from collections import defaultdict

from pydantic import BaseModel, Field

from sps_ingestion.models import IngestionBundle

# Standard Gita Press / 700-verse Bhagavad Gita chapter verse counts
EXPECTED_GITA_VERSE_COUNTS: dict[int, int] = {
    1: 47,
    2: 72,
    3: 43,
    4: 42,
    5: 29,
    6: 47,
    7: 30,
    8: 28,
    9: 34,
    10: 42,
    11: 55,
    12: 20,
    13: 34,
    14: 27,
    15: 20,
    16: 24,
    17: 28,
    18: 78,
}


class CorpusValidationReport(BaseModel):
    valid: bool
    chapter_count: int
    verse_count: int
    translation_count: int
    commentary_count: int
    errors: list[str] = Field(default_factory=list)
    warnings_count: int = 0


def validate_corpus_bundle(
    bundle: IngestionBundle,
    *,
    expected_counts: dict[int, int] | None = None,
) -> CorpusValidationReport:
    """Validate chapter counts, sequential verse numbers, and translation/source links."""
    counts = expected_counts or EXPECTED_GITA_VERSE_COUNTS
    errors: list[str] = []

    chapter_nums = [c.chapter_number for c in bundle.chapters]
    if len(chapter_nums) != len(set(chapter_nums)):
        errors.append("Duplicate chapter numbers detected.")
    missing_chapters = sorted(set(counts.keys()) - set(chapter_nums))
    if missing_chapters:
        errors.append(f"Missing chapters: {missing_chapters}")

    verses_by_chapter: dict[int, list[int]] = defaultdict(list)
    verse_refs: set[tuple[int, int]] = set()
    for verse in bundle.verses:
        ref = (verse.chapter_number, verse.verse_number)
        if ref in verse_refs:
            errors.append(f"Duplicate verse {verse.chapter_number}.{verse.verse_number}")
        verse_refs.add(ref)
        verses_by_chapter[verse.chapter_number].append(verse.verse_number)
        if not verse.sanskrit_text.strip():
            errors.append(f"Empty Sanskrit text at {verse.chapter_number}.{verse.verse_number}")

    for ch, expected_total in counts.items():
        actual_nums = sorted(verses_by_chapter.get(ch, []))
        expected_seq = list(range(1, expected_total + 1))
        if actual_nums != expected_seq:
            errors.append(
                f"Chapter {ch} expected {expected_total} verses (1..{expected_total}), "
                f"found {len(actual_nums)}"
            )

    for tr in bundle.translations:
        if tr.source_key not in bundle.sources:
            errors.append(f"Translation references unknown source_key '{tr.source_key}'")
        if (tr.chapter_number, tr.verse_number) not in verse_refs:
            errors.append(
                f"Translation {tr.chapter_number}.{tr.verse_number} has no matching verse"
            )

    for cm in bundle.commentaries:
        if cm.source_key not in bundle.sources:
            errors.append(f"Commentary references unknown source_key '{cm.source_key}'")
        if (cm.chapter_number, cm.verse_number) not in verse_refs:
            errors.append(
                f"Commentary {cm.chapter_number}.{cm.verse_number} has no matching verse"
            )

    return CorpusValidationReport(
        valid=len(errors) == 0,
        chapter_count=len(bundle.chapters),
        verse_count=len(bundle.verses),
        translation_count=len(bundle.translations),
        commentary_count=len(bundle.commentaries),
        errors=errors,
        warnings_count=len(bundle.warnings),
    )
