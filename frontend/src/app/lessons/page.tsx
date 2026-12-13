"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { SpeakButton } from "@/components/VoiceControls";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useAuth } from "@/features/auth/AuthContext";
import { ApiClientError, apiClient } from "@/lib/api";
import { LANGUAGE_SEGMENTS } from "@/lib/constants";
import type { DailyLessonItem, PreferredLanguage } from "@/types/api";

const SUPPORTED_LANGS: PreferredLanguage[] = ["en", "hi", "hinglish", "sa"];

function normalizeLang(lang?: string | null): PreferredLanguage {
  if (lang && SUPPORTED_LANGS.includes(lang as PreferredLanguage)) {
    return lang as PreferredLanguage;
  }
  return "en";
}

export default function LessonsPage() {
  const { user, preferences } = useAuth();
  const [language, setLanguage] = useState<PreferredLanguage>("en");
  const [todayLesson, setTodayLesson] = useState<DailyLessonItem | null>(null);
  const [focusedLesson, setFocusedLesson] = useState<DailyLessonItem | null>(null);
  const [archive, setArchive] = useState<DailyLessonItem[]>([]);
  const [streakDays, setStreakDays] = useState<number>(0);
  const [totalCompleted, setTotalCompleted] = useState<number>(0);
  const [bookmarkedVerseIds, setBookmarkedVerseIds] = useState<Set<string>>(new Set());

  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (preferences?.preferred_language) {
      setLanguage(normalizeLang(preferences.preferred_language));
    }
  }, [preferences?.preferred_language]);

  const loadLessons = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const tz = preferences?.timezone;
      const [today, list] = await Promise.all([
        apiClient.getTodayLesson(language, tz),
        apiClient.listLessons(language, 20, 0),
      ]);
      setTodayLesson(today);
      setFocusedLesson(today);
      setArchive(list.items);

      if (user) {
        const [prog, bms] = await Promise.all([
          apiClient.getLessonProgress(),
          apiClient.listBookmarks(),
        ]);
        setStreakDays(prog.current_streak_days);
        setTotalCompleted(prog.total_completed);
        setBookmarkedVerseIds(new Set(bms.map((b) => b.verse_id)));
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not load daily lessons.",
      );
    } finally {
      setLoading(false);
    }
  }, [language, preferences?.timezone, user]);

  useEffect(() => {
    void loadLessons();
  }, [loadLessons]);

  const activeLesson = focusedLesson || todayLesson;

  const handleMarkComplete = async (lessonId: string) => {
    if (!user || busyAction) return;
    setBusyAction(true);
    setError(null);
    setNotice(null);
    try {
      const done = await apiClient.completeLesson(lessonId);
      setFocusedLesson((prev) =>
        prev && prev.id === lessonId
          ? { ...prev, completed: true, completed_at: done.completed_at }
          : prev,
      );
      setTodayLesson((prev) =>
        prev && prev.id === lessonId
          ? { ...prev, completed: true, completed_at: done.completed_at }
          : prev,
      );
      setArchive((prev) =>
        prev.map((item) =>
          item.id === lessonId
            ? { ...item, completed: true, completed_at: done.completed_at }
            : item,
        ),
      );
      const prog = await apiClient.getLessonProgress();
      setStreakDays(prog.current_streak_days);
      setTotalCompleted(prog.total_completed);
      setNotice("Lesson marked as completed!");
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not mark lesson complete.",
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleBookmark = async (verseId: string) => {
    if (!user || busyAction) return;
    setBusyAction(true);
    setError(null);
    try {
      if (bookmarkedVerseIds.has(verseId)) {
        await apiClient.deleteBookmark(verseId);
        setBookmarkedVerseIds((prev) => {
          const next = new Set(prev);
          next.delete(verseId);
          return next;
        });
        setNotice("Removed from your saved bookmarks.");
      } else {
        await apiClient.saveBookmark({ verse_id: verseId });
        setBookmarkedVerseIds((prev) => new Set(prev).add(verseId));
        setNotice("Verse bookmarked in My Journey.");
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not update bookmark.",
      );
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <section className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-amber-800">
              Timezone-Aware Daily Study
            </p>
            <h1 className="mt-1 font-serif text-3xl font-semibold text-slate-900">
              Daily Bhagavad Gita Lesson
            </h1>
            <p className="mt-1.5 text-sm text-slate-600">
              One focused shloka, clear meaning, real-life context, and a concrete daily action
              {preferences?.timezone ? ` (${preferences.timezone})` : ""}.
            </p>
          </div>

          <div className="flex flex-col items-start gap-2 sm:items-end">
            <SegmentedControl
              ariaLabel="Lesson language"
              value={language}
              options={LANGUAGE_SEGMENTS}
              onChange={setLanguage}
            />
            {user && (
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-900">
                  {streakDays} day streak
                </span>
                <span>· {totalCompleted} completed</span>
              </div>
            )}
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading daily reflection lesson…
        </div>
      ) : activeLesson ? (
        <article className="rounded-3xl border border-amber-200/80 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
                BG {activeLesson.verse.reference}
              </span>
              <span className="text-xs font-medium text-slate-500">
                {activeLesson.lesson_date}
              </span>
              {activeLesson.completed && (
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                  Completed
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <SpeakButton
                text={[
                  activeLesson.title,
                  activeLesson.verse.sanskrit_text,
                  activeLesson.verse.translation,
                  activeLesson.explanation,
                  activeLesson.practical_action,
                  activeLesson.reflection_question,
                ]
                  .filter(Boolean)
                  .join(". ")}
                language={language}
                enabled={preferences?.voice_output_enabled ?? true}
                label="Listen Lesson"
              />
              {user && (
                <button
                  type="button"
                  suppressHydrationWarning
                  disabled={busyAction}
                  onClick={() => void handleToggleBookmark(activeLesson.verse_id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    bookmarkedVerseIds.has(activeLesson.verse_id)
                      ? "border-amber-400 bg-amber-50 text-amber-900"
                      : "border-stone-300 bg-white text-slate-700 hover:bg-stone-50"
                  }`}
                >
                  {bookmarkedVerseIds.has(activeLesson.verse_id)
                    ? "Bookmarked"
                    : "Bookmark Verse"}
                </button>
              )}
            </div>
          </div>

          <h2 className="mt-4 font-serif text-2xl font-bold text-slate-900">
            {activeLesson.title}
          </h2>

          <div className="mt-5 rounded-2xl border border-amber-200/70 bg-[#FAF7F2] p-5">
            <p className="font-devanagari whitespace-pre-line text-lg leading-relaxed text-slate-950">
              {activeLesson.verse.sanskrit_text}
            </p>
            {activeLesson.verse.transliteration && (
              <p className="mt-2 whitespace-pre-line text-xs italic text-slate-600">
                {activeLesson.verse.transliteration}
              </p>
            )}
            {activeLesson.verse.translation && (
              <p className="mt-3 border-t border-stone-200 pt-3 text-sm leading-relaxed text-slate-800">
                {activeLesson.verse.translation}
              </p>
            )}
            {activeLesson.verse.translation_source && (
              <p className="mt-1.5 text-[11px] text-slate-500">
                Source: {activeLesson.verse.translation_source}
              </p>
            )}
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-stone-200 bg-stone-50/60 p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-900">
                Explanation
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                {activeLesson.explanation}
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-stone-50/60 p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-900">
                Real-Life Example
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                {activeLesson.real_life_example}
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-amber-50/40 p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-900">
                Practical Action Today
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-800">
                {activeLesson.practical_action}
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-amber-50/40 p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-900">
                Reflection Question
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-800">
                {activeLesson.reflection_question}
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 pt-5">
            <div className="flex flex-wrap gap-3">
              <Link
                href={`/gita/verses/${activeLesson.verse_id}`}
                className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-stone-50"
              >
                Explore Full Verse &amp; Commentaries
              </Link>
              <Link
                href="/talk"
                className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                Discuss in Talk Workspace
              </Link>
            </div>

            {user ? (
              <button
                type="button"
                suppressHydrationWarning
                disabled={busyAction || activeLesson.completed}
                onClick={() => void handleMarkComplete(activeLesson.id)}
                className={`rounded-xl px-5 py-2 text-sm font-semibold transition ${
                  activeLesson.completed
                    ? "bg-emerald-700 text-white opacity-90"
                    : "bg-amber-700 text-white hover:bg-amber-800"
                }`}
              >
                {activeLesson.completed ? "Completed Today ✓" : "Mark Lesson Complete"}
              </button>
            ) : (
              <Link
                href="/login"
                className="rounded-xl bg-amber-700 px-5 py-2 text-sm font-semibold text-white hover:bg-amber-800"
              >
                Sign in to Track Progress
              </Link>
            )}
          </div>
        </article>
      ) : null}

      {archive.length > 0 && (
        <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
          <h3 className="font-serif text-lg font-semibold text-slate-900">
            Recent Published Lessons
          </h3>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {archive.map((item) => {
              const selected = activeLesson?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  suppressHydrationWarning
                  onClick={() => setFocusedLesson(item)}
                  className={`rounded-xl border p-4 text-left transition ${
                    selected
                      ? "border-amber-400 bg-amber-50/60"
                      : "border-stone-200 hover:border-amber-300 hover:bg-stone-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-amber-800">
                      BG {item.verse.reference} · {item.lesson_date}
                    </span>
                    {item.completed && (
                      <span className="font-semibold text-emerald-700">Completed</span>
                    )}
                  </div>
                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    {item.title}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
