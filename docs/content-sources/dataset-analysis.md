# Local Bhagavad Gita Corpus Specification

**Location:** `database/seeds/bhagavad-gita/`  
**Policy basis:** Section 7.1 (Content-source policy), Section 7.4 (Validation checks), Section 4.2 (Grounding rules).

---

## 1. Seed Files & Schema

All scripture content is stored locally and ingested idempotently with zero external network fetches:

| File | Contents | Count / Notes |
|---|---|---|
| `sources.json` | Provenance metadata (`license_type`, `author_or_translator`, `edition`, `language`) | 16 verified local sources (`3` MIT multilingual spine + `13` pre-modern classical Sanskrit *bhāṣya* authors) |
| `chapters.json` | Chapter titles (Sanskrit, IAST, English, Hindi), localized summaries, and closing colophons | 18 chapters |
| `verses.json` | Canonical Sanskrit Devanagari, word-separated IAST, `speaker`, `global_verse_number` | 700 verses (`1..700`), following standard `[47,72,43,42,29,47,30,28,34,42,55,20,34,27,20,24,28,78]` counts |
| `translations.json` | Verified English (`700`), Hindi (`700`), and Hinglish (`699`) translations | 2,099 records (Ch. 17 Verse 28 omits Hinglish and is logged as a structured warning during ingestion) |
| `commentaries.json` | English (`700`) and Hindi (`700`) explanations plus classical Sanskrit *bhāṣya* texts (`sc`) | 10,500 records, stored separately from canonical verse text |

---

## 2. Copyright & Validation Guarantees

- **Zero Copyright Risk:** Excludes all modern copyrighted trust editions and unattributed modern translations; includes only MIT-licensed multilingual texts and pre-modern classical Sanskrit commentaries.
- **No Runtime Network Fetching:** `knowledge-ingestion/` reads strictly from `database/seeds/bhagavad-gita/` and normalizes Unicode with NFC without altering Sanskrit diacritics.
- **Zero Silent Data Loss:** Ingestion validation checks 18 chapters, 700 sequential verses, and reports missing fields (such as Ch. 17 Verse 28 Hinglish) in the ingestion report.
