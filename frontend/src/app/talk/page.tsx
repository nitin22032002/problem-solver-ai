"use client";

import { useCallback, useEffect, useState } from "react";

import { CustomSelect, type SelectOption } from "@/components/ui/CustomSelect";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useAuth } from "@/features/auth/AuthContext";
import { ConversationWorkspace } from "@/features/chat/ConversationWorkspace";
import { ScriptureAskPanel } from "@/features/gita/ScriptureAskPanel";
import { ApiClientError, apiClient } from "@/lib/api";
import { getReflectionCategory, getReflectionPrompt } from "@/lib/constants";
import type {
  AskScopeType,
  ChapterItem,
  VerseSummaryItem,
} from "@/types/api";

type TalkMode = "chat" | "scoped";

export default function TalkPage() {
  const { user, preferences, loading: authLoading } = useAuth();
  const [mode, setMode] = useState<TalkMode>("chat");
  const [scopeType, setScopeType] = useState<AskScopeType>("all");
  const [chapters, setChapters] = useState<ChapterItem[]>([]);
  const [selectedChapterId, setSelectedChapterId] = useState<string>("");
  const [verses, setVerses] = useState<VerseSummaryItem[]>([]);
  const [selectedVerseId, setSelectedVerseId] = useState<string>("");
  const [topicSlug, setTopicSlug] = useState<string | null>(null);
  const [customPrompt, setCustomPrompt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const topic = params.get("topic")?.trim() || null;
    const prompt = params.get("prompt")?.trim() || null;
    if (topic) setTopicSlug(topic);
    if (prompt) setCustomPrompt(prompt);
  }, []);

  const activeCategory = getReflectionCategory(topicSlug);
  const resolvedPrompt =
    customPrompt ||
    (activeCategory
      ? getReflectionPrompt(activeCategory, preferences?.preferred_language)
      : null);

  useEffect(() => {
    if (!authLoading && !user && resolvedPrompt) {
      setMode("scoped");
      setScopeType("all");
      if (typeof window !== "undefined" && window.location.search) {
        window.history.replaceState(null, "", "/talk");
      }
    }
  }, [authLoading, resolvedPrompt, user]);

  const handleTopicConsumed = useCallback(() => {
    setTopicSlug(null);
    setCustomPrompt(null);
    if (typeof window !== "undefined" && window.location.search) {
      window.history.replaceState(null, "", "/talk");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadChapters() {
      try {
        const scriptures = await apiClient.getScriptures();
        const gita =
          scriptures.find((s) => s.canonical_identifier === "bhagavad_gita") ||
          scriptures[0];
        if (!gita || cancelled) return;
        const chList = await apiClient.getChapters(gita.id);
        if (cancelled) return;
        setChapters(chList);
        if (chList.length > 0) {
          setSelectedChapterId(chList[0].id);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof ApiClientError || err instanceof Error
              ? err.message
              : "Failed to load Bhagavad Gita chapters.",
          );
        }
      }
    }
    void loadChapters();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedChapterId || scopeType !== "verse") return;
    let cancelled = false;
    async function loadVerses() {
      try {
        const lang = preferences?.preferred_language || "en";
        const list = await apiClient.getChapterVerses(selectedChapterId, lang);
        if (cancelled) return;
        setVerses(list);
        if (list.length > 0) {
          setSelectedVerseId(list[0].id);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof ApiClientError || err instanceof Error
              ? err.message
              : "Failed to load chapter verses.",
          );
        }
      }
    }
    void loadVerses();
    return () => {
      cancelled = true;
    };
  }, [selectedChapterId, scopeType, preferences?.preferred_language]);

  const chapterOptions: SelectOption<string>[] = chapters.map((ch) => ({
    value: ch.id,
    label: `Chapter ${ch.chapter_number} · ${
      ch.localized_titles?.english || ch.title_iast || ""
    }`,
    sublabel: ch.title_sanskrit || undefined,
    badge: `${ch.verse_count} v.`,
  }));

  const verseOptions: SelectOption<string>[] = verses.map((v) => ({
    value: v.id,
    label: `Shloka ${v.reference}${
      v.primary_translation ? ` — ${v.primary_translation.slice(0, 65)}…` : ""
    }`,
    sublabel: v.sanskrit_text.split("\n")[0],
  }));

  const activeChapter = chapters.find((c) => c.id === selectedChapterId);
  const activeVerse = verses.find((v) => v.id === selectedVerseId);
  const activeChapterLabel = activeChapter
    ? `Chapter ${activeChapter.chapter_number}: ${
        activeChapter.localized_titles?.english || activeChapter.title_iast || ""
      }`
    : null;

  return (
    <div className={`mx-auto space-y-4 sm:space-y-6 ${mode === "chat" ? "max-w-6xl" : "max-w-4xl"}`}>
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:rounded-3xl sm:p-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-amber-800 sm:text-xs">
              Grounded Reflection Workspace
            </p>
            <h1 className="mt-1 font-serif text-xl font-semibold text-slate-900 sm:text-3xl">
              {mode === "chat"
                ? "Krishna AI Guidance & Reflection"
                : "Ask About a Chapter, Shloka, or Life Situation"}
            </h1>
            <p className="mt-1.5 hidden max-w-2xl text-sm text-slate-600 sm:block">
              {mode === "chat"
                ? "Have a persistent multi-turn conversation grounded strictly in verified Bhagavad Gita verses with streaming responses."
                : "Choose whether to ground the AI guide in the entire Bhagavad Gita, a specific chapter, or one exact shloka."}
            </p>
          </div>

          <SegmentedControl<TalkMode>
            ariaLabel="Reflection mode"
            value={mode}
            options={[
              { value: "chat", label: "Multi-Turn Chat" },
              { value: "scoped", label: "Scoped Q&A" },
            ]}
            onChange={setMode}
            size="sm"
          />
        </div>

        {mode === "scoped" && (
          <div className="mt-5 space-y-4 border-t border-stone-100 pt-5">
            <div>
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Question Scope
              </span>
              <SegmentedControl<AskScopeType>
                ariaLabel="Question scope"
                value={scopeType}
                options={[
                  { value: "all", label: "Entire Gita" },
                  { value: "chapter", label: "Specific Chapter" },
                  { value: "verse", label: "Specific Shloka" },
                ]}
                onChange={setScopeType}
                size="md"
              />
            </div>

            {(scopeType === "chapter" || scopeType === "verse") && (
              <div className="grid gap-4 sm:grid-cols-2">
                <CustomSelect
                  id="talk-chapter-select"
                  label="Select Chapter"
                  value={selectedChapterId}
                  options={chapterOptions}
                  searchable
                  searchPlaceholder="Search chapter…"
                  onChange={setSelectedChapterId}
                />

                {scopeType === "verse" && (
                  <CustomSelect
                    id="talk-verse-select"
                    label="Select Shloka"
                    value={selectedVerseId}
                    options={verseOptions}
                    searchable
                    searchPlaceholder="Search shloka number or words…"
                    onChange={setSelectedVerseId}
                  />
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {mode === "chat" ? (
        <ConversationWorkspace
          initialTopicTitle={activeCategory?.label || null}
          initialPrompt={!authLoading && user ? resolvedPrompt : null}
          onTopicConsumed={handleTopicConsumed}
        />
      ) : (
        <>
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          <ScriptureAskPanel
            scopeType={scopeType}
            chapterId={scopeType === "chapter" ? selectedChapterId : null}
            chapterLabel={activeChapterLabel}
            verseId={scopeType === "verse" ? selectedVerseId : null}
            verseReference={activeVerse?.reference || null}
            defaultLanguage={preferences?.preferred_language || "en"}
            initialPrompt={!authLoading && !user ? resolvedPrompt : null}
          />
        </>
      )}
    </div>
  );
}
