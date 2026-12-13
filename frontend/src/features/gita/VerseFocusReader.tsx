"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { SpeakButton } from "@/components/VoiceControls";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useAuth } from "@/features/auth/AuthContext";
import { ScriptureAskPanel } from "@/features/gita/ScriptureAskPanel";
import { ApiClientError, apiClient } from "@/lib/api";
import type {
  PreferredLanguage,
  VerseDetailResponse,
  VerseSummaryItem,
} from "@/types/api";

interface VerseFocusReaderProps {
  verses: VerseSummaryItem[];
  activeIndex: number;
  onChangeIndex: (index: number) => void;
  readVerseIds: Set<string>;
  onToggleRead: (verseId: string) => void;
  chapterTitle: string;
  language: PreferredLanguage;
}

type InsightTab = "translations" | "explanations" | "bhashyas";

export function VerseFocusReader({
  verses,
  activeIndex,
  onChangeIndex,
  readVerseIds,
  onToggleRead,
  chapterTitle,
  language,
}: VerseFocusReaderProps) {
  const { preferences } = useAuth();
  const verse = verses[activeIndex];
  const [showTranslit, setShowTranslit] = useState(true);
  const [contemplateMode, setContemplateMode] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [showJumpGrid, setShowJumpGrid] = useState(false);
  const [showAskShloka, setShowAskShloka] = useState(false);
  const [copied, setCopied] = useState(false);

  const [detail, setDetail] = useState<VerseDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<InsightTab>("explanations");

  useEffect(() => {
    setRevealed(false);
    setDetail(null);
    setDetailError(null);
    setCopied(false);
  }, [verse?.id]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowLeft" && activeIndex > 0) {
        onChangeIndex(activeIndex - 1);
      } else if (e.key === "ArrowRight" && activeIndex < verses.length - 1) {
        onChangeIndex(activeIndex + 1);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeIndex, verses.length, onChangeIndex]);

  if (!verse) {
    return null;
  }

  const isRead = readVerseIds.has(verse.id);
  const chapterReadCount = verses.filter((v) => readVerseIds.has(v.id)).length;
  const progressPct = Math.round(((activeIndex + 1) / verses.length) * 100);

  async function handleLoadInsights(tab: InsightTab) {
    setActiveTab(tab);
    if (detail && detail.id === verse.id) return;
    setLoadingDetail(true);
    setDetailError(null);
    try {
      const data = await apiClient.getVerseDetail(verse.id);
      setDetail(data);
    } catch (err) {
      setDetailError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : "Unable to load deeper insights.",
      );
    } finally {
      setLoadingDetail(false);
    }
  }

  async function handleCopy() {
    const text = [
      `Bhagavad Gita ${verse.reference}`,
      verse.sanskrit_text,
      verse.transliteration || "",
      verse.primary_translation || "",
    ]
      .filter(Boolean)
      .join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  const explanationItems =
    detail?.commentaries.filter((c) => c.language !== "sa") || [];
  const bhashyaItems =
    detail?.commentaries.filter((c) => c.language === "sa") || [];

  return (
    <div className="space-y-4">
      {/* Chapter progress + reading mode controls */}
      <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-amber-800">
              {chapterTitle}
            </p>
            <p className="text-sm font-medium text-slate-700">
              Verse {verse.verse_number} of {verses.length} ·{" "}
              <span className="text-emerald-700">
                {chapterReadCount}/{verses.length} read
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              suppressHydrationWarning
              onClick={() => setShowTranslit((v) => !v)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                showTranslit
                  ? "border-amber-300 bg-amber-50 text-amber-900"
                  : "border-stone-200 text-slate-600 hover:bg-stone-50"
              }`}
            >
              IAST {showTranslit ? "On" : "Off"}
            </button>
            <button
              type="button"
              suppressHydrationWarning
              onClick={() => {
                setContemplateMode((v) => !v);
                setRevealed(false);
              }}
              className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                contemplateMode
                  ? "border-indigo-300 bg-indigo-50 text-indigo-900"
                  : "border-stone-200 text-slate-600 hover:bg-stone-50"
              }`}
              title="Hide translation initially so you can reflect on the Sanskrit first"
            >
              Reflect First {contemplateMode ? "On" : "Off"}
            </button>
            <button
              type="button"
              suppressHydrationWarning
              onClick={() => setShowJumpGrid((v) => !v)}
              className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-stone-100"
            >
              {showJumpGrid ? "Hide Verse Map" : "Jump to Verse"}
            </button>
          </div>
        </div>

        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-stone-100">
          <div
            className="h-full rounded-full bg-amber-600 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {showJumpGrid && (
          <div className="mt-4 grid grid-cols-6 gap-1.5 sm:grid-cols-10 md:grid-cols-12">
            {verses.map((v, idx) => {
              const current = idx === activeIndex;
              const done = readVerseIds.has(v.id);
              return (
                <button
                  key={v.id}
                  type="button"
                  suppressHydrationWarning
                  onClick={() => {
                    onChangeIndex(idx);
                    setShowJumpGrid(false);
                  }}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                    current
                      ? "bg-amber-700 text-white"
                      : done
                        ? "bg-emerald-100 text-emerald-900 hover:bg-emerald-200"
                        : "bg-stone-100 text-slate-700 hover:bg-stone-200"
                  }`}
                >
                  {v.verse_number}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Main interactive Shloka Card */}
      <article className="rounded-2xl border border-amber-200/90 bg-white p-4 shadow-sm sm:rounded-3xl sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-amber-100 px-3.5 py-1 text-xs font-bold text-amber-950">
              Bhagavad Gita {verse.reference}
            </span>
            {verse.speaker && (
              <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-slate-600">
                {verse.speaker}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              suppressHydrationWarning
              onClick={() => setShowAskShloka((v) => !v)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                showAskShloka
                  ? "bg-amber-700 text-white"
                  : "border border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100"
              }`}
            >
              ✦ Ask about {verse.reference}
            </button>
            <button
              type="button"
              suppressHydrationWarning
              onClick={() => void handleCopy()}
              className="rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-stone-50"
            >
              {copied ? "Copied!" : "Copy Shloka"}
            </button>
            <button
              type="button"
              suppressHydrationWarning
              onClick={() => onToggleRead(verse.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                isRead
                  ? "bg-emerald-700 text-white hover:bg-emerald-800"
                  : "border border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
              }`}
            >
              {isRead ? "✓ Marked Read" : "Mark as Read"}
            </button>
          </div>
        </div>

        {/* Sanskrit Shloka */}
        <div className="mt-6 rounded-2xl bg-gradient-to-br from-amber-50/70 to-stone-50 p-5 sm:p-6">
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-900/80">
              Sanskrit Shloka
            </span>
            <SpeakButton
              text={verse.sanskrit_text}
              language="sa"
              enabled={preferences?.voice_output_enabled ?? true}
              label="Listen Shloka"
            />
          </div>
          <p
            lang="sa"
            className="font-devanagari whitespace-pre-line text-center text-2xl font-medium text-slate-950 sm:text-[1.65rem]"
          >
            {verse.sanskrit_text}
          </p>
          {showTranslit && verse.transliteration && (
            <p className="mt-4 whitespace-pre-line text-center text-sm italic leading-relaxed text-slate-600">
              {verse.transliteration}
            </p>
          )}
        </div>

        {/* Translation (or Reveal Prompt in Reflect-First Mode) */}
        <div className="mt-5">
          {contemplateMode && !revealed ? (
            <div className="rounded-2xl border border-dashed border-indigo-300 bg-indigo-50/40 p-6 text-center">
              <p className="text-sm text-indigo-950">
                Take a moment to read the Sanskrit verse and reflect on its
                meaning.
              </p>
              <button
                type="button"
                suppressHydrationWarning
                onClick={() => setRevealed(true)}
                className="mt-3 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800"
              >
                Reveal Translation
              </button>
            </div>
          ) : (
            verse.primary_translation && (
              <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Translation
                  </p>
                  <SpeakButton
                    text={verse.primary_translation}
                    language={language}
                    enabled={preferences?.voice_output_enabled ?? true}
                    label="Listen"
                  />
                </div>
                <p className="mt-2 text-base leading-relaxed text-slate-900">
                  {verse.primary_translation}
                </p>
                {verse.primary_translation_source && (
                  <p className="mt-2 text-xs text-slate-500">
                    Source: {verse.primary_translation_source}
                  </p>
                )}
              </div>
            )
          )}
        </div>

        {showAskShloka && (
          <div className="mt-5">
            <ScriptureAskPanel
              scopeType="verse"
              verseId={verse.id}
              verseReference={verse.reference}
              defaultLanguage={language}
            />
          </div>
        )}

        {/* Inline Deeper Insights Tabs (On-Demand) */}
        <div className="mt-6 border-t border-stone-200 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl<InsightTab>
              ariaLabel="Verse deeper insights"
              value={detail ? activeTab : "explanations"}
              options={[
                { value: "explanations", label: "Practical Explanations" },
                { value: "translations", label: "All Languages" },
                { value: "bhashyas", label: "Classical Bhashyas" },
              ]}
              onChange={(tab) => void handleLoadInsights(tab)}
            />

            {!detail && (
              <button
                type="button"
                suppressHydrationWarning
                onClick={() => void handleLoadInsights("explanations")}
                className="rounded-xl bg-amber-50 px-3.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                Load Deeper Insights ↓
              </button>
            )}

            <Link
              href={`/gita/verses/${verse.id}`}
              className="text-xs font-semibold text-amber-800 hover:underline"
            >
              Open standalone page →
            </Link>
          </div>

          {loadingDetail && (
            <p className="mt-4 text-xs text-slate-500">
              Loading verified insights…
            </p>
          )}
          {detailError && (
            <p className="mt-4 text-xs text-red-700">{detailError}</p>
          )}

          {detail && detail.id === verse.id && !loadingDetail && (
            <div className="mt-4 space-y-3">
              {activeTab === "explanations" &&
                (explanationItems.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No explanations recorded for this verse.
                  </p>
                ) : (
                  explanationItems.map((cm) => (
                    <div
                      key={cm.id}
                      className="rounded-xl border border-stone-200 bg-stone-50/50 p-4"
                    >
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-semibold uppercase text-amber-900">
                          {cm.language} Explanation
                        </span>
                        <span>
                          {cm.source.author_or_translator} ·{" "}
                          {cm.source.license_type}
                        </span>
                      </div>
                      <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-800">
                        {cm.commentary_text}
                      </p>
                    </div>
                  ))
                ))}

              {activeTab === "translations" &&
                detail.translations.map((tr) => (
                  <div
                    key={tr.id}
                    className="rounded-xl border border-stone-200 bg-stone-50/50 p-4"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="font-semibold uppercase text-slate-800">
                        {tr.language}
                      </span>
                      <span>
                        {tr.source.author_or_translator} ·{" "}
                        {tr.source.license_type}
                      </span>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-slate-800">
                      {tr.translation_text}
                    </p>
                  </div>
                ))}

              {activeTab === "bhashyas" &&
                (bhashyaItems.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No classical Sanskrit commentaries available for this verse.
                  </p>
                ) : (
                  bhashyaItems.map((cm) => (
                    <details
                      key={cm.id}
                      className="rounded-xl border border-stone-200 bg-stone-50/50 p-4"
                    >
                      <summary className="cursor-pointer text-xs font-semibold text-amber-950">
                        {cm.source.author_or_translator} (
                        {cm.source.license_type})
                      </summary>
                      <p
                        lang="sa"
                        className="font-devanagari mt-3 whitespace-pre-line text-sm text-slate-800"
                      >
                        {cm.commentary_text}
                      </p>
                    </details>
                  ))
                ))}
            </div>
          )}
        </div>

        {/* Previous / Next Navigation Bar */}
        <div className="mt-6 flex items-center justify-between gap-3 border-t border-stone-200 pt-5">
          <button
            type="button"
            suppressHydrationWarning
            disabled={activeIndex === 0}
            onClick={() => onChangeIndex(activeIndex - 1)}
            className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-stone-100 disabled:opacity-40"
          >
            ← Previous Verse
          </button>

          <span className="hidden text-xs text-slate-400 sm:inline">
            Tip: Use ← and → arrow keys to turn verses
          </span>

          <button
            type="button"
            suppressHydrationWarning
            disabled={activeIndex >= verses.length - 1}
            onClick={() => {
              if (!isRead) onToggleRead(verse.id);
              onChangeIndex(activeIndex + 1);
            }}
            className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-40"
          >
            {activeIndex >= verses.length - 1
              ? "End of Chapter"
              : "Save Read & Next →"}
          </button>
        </div>
      </article>
    </div>
  );
}
