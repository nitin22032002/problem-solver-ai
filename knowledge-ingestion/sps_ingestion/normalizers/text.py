import re
import unicodedata

_DEVANAGARI_DIGITS = str.maketrans("0123456789", "०१२३४५६७८९")
_PREFIX_RE = re.compile(r"^\s*(?:[।|]{1,2}\s*)?\d+(?:[.\-]\d+)?\s*(?:[।|]{1,2})?\s*")


def normalize_unicode(text: str) -> str:
    """Normalize text with NFC without stripping Sanskrit diacritics or matras."""
    cleaned = unicodedata.normalize("NFC", text)
    lines = [line.strip() for line in cleaned.replace("\r\n", "\n").split("\n")]
    return "\n".join(line for line in lines if line).strip()


def strip_verse_number_prefix(text: str, chapter: int, verse: int) -> str:
    """Remove leading chapter.verse markers (e.g. '2.47 ' or '।।2.47।। ') when present."""
    normalized = normalize_unicode(text)
    prefix_match = _PREFIX_RE.match(normalized)
    if prefix_match:
        token = prefix_match.group(0)
        if f"{chapter}.{verse}" in token or f"{chapter}-{verse}" in token:
            return normalized[prefix_match.end() :].strip()
    return normalized


def is_colophon_slok(text: str) -> bool:
    """Detect traditional chapter-closing colophon seal stored in some datasets."""
    normalized = normalize_unicode(text)
    return "श्रीमद्भगवद्गीतासूपनिषत्सु" in normalized or "ॐ तत्सदिति श्रीमद्" in normalized
