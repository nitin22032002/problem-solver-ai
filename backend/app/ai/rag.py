import re
from collections import defaultdict
from uuid import UUID

from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.ai.intent import IntentAnalysis
from app.core.config import Settings
from app.core.errors import AppError
from app.modules.scriptures.embeddings import get_embedding_provider
from app.modules.scriptures.models import Chapter, Translation, Verse, VerseEmbedding
from app.modules.scriptures.service import _pick_translation

_REF_RE = re.compile(r"\b(\d{1,2})\s*[.:]\s*(\d{1,3})\b")

_STOPWORDS: set[str] = {
    "the",
    "and",
    "for",
    "with",
    "that",
    "this",
    "from",
    "have",
    "has",
    "had",
    "what",
    "why",
    "how",
    "when",
    "where",
    "who",
    "which",
    "are",
    "was",
    "were",
    "will",
    "would",
    "can",
    "could",
    "should",
    "you",
    "your",
    "they",
    "them",
    "their",
    "everyone",
    "always",
    "feel",
    "feeling",
    "still",
    "even",
    "does",
    "about",
    "into",
    "muje",
    "mujhe",
    "lagta",
    "hai",
    "hoon",
    "mein",
    "sab",
    "saath",
    "sath",
    "karta",
    "karti",
    "karte",
    "karna",
    "karo",
    "par",
    "aur",
    "tabhi",
    "mere",
    "meri",
    "mera",
    "kyo",
    "kyu",
    "kyon",
    "kya",
    "hota",
    "hoti",
    "hote",
    "yeh",
    "woh",
    "toh",
    "bhi",
    "nahi",
    "nhi",
    "jab",
    "tab",
    "koi",
    "kuch",
    "acha",
    "accha",
}

_CONCEPT_SEARCH_EXPANSIONS: dict[str, list[str]] = {
    "duty": ["duty", "action", "karma", "right"],
    "action": ["action", "karma", "work"],
    "karma_yoga": ["karma", "action", "devotion", "equanimity"],
    "attachment_to_outcomes": ["fruits", "results", "attachment", "karmaphal"],
    "fearlessness": ["fear", "peace", "steady", "shanti"],
    "steadiness": ["steady", "peace", "balanced", "mind"],
    "trust": ["refuge", "faith", "devotion"],
    "anger": ["anger", "desire", "control", "krodh"],
    "self_control": ["mind", "control", "steady", "senses"],
    "desire": ["desire", "lust", "greed"],
    "equanimity": ["equal", "pleasure", "pain", "friend", "enemy"],
    "compassion": ["friend", "hatred", "compassion", "forgiving"],
    "forgiveness": ["forgiving", "tolerant", "patient", "hatred"],
    "perseverance": ["work", "effort", "steadfast"],
    "self_uplift": ["uplift", "friend", "enemy", "self"],
    "swadharma": ["duty", "nature", "action"],
    "integrity": ["truth", "duty", "right"],
    "wisdom": ["wisdom", "knowledge", "truth"],
    "self_knowledge": ["self", "soul", "atman"],
}


class RetrievedCandidate(BaseModel):
    verse_id: UUID
    reference: str
    score: float
    sanskrit_text: str
    transliteration: str | None = None
    translation: str | None = None
    translation_source: str | None = None
    source_document_id: UUID | None = None
    speaker: str | None = None


class RetrievalBundle(BaseModel):
    queries_used: list[str] = Field(default_factory=list)
    abstained: bool = False
    candidates: list[RetrievedCandidate] = Field(default_factory=list)


class QueryPlanner:
    """Generate clean search queries from user message and extracted concepts."""

    def plan(self, question: str, intent: IntentAnalysis) -> list[str]:
        if intent.detected_intent in ("off_topic_no_verse", "prompt_injection", "ambiguous"):
            return []

        queries = [question.strip()]
        expansion_terms: list[str] = []
        for c in intent.concepts:
            expansion_terms.extend(_CONCEPT_SEARCH_EXPANSIONS.get(c, [])[:3])
        if expansion_terms:
            deduped = list(dict.fromkeys(expansion_terms))[:12]
            queries.append(" ".join(deduped))
        return queries


