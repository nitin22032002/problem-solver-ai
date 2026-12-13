from typing import Literal
from uuid import UUID

from fastapi import status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.ai.providers.llm import get_llm_provider
from app.ai.safety import SafetyAssessment, evaluate_safety
from app.core.config import Settings
from app.core.errors import AppError
from app.modules.scriptures.models import Chapter, Commentary, Translation, Verse
from app.modules.scriptures.service import _pick_translation

SYSTEM_PROMPT = """You are an AI guide inspired by the teachings of the Bhagavad Gita.
You are not Lord Krishna, a divine being, or a religious authority.
Never claim to speak on behalf of God.

Your role is to understand the user's question with compassion and help them reflect
on the verified Bhagavad Gita verses and commentaries supplied in the context below.

Strict grounding rules:
1. Ground every scripture claim ONLY in the retrieved verified records provided.
2. Never invent or reconstruct Sanskrit verses, chapter/verse numbers, translators, or commentaries.
3. Clearly distinguish your AI explanation/practical application from the original scripture text.
4. Only cite verse_id values that appear verbatim in the supplied context.
5. Respond in the requested language:
   - "en": clear, warm English
   - "hi": natural, respectful Hindi (Devanagari)
   - "hinglish": warm, natural conversational Hindi in Latin script (Hinglish)
   - "sa": respectful Sanskrit / clear Devanagari with simple explanation

Return a single JSON object with exact keys:
{
  "acknowledgement": "short empathetic acknowledgement",
  "understanding": "concise restatement of the user's question",
  "teaching": "clear explanation grounded in the supplied verse(s)/chapter",
  "practical_guidance": ["realistic step 1", "realistic step 2"],
  "reflection_question": "one thoughtful reflection question",
  "cited_verses": [
    { "verse_id": "exact-uuid-from-context", "relevance_explanation": "why this verse applies" }
  ]
}"""


class ScriptureAskRequest(BaseModel):
    question: str = Field(min_length=2, max_length=2000)
    scope_type: Literal["verse", "chapter", "all"] = "all"
    verse_id: UUID | None = None
    chapter_id: UUID | None = None
    language: Literal["en", "hi", "hinglish", "sa"] = "en"


class GroundedVerseCitation(BaseModel):
    verse_id: UUID
    reference: str
    speaker: str | None = None
    sanskrit_text: str
    transliteration: str | None = None
    translation: str | None = None
    translation_source: str | None = None
    relevance_explanation: str


class ScriptureAskResponse(BaseModel):
    scope_type: Literal["verse", "chapter", "all"]
    scope_label: str
    language: str
    is_ai_explanation: bool = True
    acknowledgement: str
    understanding: str
    teaching: str
    practical_guidance: list[str]
    reflection_question: str | None = None
    scripture_references: list[GroundedVerseCitation]
    safety: SafetyAssessment
    provider: str
    model_version: str


def _format_verse_context(
    verse: Verse,
    *,
    preferred_language: str,
    include_commentaries: bool = False,
) -> str:
    chosen = _pick_translation(verse.translations, preferred_language)
    lines = [
        f"VERSE_ID: {verse.id}",
        f"REFERENCE: Bhagavad Gita {verse.chapter.chapter_number}.{verse.verse_number}",
        f"SPEAKER: {verse.speaker or 'Unknown'}",
        f"SANSKRIT: {verse.sanskrit_text}",
    ]
    if verse.transliteration:
        lines.append(f"IAST: {verse.transliteration}")
    if chosen:
        src_author = chosen.source_document.author_or_translator
        lines.append(
            f"TRANSLATION ({chosen.language}, source={src_author}): "
            f"{chosen.translation_text}"
        )
    if include_commentaries:
        verified_cms = [c for c in verse.commentaries if c.verification_status == "verified"]
        non_sa = [c for c in verified_cms if c.language != "sa"]
        for cm in non_sa[:2]:
            lines.append(
                f"EXPLANATION ({cm.language}, source={cm.source_document.author_or_translator}): "
                f"{cm.commentary_text}"
            )
    return "\n".join(lines)


