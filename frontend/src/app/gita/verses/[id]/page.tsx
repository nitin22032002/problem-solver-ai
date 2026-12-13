"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { SpeakButton } from "@/components/VoiceControls";
import { useAuth } from "@/features/auth/AuthContext";
import { ScriptureAskPanel } from "@/features/gita/ScriptureAskPanel";
import { ApiClientError, apiClient } from "@/lib/api";
import type { VerseDetailResponse } from "@/types/api";

export default function VerseDetailPage() {
  const { user, preferences } = useAuth();
  const params = useParams<{ id: string }>();
  const verseId = params?.id;

  const [verse, setVerse] = useState<VerseDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [bookmarked, setBookmarked] = useState(false);
  const [bookmarkBusy, setBookmarkBusy] = useState(false);

  useEffect(() => {
    if (!verseId) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const data = await apiClient.getVerseDetail(verseId);
        if (!cancelled) setVerse(data);
        if (user) {
          const bms = await apiClient.listBookmarks();
          if (!cancelled) {
            setBookmarked(bms.some((b) => b.verse_id === verseId));
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof ApiClientError || err instanceof Error
              ? err.message
              : "Unable to load verse.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [verseId, user]);

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl rounded-2xl border border-stone-200 bg-white p-8 text-sm text-slate-500">
        Loading verse details…
      </div>
    );
  }

  if (error || !verse) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-red-200 bg-red-50 p-8 text-sm text-red-800">
        <p>{error || "Verse not found."}</p>
        <Link
          href="/gita"
          className="mt-4 inline-block font-semibold text-amber-900 hover:underline"
        >
          ← Back to Bhagavad Gita Explorer
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between">
        <Link
          href="/gita"
          className="text-sm font-semibold text-amber-800 hover:underline"
        >
          ← Back to Bhagavad Gita Explorer
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {user && (
            <button
              type="button"
              suppressHydrationWarning
              disabled={bookmarkBusy}
              onClick={async () => {
                if (!verse) return;
                setBookmarkBusy(true);
                try {
                  if (bookmarked) {
                    await apiClient.deleteBookmark(verse.id);
                    setBookmarked(false);
                  } else {
                    await apiClient.saveBookmark({ verse_id: verse.id });
                    setBookmarked(true);
                  }
                } finally {
                  setBookmarkBusy(false);
                }
              }}
              className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                bookmarked
                  ? "border-amber-400 bg-amber-50 text-amber-900"
                  : "border-stone-300 bg-white text-slate-700 hover:bg-stone-50"
              }`}
            >
              {bookmarked ? "Bookmarked" : "Bookmark Verse"}
            </button>
          )}
          <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-900">
            Verified Source Record
          </span>
        </div>
      </div>

      <section className="rounded-3xl border border-amber-200/80 bg-white p-8 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="font-serif text-2xl font-semibold text-slate-900">
            Bhagavad Gita {verse.reference}
          </h1>
          {verse.speaker && (
            <span className="text-sm text-slate-600">Speaker: {verse.speaker}</span>
          )}
        </div>

        <div className="mt-5 rounded-2xl bg-amber-50/50 p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-amber-900">
              Original Sanskrit
            </p>
            <SpeakButton
              text={verse.sanskrit_text}
              language="sa"
              enabled={preferences?.voice_output_enabled ?? true}
              label="Listen Shloka"
            />
          </div>
          <p
            lang="sa"
            className="font-devanagari mt-2 whitespace-pre-line text-xl text-slate-950"
          >
            {verse.sanskrit_text}
          </p>
        </div>

        {verse.transliteration && (
          <div className="mt-4 rounded-2xl border border-stone-200 bg-stone-50 p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              IAST Transliteration
            </p>
            <p className="mt-2 whitespace-pre-line text-sm italic leading-relaxed text-slate-700">
              {verse.transliteration}
            </p>
          </div>
        )}
      </section>

      <ScriptureAskPanel
        scopeType="verse"
        verseId={verse.id}
        verseReference={verse.reference}
        defaultLanguage={preferences?.preferred_language || "en"}
      />

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold text-slate-900">
          Verified Translations ({verse.translations.length})
        </h2>
        {verse.translations.map((tr) => (
          <article
            key={tr.id}
            className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-semibold uppercase text-slate-700">
                {tr.language}
              </span>
              <span className="text-xs text-slate-500">
                {tr.source.author_or_translator} · {tr.source.license_type}
              </span>
            </div>
            <p className="mt-3 text-base leading-relaxed text-slate-800">
              {tr.translation_text}
            </p>
            <p className="mt-2 text-xs text-slate-400">{tr.source.title}</p>
          </article>
        ))}
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="font-serif text-xl font-semibold text-slate-900">
            Commentaries & Classical Bhashyas ({verse.commentaries.length})
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Commentaries and explanations are attributed separately from canonical
            Sanskrit verse text.
          </p>
        </div>

        {verse.commentaries.map((cm) => (
          <article
            key={cm.id}
            className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                {cm.source.author_or_translator} ({cm.language.toUpperCase()})
              </span>
              <span className="text-xs text-slate-500">
                {cm.source.license_type}
              </span>
            </div>
            <p
              lang={cm.language === "sa" ? "sa" : undefined}
              className={`mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-700 ${
                cm.language === "sa" ? "font-devanagari" : ""
              }`}
            >
              {cm.commentary_text}
            </p>
          </article>
        ))}
      </section>
    </div>
  );
}