class ScriptureRetriever:
    """Hybrid keyword + optional pgvector retriever across verified Bhagavad Gita records."""

    async def _lookup_exact_verse(
        self,
        db: AsyncSession,
        *,
        ch_num: int,
        v_num: int,
        chapter_id: UUID | None = None,
    ) -> Verse | None:
        stmt = (
            select(Verse)
            .join(Chapter, Verse.chapter_id == Chapter.id)
            .where(
                Chapter.chapter_number == ch_num,
                Verse.verse_number == v_num,
                Verse.text_status == "verified",
            )
            .options(
                selectinload(Verse.chapter),
                selectinload(Verse.translations).selectinload(Translation.source_document),
            )
        )
        if chapter_id is not None:
            stmt = stmt.where(Verse.chapter_id == chapter_id)
        return (await db.execute(stmt)).scalar_one_or_none()

    async def retrieve(
        self,
        db: AsyncSession,
        *,
        settings: Settings,
        question: str,
        language: str,
        intent: IntentAnalysis,
        chapter_id: UUID | None = None,
        extra_queries: list[str] | None = None,
        suggested_references: list[str] | None = None,
    ) -> tuple[RetrievalBundle, dict[UUID, Verse]]:
        queries = QueryPlanner().plan(question, intent)
        if extra_queries and intent.detected_intent not in (
            "off_topic_no_verse",
            "prompt_injection",
            "ambiguous",
        ):
            queries.extend(q.strip() for q in extra_queries if q.strip())
        if not queries and not suggested_references:
            return RetrievalBundle(queries_used=[], abstained=True, candidates=[]), {}

        # 1. Exact reference lookup (e.g. "2.47")
        ref_match = _REF_RE.search(question)
        if ref_match:
            ch_num, v_num = int(ref_match.group(1)), int(ref_match.group(2))
            exact_v = await self._lookup_exact_verse(
                db, ch_num=ch_num, v_num=v_num, chapter_id=chapter_id
            )
            if exact_v is not None:
                chosen = _pick_translation(exact_v.translations, language)
                cand = RetrievedCandidate(
                    verse_id=exact_v.id,
                    reference=f"{ch_num}.{v_num}",
                    score=1.0,
                    sanskrit_text=exact_v.sanskrit_text,
                    transliteration=exact_v.transliteration,
                    translation=chosen.translation_text if chosen else None,
                    translation_source=(
                        f"{chosen.source_document.author_or_translator} "
                        f"({chosen.source_document.license_type})"
                        if chosen and chosen.source_document
                        else None
                    ),
                    source_document_id=chosen.source_document_id if chosen else None,
                    speaker=exact_v.speaker,
                )
                return (
                    RetrievalBundle(queries_used=queries, abstained=False, candidates=[cand]),
                    {exact_v.id: exact_v},
                )

        # 2. Verified reference suggestions (when LLM maps situation -> candidate shlokas)
        scores: dict[UUID, float] = defaultdict(float)
        if suggested_references:
            for idx, ref in enumerate(suggested_references[:4]):
                m = _REF_RE.search(str(ref))
                if not m:
                    continue
                v = await self._lookup_exact_verse(
                    db,
                    ch_num=int(m.group(1)),
                    v_num=int(m.group(2)),
                    chapter_id=chapter_id,
                )
                if v is not None:
                    scores[v.id] += max(0.25, 0.55 - idx * 0.08)

        # 3. Keyword + concept expansion scoring (prioritize expansions & extra queries first)
        expansion_tokens: list[str] = []
        for q in queries[1:]:
            for tok in re.split(r"\s+", q):
                cleaned_tok = re.sub(r"[^\w\u0900-\u097F]", "", tok).lower()
                if len(cleaned_tok) >= 3 and cleaned_tok not in _STOPWORDS:
                    expansion_tokens.append(cleaned_tok)

        user_tokens: list[str] = []
        if queries:
            for tok in re.split(r"\s+", queries[0]):
                cleaned_tok = re.sub(r"[^\w\u0900-\u097F]", "", tok).lower()
                if len(cleaned_tok) >= 3 and cleaned_tok not in _STOPWORDS:
                    user_tokens.append(cleaned_tok)

        all_tokens = list(dict.fromkeys([*expansion_tokens, *user_tokens]))[:16]

        for tok in all_tokens:
            pat = f"%{tok}%"
            stmt = (
                select(Verse.id)
                .outerjoin(
                    Translation,
                    (Translation.verse_id == Verse.id)
                    & (Translation.verification_status == "verified"),
                )
                .where(
                    Verse.text_status == "verified",
                    (
                        Verse.sanskrit_text.ilike(pat)
                        | Verse.transliteration.ilike(pat)
                        | Translation.translation_text.ilike(pat)
                    ),
                )
                .limit(settings.retrieval_candidate_count)
            )
            if chapter_id is not None:
                stmt = stmt.where(Verse.chapter_id == chapter_id)
            hits = (await db.execute(stmt)).scalars().all()
            for rank, vid in enumerate(dict.fromkeys(hits), start=1):
                scores[vid] += 1.0 / (25 + rank)

        # 3. Optional pgvector similarity when PostgreSQL + embeddings exist
        dialect_name = db.bind.dialect.name if db.bind is not None else "sqlite"
        if dialect_name == "postgresql":
            has_emb = (await db.execute(select(VerseEmbedding.id).limit(1))).scalar_one_or_none()
            if has_emb is not None:
                try:
                    provider = get_embedding_provider(settings)
                    qvec = (await provider.embed_texts([question]))[0]
                    dist_expr = VerseEmbedding.embedding.cosine_distance(qvec)
                    v_stmt = (
                        select(VerseEmbedding.verse_id, dist_expr.label("dist"))
                        .join(Verse, Verse.id == VerseEmbedding.verse_id)
                        .where(
                            Verse.text_status == "verified",
                            VerseEmbedding.language == language,
                        )
                        .order_by(dist_expr)
                        .limit(settings.retrieval_candidate_count)
                    )
                    if chapter_id is not None:
                        v_stmt = v_stmt.where(Verse.chapter_id == chapter_id)
                    for rank, (vid, dist) in enumerate((await db.execute(v_stmt)).all(), start=1):
                        sim = max(0.0, 1.0 - float(dist))
                        scores[vid] += (1.0 / (25 + rank)) + (0.25 * sim)
                except AppError:
                    pass

        if not scores:
            return RetrievalBundle(queries_used=queries, abstained=True, candidates=[]), {}

        ranked = sorted(scores.items(), key=lambda kv: kv[1], reverse=True)
        top_score = ranked[0][1]
        if top_score < settings.retrieval_min_score:
            return RetrievalBundle(queries_used=queries, abstained=True, candidates=[]), {}

        top_ids = [vid for vid, _ in ranked[: settings.retrieval_top_k]]
        verses = (
            await db.execute(
                select(Verse)
                .where(Verse.id.in_(top_ids), Verse.text_status == "verified")
                .options(
                    selectinload(Verse.chapter),
                    selectinload(Verse.translations).selectinload(Translation.source_document),
                )
            )
        ).scalars().all()
        vmap = {v.id: v for v in verses}

        candidates: list[RetrievedCandidate] = []
        for vid in top_ids:
            v = vmap.get(vid)
            if v is None:
                continue
            chosen = _pick_translation(v.translations, language)
            candidates.append(
                RetrievedCandidate(
                    verse_id=v.id,
                    reference=f"{v.chapter.chapter_number}.{v.verse_number}",
                    score=round(scores[vid], 4),
                    sanskrit_text=v.sanskrit_text,
                    transliteration=v.transliteration,
                    translation=chosen.translation_text if chosen else None,
                    translation_source=(
                        f"{chosen.source_document.author_or_translator} "
                        f"({chosen.source_document.license_type})"
                        if chosen and chosen.source_document
                        else None
                    ),
                    source_document_id=chosen.source_document_id if chosen else None,
                    speaker=v.speaker,
                )
            )

        return (
            RetrievalBundle(queries_used=queries, abstained=False, candidates=candidates),
            vmap,
        )