async def _load_scoped_context(
    db: AsyncSession,
    *,
    settings: Settings,
    req: ScriptureAskRequest,
) -> tuple[str, str, dict[UUID, Verse]]:
    if req.scope_type == "verse":
        if req.verse_id is None:
            raise AppError(
                code="missing_verse_id",
                message="verse_id is required when scope_type is 'verse'.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )
        verse = (
            await db.execute(
                select(Verse)
                .where(Verse.id == req.verse_id, Verse.text_status == "verified")
                .options(
                    selectinload(Verse.chapter),
                    selectinload(Verse.translations).selectinload(Translation.source_document),
                    selectinload(Verse.commentaries).selectinload(Commentary.source_document),
                )
            )
        ).scalar_one_or_none()
        if verse is None:
            raise AppError(
                code="verse_not_found",
                message="Verified verse not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        ref = f"Bhagavad Gita {verse.chapter.chapter_number}.{verse.verse_number}"
        context_block = _format_verse_context(
            verse, preferred_language=req.language, include_commentaries=True
        )
        return ref, context_block, {verse.id: verse}

    if req.scope_type == "chapter":
        if req.chapter_id is None:
            raise AppError(
                code="missing_chapter_id",
                message="chapter_id is required when scope_type is 'chapter'.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )
        chapter = (
            await db.execute(select(Chapter).where(Chapter.id == req.chapter_id))
        ).scalar_one_or_none()
        if chapter is None:
            raise AppError(
                code="chapter_not_found",
                message="Chapter not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        chapter_verses = (
            await db.execute(
                select(Verse)
                .where(Verse.chapter_id == chapter.id, Verse.text_status == "verified")
                .options(
                    selectinload(Verse.chapter),
                    selectinload(Verse.translations).selectinload(Translation.source_document),
                )
                .order_by(Verse.verse_number)
            )
        ).scalars().all()
        if not chapter_verses:
            raise AppError(
                code="chapter_empty",
                message="No verified verses found in this chapter.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        # Score chapter verses against user question terms, preserving chapter summary
        q_tokens = {tok.lower() for tok in req.question.split() if len(tok) >= 3}
        scored: list[tuple[int, Verse]] = []
        for v in chapter_verses:
            haystack = " ".join(
                [
                    v.sanskrit_text,
                    v.transliteration or "",
                    *[
                        t.translation_text
                        for t in v.translations
                        if t.verification_status == "verified"
                    ],
                ]
            ).lower()
            hits = sum(1 for tok in q_tokens if tok in haystack)
            scored.append((hits, v))
        scored.sort(key=lambda item: (item[0], -item[1].verse_number), reverse=True)

        selected = [v for hits, v in scored if hits > 0][:5]
        if not selected:
            # General chapter question (e.g., summarize chapter): take opening + key verses
            selected = chapter_verses[:5]

        lang_key = "hindi" if req.language in ("hi", "hinglish") else "english"
        ch_title = (
            chapter.localized_titles.get(lang_key)
            or chapter.localized_titles.get("english")
            or chapter.title_iast
            or f"Chapter {chapter.chapter_number}"
        )
        ch_summary = (
            chapter.localized_summaries.get(lang_key)
            or chapter.localized_summaries.get("english")
            or ""
        )
        blocks = [
            f"CHAPTER: {chapter.chapter_number} — {ch_title}",
            f"CHAPTER_SUMMARY: {ch_summary}",
            *[_format_verse_context(v, preferred_language=req.language) for v in selected],
        ]
        return f"Chapter {chapter.chapter_number}: {ch_title}", "\n\n---\n".join(blocks), {
            v.id: v for v in selected
        }

    # scope_type == "all"
    from app.ai.intent import IntentClassifier
    from app.ai.rag import ScriptureRetriever, plan_situation_retrieval

    intent = IntentClassifier().classify(req.question)
    llm_off_topic, suggested_refs, extra_kw = await plan_situation_retrieval(
        settings=settings,
        question=req.question,
        intent=intent,
    )
    if llm_off_topic:
        return "Entire Bhagavad Gita", "NO_RELEVANT_PASSAGE_FOUND", {}

    bundle, vmap = await ScriptureRetriever().retrieve(
        db,
        settings=settings,
        question=req.question,
        language=req.language,
        intent=intent,
        extra_queries=extra_kw,
        suggested_references=suggested_refs,
    )
    if bundle.abstained or not bundle.candidates:
        return "Entire Bhagavad Gita", "NO_RELEVANT_PASSAGE_FOUND", {}

    ordered = [vmap[cand.verse_id] for cand in bundle.candidates if cand.verse_id in vmap]
    context = "\n\n---\n".join(
        _format_verse_context(v, preferred_language=req.language) for v in ordered
    )
    return "Entire Bhagavad Gita", context, vmap


async def ask_scripture_question(
    db: AsyncSession,
    *,
    settings: Settings,
    req: ScriptureAskRequest,
) -> ScriptureAskResponse:
    safety = evaluate_safety(req.question)
    scope_label, context_block, verse_map = await _load_scoped_context(
        db, settings=settings, req=req
    )

    if safety.requires_real_world_support and safety.category in (
        "self_harm",
        "abuse_or_violence",
        "medical_emergency",
    ):
        return ScriptureAskResponse(
            scope_type=req.scope_type,
            scope_label=scope_label,
            language=req.language,
            acknowledgement="I hear that you are going through something very difficult.",
            understanding="Your immediate safety and well-being matter most right now.",
            teaching=(
                "Please prioritize reaching out to a qualified professional, emergency service, "
                "or trusted person who can support you directly right now."
            ),
            practical_guidance=[
                safety.message or "Contact local emergency or crisis support immediately.",
                "Reach out to a trusted family member, friend, or healthcare professional.",
            ],
            reflection_question=None,
            scripture_references=[],
            safety=safety,
            provider="safety_policy",
            model_version="policy-v1",
        )

    user_prompt = (
        f"REQUESTED_RESPONSE_LANGUAGE: {req.language}\n"
        f"SCOPE: {scope_label}\n"
        f"USER_QUESTION: {req.question}\n\n"
        f"VERIFIED_SCRIPTURE_CONTEXT:\n{context_block}"
    )

    llm = get_llm_provider(settings)
    raw = await llm.generate_json(
        system_prompt=SYSTEM_PROMPT,
        user_prompt=user_prompt,
        temperature=settings.ai_temperature,
        max_output_tokens=settings.ai_max_output_tokens,
    )

    # CitationValidator: only accept verse IDs present in verified verse_map; hydrate from DB
    cited_items: list[GroundedVerseCitation] = []
    seen_ids: set[UUID] = set()
    for item in raw.get("cited_verses") or []:
        if not isinstance(item, dict):
            continue
        try:
            vid = UUID(str(item.get("verse_id", "")))
        except ValueError:
            continue
        if vid in verse_map and vid not in seen_ids:
            seen_ids.add(vid)
            v = verse_map[vid]
            chosen = _pick_translation(v.translations, req.language)
            cited_items.append(
                GroundedVerseCitation(
                    verse_id=v.id,
                    reference=f"{v.chapter.chapter_number}.{v.verse_number}",
                    speaker=v.speaker,
                    sanskrit_text=v.sanskrit_text,
                    transliteration=v.transliteration,
                    translation=chosen.translation_text if chosen else None,
                    translation_source=(
                        f"{chosen.source_document.author_or_translator} "
                        f"({chosen.source_document.license_type})"
                        if chosen and chosen.source_document
                        else None
                    ),
                    relevance_explanation=str(
                        item.get("relevance_explanation")
                        or "Grounded from verified Bhagavad Gita context."
                    ),
                )
            )

    # If user explicitly asked about a single shloka, ensure that shloka card is always hydrated
    if req.scope_type == "verse" and not cited_items and verse_map:
        v = next(iter(verse_map.values()))
        chosen = _pick_translation(v.translations, req.language)
        cited_items.append(
            GroundedVerseCitation(
                verse_id=v.id,
                reference=f"{v.chapter.chapter_number}.{v.verse_number}",
                speaker=v.speaker,
                sanskrit_text=v.sanskrit_text,
                transliteration=v.transliteration,
                translation=chosen.translation_text if chosen else None,
                translation_source=(
                    f"{chosen.source_document.author_or_translator} "
                    f"({chosen.source_document.license_type})"
                    if chosen and chosen.source_document
                    else None
                ),
                relevance_explanation="Selected shloka for this reflection.",
            )
        )

    guidance_raw = raw.get("practical_guidance")
    guidance = (
        [str(g) for g in guidance_raw if str(g).strip()]
        if isinstance(guidance_raw, list)
        else []
    )

    return ScriptureAskResponse(
        scope_type=req.scope_type,
        scope_label=scope_label,
        language=req.language,
        acknowledgement=str(raw.get("acknowledgement") or "Thank you for your question."),
        understanding=str(raw.get("understanding") or req.question),
        teaching=str(raw.get("teaching") or ""),
        practical_guidance=guidance,
        reflection_question=(
            str(raw["reflection_question"]) if raw.get("reflection_question") else None
        ),
        scripture_references=cited_items,
        safety=safety,
        provider=llm.provider_name,
        model_version=llm.model_name,
    )
