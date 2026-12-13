"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useAuth } from "@/features/auth/AuthContext";
import { apiClient } from "@/lib/api";
import type { DailyLessonItem } from "@/types/api";

const QUICK_TOPICS = [
  "Career & Purpose",
  "Fear & Uncertainty",
  "Relationships",
  "Anger & Self-Control",
  "Duty & Discipline",
  "Decision-Making",
];

export default function HomePage() {
  const { user, preferences, loading } = useAuth();
  const [todayLesson, setTodayLesson] = useState<DailyLessonItem | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadToday() {
      try {
        const lesson = await apiClient.getTodayLesson(
          preferences?.preferred_language,
          preferences?.timezone,
        );
        if (!cancelled) setTodayLesson(lesson);
      } catch {
        // Optional widget: fail quietly if backend is offline during static render
      }
    }
    if (!loading) {
      void loadToday();
    }
    return () => {
      cancelled = true;
    };
  }, [loading, preferences?.preferred_language, preferences?.timezone]);

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-amber-200/80 bg-gradient-to-br from-white via-amber-50/40 to-stone-50 p-5 shadow-sm sm:rounded-3xl sm:p-10">
        <p className="text-xs font-semibold uppercase tracking-widest text-amber-800">
          Reflective Guidance Grounded in Scripture
        </p>
        <h1 className="mt-3 font-serif text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">
          {user
            ? `Welcome back, ${user.display_name}`
            : "Calm reflection for everyday challenges"}
        </h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600">
          Explore personal, professional, and ethical dilemmas through verified
          Bhagavad Gita teachings, transparent source attribution, daily
          lessons, and user-controlled personal memory.
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          {loading ? (
            <span className="text-sm text-slate-500">Loading your workspace…</span>
          ) : user ? (
            <>
              <Link
                href="/talk"
                className="rounded-xl bg-amber-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-amber-800"
              >
                Open Talk Workspace
              </Link>
              <Link
                href="/lessons"
                className="rounded-xl border border-amber-300 bg-amber-50 px-5 py-2.5 text-sm font-semibold text-amber-900 hover:bg-amber-100"
              >
                Today&apos;s Lesson
              </Link>
              <Link
                href="/journey"
                className="rounded-xl border border-stone-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-stone-50"
              >
                My Journey ({preferences?.preferred_language.toUpperCase() || "EN"})
              </Link>
            </>
          ) : (
            <>
              <Link
                href="/register"
                className="rounded-xl bg-amber-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-amber-800"
              >
                Create an account
              </Link>
              <Link
                href="/login"
                className="rounded-xl border border-stone-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-stone-50"
              >
                Sign in with username
              </Link>
            </>
          )}
        </div>
      </section>

      <section className="grid gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-serif text-lg font-semibold text-slate-900">
              Today&apos;s Reflection
            </h2>
            {todayLesson && (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                BG {todayLesson.verse.reference}
              </span>
            )}
          </div>
          {todayLesson ? (
            <>
              <p className="mt-2 text-sm font-semibold text-slate-900">
                {todayLesson.title}
              </p>
              <p className="font-devanagari mt-3 rounded-xl bg-[#FAF7F2] p-3 text-sm text-slate-800">
                {todayLesson.verse.sanskrit_text}
              </p>
              <p className="mt-2.5 line-clamp-3 text-xs leading-relaxed text-slate-600">
                {todayLesson.explanation}
              </p>
              <Link
                href="/lessons"
                className="mt-4 inline-block text-xs font-semibold text-amber-800 hover:underline"
              >
                Read full daily lesson →
              </Link>
            </>
          ) : (
            <>
              <p className="mt-2 text-sm text-slate-600">
                Study one verified Bhagavad Gita shloka each day tailored to your timezone and preferred language.
              </p>
              <Link
                href="/lessons"
                className="mt-4 inline-block text-xs font-semibold text-amber-800 hover:underline"
              >
                Open Daily Lessons →
              </Link>
            </>
          )}
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
          <h2 className="font-serif text-lg font-semibold text-slate-900">
            Reflection Categories
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Explore real-life situations grounded in the Bhagavad Gita:
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {QUICK_TOPICS.map((topic) => (
              <Link
                key={topic}
                href="/talk"
                className="rounded-full border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-amber-300 hover:bg-amber-50"
              >
                {topic}
              </Link>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap gap-4 border-t border-stone-100 pt-4 text-xs font-semibold text-amber-800">
            <Link href="/gita" className="hover:underline">
              Browse 18 Chapters →
            </Link>
            <Link href="/journey" className="hover:underline">
              Bookmarks &amp; Memory Privacy →
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