async def plan_situation_retrieval(
    *,
    settings: Settings,
    question: str,
    intent: IntentAnalysis,
) -> tuple[bool, list[str], list[str]]:
    """Use active LLM provider (when non-mock) to map any language/situation to Gita concepts."""
    if (
        settings.ai_provider == "mock"
        or intent.is_direct_lookup
        or intent.detected_intent
        in ("off_topic_no_verse", "prompt_injection", "ambiguous", "high_stakes")
    ):
        return False, [], []

    from app.ai.providers.llm import get_llm_provider

    planner_system = (
        "You map a user's real-life situation or question (in English, Hindi, Hinglish, "
        "or Sanskrit) to Bhagavad Gita teachings for database retrieval.\n"
        "Return ONLY ONE JSON object:\n"
        "{\n"
        '  "off_topic": false,\n'
        '  "suggested_references": ["12.13", "2.47"],\n'
        '  "search_keywords": ["compassion", "hatred", "equanimity", "action", "fruits"]\n'
        "}\n"
        "Rules:\n"
        "- Set off_topic=true ONLY for pure technical/trivia queries unrelated to life, mindset, "
        "relationships, duty, ethics, or emotions (e.g. coding, math, weather, sports scores).\n"
        "- For any emotional, relational, moral, or life question (even in Hinglish/Hindi), "
        "set off_topic=false and list up to 3 relevant Bhagavad Gita chapter.verse references "
        "and 4-6 English keywords from Bhagavad Gita translations."
    )
    try:
        llm = get_llm_provider(settings)
        raw = await llm.generate_json(
            system_prompt=planner_system,
            user_prompt=f"USER_MESSAGE: {question}",
            temperature=0.1,
            max_output_tokens=300,
        )
        off_topic = bool(raw.get("off_topic", False))
        refs = [
            str(r).strip()
            for r in (raw.get("suggested_references") or [])
            if str(r).strip()
        ][:3]
        keywords = [
            str(k).strip()
            for k in (raw.get("search_keywords") or [])
            if str(k).strip()
        ][:6]
        return off_topic, refs, keywords
    except Exception:
        return False, [], []
