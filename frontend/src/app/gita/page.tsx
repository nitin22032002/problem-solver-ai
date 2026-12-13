"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";

import { MicButton, SpeakButton } from "@/components/VoiceControls";
import { CustomSelect, type SelectOption } from "@/components/ui/CustomSelect";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useAuth } from "@/features/auth/AuthContext";
import { ScriptureAskPanel } from "@/features/gita/ScriptureAskPanel";
import { VerseFocusReader } from "@/features/gita/VerseFocusReader";
import { ApiClientError, apiClient } from "@/lib/api";
import { LANGUAGE_SEGMENTS } from "@/lib/constants";
import type {
  ChapterItem,
  PreferredLanguage,
  ScriptureItem,
  SearchResultItem,
  VerseSummaryItem,
} from "@/types/api";

const THEME_SHORTCUTS = [
  { label: "Duty & Action", query: "action" },
  { label: "Calm Mind", query: "peace" },
  { label: "Fear & Courage", query: "fear" },
  { label: "Self-Mastery", query: "mind" },
  { label: "Devotion", query: "devotion" },
  { label: "Anger & Desire", query: "anger" },
];

const READ_STORAGE_KEY = "sps_gita_read_verses_v1";

export default function GitaExplorerPage() {
  const { preferences } = useAuth();
  const [language, setLanguage] = useState<PreferredLanguage>("en");
  const [scripture, setScripture] = useState<ScriptureItem | null>(null);
  const [chapters, setChapters] = useState<ChapterItem[]>([]);
  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(null);
  const [verses, setVerses] = useState<VerseSummaryItem[]>([]);

  const [viewMode, setViewMode] = useState<"focus" | "list">("focus");
  const [activeVerseIndex, setActiveVerseIndex] = useState(0);
  const [pendingVerseNumber, setPendingVerseNumber] = useState<number | null>(
    null,
  );
  const [showChapterDrawer, setShowChapterDrawer] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [showChapterAsk, setShowChapterAsk] = useState(false);
  const [readVerseIds, setReadVerseIds] = useState<Set<string>>(new Set());

  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchResultItem[] | null>(
    null,
  );

  const [loadingChapters, setLoadingChapters] = useState(true);
  const [loadingVerses, setLoadingVerses] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(READ_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as string[];
        if (Array.isArray(parsed)) setReadVerseIds(new Set(parsed));
      }
    } catch {
      // Ignore invalid localStorage state
    }
  }, []);

  useEffect(() => {
    if (preferences?.preferred_language) {
      setLanguage(preferences.preferred_language);
    }
  }, [preferences?.preferred_language]);

  useEffect(() => {
    let cancelled = false;
    async function loadCorpus() {
      setLoadingChapters(true);
      setError(null);
      try {
        const scriptures = await apiClient.getScriptures();
        if (cancelled) return;
        const gita =
          scriptures.find((s) => s.canonical_identifier === "bhagavad_gita") ||
          scriptures[0] ||
          null;
        setScripture(gita);
        if (!gita) {
          setChapters([]);
          return;
        }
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
      } finally {
        if (!cancelled) setLoadingChapters(false);
      }
    }
    void loadCorpus();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedChapterId) return;
    let cancelled = false;
    async function loadVerses() {
      setLoadingVerses(true);
      try {
        const list = await apiClient.getChapterVerses(selectedChapterId!, language);
        if (cancelled) return;
        setVerses(list);
        if (pendingVerseNumber !== null) {
          const foundIdx = list.findIndex(
            (v) => v.verse_number === pendingVerseNumber,
          );
          setActiveVerseIndex(foundIdx >= 0 ? foundIdx : 0);
          setPendingVerseNumber(null);
        } else {
          setActiveVerseIndex((prev) =>
            prev >= list.length ? 0 : prev,
          );
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof ApiClientError || err instanceof Error
              ? err.message
              : "Failed to load chapter verses.",
          );
        }
      } finally {
        if (!cancelled) setLoadingVerses(false);
      }
    }
    void loadVerses();
    return () => {
      cancelled = true;
    };
  }, [selectedChapterId, language, pendingVerseNumber]);

  function toggleRead(verseId: string) {
    setReadVerseIds((prev) => {
      const next = new Set(prev);
      if (next.has(verseId)) {
        next.delete(verseId);
      } else {
        next.add(verseId);
      }
      try {
        window.localStorage.setItem(
          READ_STORAGE_KEY,
          JSON.stringify(Array.from(next)),
        );
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }

  async function runSearch(searchText: string) {
    const cleaned = searchText.trim();
    if (!cleaned) {
      setSearchResults(null);
      return;
    }
    setQuery(cleaned);
    setSearching(true);
    setError(null);
    try {
      const resp = await apiClient.searchScriptures(cleaned, language, 15);
      setSearchResults(resp.results);
    } catch (err) {
      setError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : "Search failed.",
      );
    } finally {
      setSearching(false);
    }
  }

  async function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runSearch(query);
  }

  function openInFocusMode(chapterNumber: number, verseNumber: number) {
    const targetChapter = chapters.find(
      (c) => c.chapter_number === chapterNumber,
    );
    if (!targetChapter) return;
    setSearchResults(null);
    setViewMode("focus");
    setPendingVerseNumber(verseNumber);
    if (targetChapter.id === selectedChapterId) {
      const idx = verses.findIndex((v) => v.verse_number === verseNumber);
      if (idx >= 0) {
        setActiveVerseIndex(idx);
        setPendingVerseNumber(null);
      }
    } else {
      setSelectedChapterId(targetChapter.id);
    }
  }

  function handleSurpriseVerse() {
    if (chapters.length === 0) return;
    const randomCh = chapters[Math.floor(Math.random() * chapters.length)];
    const maxV = Math.max(1, randomCh.verse_count || 1);
    const randomV = Math.floor(Math.random() * maxV) + 1;
    openInFocusMode(randomCh.chapter_number, randomV);
  }

  const selectedChapterIndex = chapters.findIndex(
    (c) => c.id === selectedChapterId,
  );
  const selectedChapter =
    selectedChapterIndex >= 0 ? chapters[selectedChapterIndex] : null;
  const summaryLanguageKey =
    language === "hi" ? "hindi" : language === "sa" ? "sanskrit" : "english";

  function resolveChapterName(ch: ChapterItem): string {
    if (language === "hi") {
      return (
        ch.localized_titles?.hindi ||
        ch.localized_titles?.english ||
        ch.title_iast ||
        `Chapter ${ch.chapter_number}`
      );
    }
    if (language === "sa") {
      return (
        ch.localized_titles?.sanskrit ||
        ch.title_sanskrit ||
        ch.localized_titles?.hindi ||
        ch.title_iast ||
        `Chapter ${ch.chapter_number}`
      );
    }
    // Both "en" and "hinglish" use Roman script titles (English + IAST, never Devanagari Hindi)
    return (
      ch.localized_titles?.english ||
      ch.title_iast ||
      `Chapter ${ch.chapter_number}`
    );
  }

  const selectedChapterTitle = selectedChapter
    ? `Chapter ${selectedChapter.chapter_number}: ${resolveChapterName(selectedChapter)}`
    : "";

  const chapterSelectOptions: SelectOption<string>[] = chapters.map((ch) => {
    const title = resolveChapterName(ch);
    const sublabel =
      language === "hi" || language === "sa"
        ? ch.title_sanskrit || undefined
        : ch.title_iast || undefined;
    return {
      value: ch.id,
      label: `Chapter ${ch.chapter_number} · ${title}`,
      sublabel,
      badge: `${ch.verse_count} v.`,
    };
  });

  return (
    <div className="space-y-6">
      {/* Header + Discovery Toolbar */}
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:rounded-3xl sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3 sm:gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-amber-800 sm:text-xs">
              Interactive Scripture Reader · {readVerseIds.size}/700 Verses Read
            </p>
            <h1 className="mt-1 font-serif text-2xl font-semibold text-slate-900 sm:text-3xl">
              {scripture?.name || "Śrīmad Bhagavad Gītā"}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              suppressHydrationWarning
              onClick={handleSurpriseVerse}
              disabled={chapters.length === 0}
              className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-50"
            >
              ✦ Surprise Verse
            </button>

            <SegmentedControl<"focus" | "list">
              ariaLabel="Reading mode"
              value={viewMode}
              options={[
                { value: "focus", label: "Focus Reader" },
                { value: "list", label: "Chapter List" },
              ]}
              onChange={setViewMode}
            />

            <SegmentedControl<PreferredLanguage>
              ariaLabel="Translation language"
              value={language}
              options={LANGUAGE_SEGMENTS}
              onChange={setLanguage}
            />
          </div>
        </div>

        {/* Search + Theme Discovery Chips */}
        <form onSubmit={handleSearch} className="mt-4 flex flex-col gap-2 sm:mt-5 sm:flex-row sm:flex-wrap">
          <input
            type="text"
            suppressHydrationWarning
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='Jump to "2.47" or search themes like "calm", "duty", "fear"…'
            className="min-w-0 flex-1 rounded-xl border border-stone-300 px-3.5 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20 sm:px-4"
          />
          <MicButton
            language={language}
            enabled={preferences?.voice_input_enabled ?? true}
            disabled={searching}
            onTranscript={(transcript) => void runSearch(transcript)}
            onError={(msg) => setError(msg)}
          />
          <button
            type="submit"
            disabled={searching}
            suppressHydrationWarning
            className="rounded-xl bg-amber-700 px-5 py-2 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
          >
            {searching ? "Searching…" : "Search"}
          </button>
          {searchResults !== null && (
            <button
              type="button"
              suppressHydrationWarning
              onClick={() => {
                setQuery("");
                setSearchResults(null);
              }}
              className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-stone-100"
            >
              Back to Reader
            </button>
          )}
        </form>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">
            Explore by theme:
          </span>
          {THEME_SHORTCUTS.map((theme) => (
            <button
              key={theme.label}
              type="button"
              suppressHydrationWarning
              onClick={() => void runSearch(theme.query)}
              className="rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-xs font-medium text-slate-700 hover:border-amber-300 hover:bg-amber-50"
            >
              {theme.label}
            </button>
          ))}
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {searchResults !== null ? (
        <section className="space-y-4">
          <h2 className="font-serif text-xl font-semibold text-slate-900">
            Matching Verses ({searchResults.length})
          </h2>
          {searchResults.length === 0 ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-6 text-sm text-slate-600">
              No verified Bhagavad Gita verses matched your search.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {searchResults.map((hit) => (
                <article
                  key={hit.verse_id}
                  className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-950">
                        BG {hit.reference}
                      </span>
                      <div className="flex items-center gap-2">
                        <SpeakButton
                          text={[hit.sanskrit_text, hit.matched_translation]
                            .filter(Boolean)
                            .join(". ")}
                          language={language}
                          enabled={preferences?.voice_output_enabled ?? true}
                          label="Listen"
                        />
                        <span className="text-xs uppercase text-slate-400">
                          {hit.match_type}
                        </span>
                      </div>
                    </div>
                    <p
                      lang="sa"
                      className="font-devanagari mt-3 whitespace-pre-line text-base text-slate-900"
                    >
                      {hit.sanskrit_text}
                    </p>
                    {hit.matched_translation && (
                      <p className="mt-2 line-clamp-3 text-sm text-slate-700">
                        {hit.matched_translation}
                      </p>
                    )}
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-stone-100 pt-3">
                    <button
                      type="button"
                      suppressHydrationWarning
                      onClick={() =>
                        openInFocusMode(hit.chapter_number, hit.verse_number)
                      }
                      className="text-xs font-semibold text-amber-800 hover:underline"
                    >
                      Read in Focus Mode →
                    </button>
                    <Link
                      href={`/gita/verses/${hit.verse_id}`}
                      className="text-xs text-slate-500 hover:underline"
                    >
                      Full details
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : loadingChapters ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-8 text-sm text-slate-500">
          Loading Bhagavad Gita chapters…
        </div>
      ) : chapters.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-8 text-sm text-slate-600">
          No verified chapters have been published yet.
        </div>
      ) : (
        <div className="space-y-5">
          {/* Compact Interactive Chapter Bar + Collapsible 18-Chapter Grid */}
          <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-1 flex-wrap items-center gap-2">
                <button
                  type="button"
                  suppressHydrationWarning
                  disabled={selectedChapterIndex <= 0}
                  onClick={() => {
                    if (selectedChapterIndex > 0) {
                      setActiveVerseIndex(0);
                      setSelectedChapterId(chapters[selectedChapterIndex - 1].id);
                    }
                  }}
                  title="Previous chapter"
                  className="rounded-xl border border-stone-200 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-stone-100 disabled:opacity-40"
                >
                  ←
                </button>

                <CustomSelect
                  id="chapter-select"
                  value={selectedChapterId || ""}
                  options={chapterSelectOptions}
                  searchable
                  searchPlaceholder="Search chapter name or number…"
                  className="min-w-0 flex-1 sm:min-w-[260px] sm:max-w-md"
                  onChange={(newId) => {
                    setActiveVerseIndex(0);
                    setSelectedChapterId(newId);
                  }}
                />

                <button
                  type="button"
                  suppressHydrationWarning
                  disabled={
                    selectedChapterIndex < 0 ||
                    selectedChapterIndex >= chapters.length - 1
                  }
                  onClick={() => {
                    if (
                      selectedChapterIndex >= 0 &&
                      selectedChapterIndex < chapters.length - 1
                    ) {
                      setActiveVerseIndex(0);
                      setSelectedChapterId(chapters[selectedChapterIndex + 1].id);
                    }
                  }}
                  title="Next chapter"
                  className="rounded-xl border border-stone-200 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-stone-100 disabled:opacity-40"
                >
                  →
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  suppressHydrationWarning
                  onClick={() => setShowChapterAsk((v) => !v)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    showChapterAsk
                      ? "bg-amber-700 text-white"
                      : "border border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100"
                  }`}
                >
                  ✦ Ask about Chapter {selectedChapter?.chapter_number || ""}
                </button>
                <button
                  type="button"
                  suppressHydrationWarning
                  onClick={() => setShowSummary((v) => !v)}
                  className="rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-stone-50"
                >
                  {showSummary ? "Hide Summary" : "Chapter Overview"}
                </button>
                <button
                  type="button"
                  suppressHydrationWarning
                  onClick={() => setShowChapterDrawer((v) => !v)}
                  className="rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-stone-50"
                >
                  {showChapterDrawer ? "Close 18 Chapters" : "All 18 Chapters"}
                </button>
              </div>
            </div>

            {showChapterDrawer && (
              <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {chapters.map((ch) => {
                  const active = ch.id === selectedChapterId;
                  const title = resolveChapterName(ch);
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      suppressHydrationWarning
                      onClick={() => {
                        setActiveVerseIndex(0);
                        setSelectedChapterId(ch.id);
                        setShowChapterDrawer(false);
                      }}
                      className={`rounded-xl border p-3 text-left transition-colors ${
                        active
                          ? "border-amber-400 bg-amber-50 text-amber-950"
                          : "border-stone-200 hover:bg-stone-50 text-slate-700"
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span>Chapter {ch.chapter_number}</span>
                        <span className="text-slate-500">
                          {ch.verse_count} v.
                        </span>
                      </div>
                      <div className="mt-0.5 text-sm font-medium">{title}</div>
                    </button>
                  );
                })}
              </div>
            )}

            {showSummary && selectedChapter && (
              <div className="mt-4 rounded-xl bg-amber-50/50 p-4 text-sm text-slate-700">
                <p
                  className={`text-base font-semibold text-amber-950 ${
                    language === "hi" || language === "sa" ? "font-devanagari" : ""
                  }`}
                >
                  {language === "hi" || language === "sa"
                    ? selectedChapter.title_sanskrit
                    : selectedChapter.title_iast || resolveChapterName(selectedChapter)}
                </p>
                <p className="mt-2 leading-relaxed">
                  {selectedChapter.localized_summaries?.[summaryLanguageKey] ||
                    selectedChapter.localized_summaries?.english}
                </p>
              </div>
            )}

            {showChapterAsk && selectedChapter && (
              <div className="mt-4">
                <ScriptureAskPanel
                  scopeType="chapter"
                  chapterId={selectedChapter.id}
                  chapterLabel={selectedChapterTitle}
                  defaultLanguage={language}
                  onSelectVerseId={(vid) => {
                    const idx = verses.findIndex((v) => v.id === vid);
                    if (idx >= 0) {
                      setViewMode("focus");
                      setActiveVerseIndex(idx);
                      setShowChapterAsk(false);
                    }
                  }}
                />
              </div>
            )}
          </div>

          {loadingVerses ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-8 text-sm text-slate-500">
              Loading verses…
            </div>
          ) : viewMode === "focus" ? (
            <VerseFocusReader
              verses={verses}
              activeIndex={activeVerseIndex}
              onChangeIndex={setActiveVerseIndex}
              readVerseIds={readVerseIds}
              onToggleRead={toggleRead}
              chapterTitle={selectedChapterTitle}
              language={language}
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {verses.map((v, idx) => (
                <article
                  key={v.id}
                  className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-slate-800">
                        Verse {v.reference}
                      </span>
                      <div className="flex items-center gap-2">
                        <SpeakButton
                          text={v.sanskrit_text}
                          language="sa"
                          enabled={preferences?.voice_output_enabled ?? true}
                          label="Listen"
                        />
                        {readVerseIds.has(v.id) && (
                          <span className="text-xs font-semibold text-emerald-700">
                            ✓ Read
                          </span>
                        )}
                      </div>
                    </div>
                    <p
                      lang="sa"
                      className="font-devanagari mt-3 whitespace-pre-line text-base text-slate-900"
                    >
                      {v.sanskrit_text}
                    </p>
                    {v.primary_translation && (
                      <p className="mt-3 text-sm leading-relaxed text-slate-700">
                        {v.primary_translation}
                      </p>
                    )}
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-stone-100 pt-3">
                    <button
                      type="button"
                      suppressHydrationWarning
                      onClick={() => {
                        setActiveVerseIndex(idx);
                        setViewMode("focus");
                      }}
                      className="text-xs font-semibold text-amber-800 hover:underline"
                    >
                      Open in Focus Reader →
                    </button>
                    <Link
                      href={`/gita/verses/${v.id}`}
                      className="text-xs text-slate-500 hover:underline"
                    >
                      Full details
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
