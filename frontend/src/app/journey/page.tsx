"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { useAuth } from "@/features/auth/AuthContext";
import { ApiClientError, apiClient } from "@/lib/api";
import {
  isClientSealed,
  sealClientSecret,
  unsealClientSecret,
} from "@/lib/cryptoVault";
import type {
  BookmarkItem,
  MemoryType,
  UserLessonProgressSummary,
  UserMemoryItem,
} from "@/types/api";

const MEMORY_TYPE_LABELS: Record<MemoryType, string> = {
  goal: "Goal",
  preference: "Preference",
  ongoing_context: "Ongoing Life Context",
};

export default function JourneyPage() {
  const { user, preferences, loading: authLoading, setPreferences } = useAuth();

  const [progress, setProgress] = useState<UserLessonProgressSummary | null>(null);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [memories, setMemories] = useState<UserMemoryItem[]>([]);

  const [memoryType, setMemoryType] = useState<MemoryType>("goal");
  const [memoryContent, setMemoryContent] = useState("");
  const [sealWithVault, setSealWithVault] = useState(false);
  const [vaultPassphrase, setVaultPassphrase] = useState("");
  const [unsealedMap, setUnsealedMap] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");

  const [loadingData, setLoadingData] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadJourney = useCallback(async () => {
    if (!user) return;
    setLoadingData(true);
    setError(null);
    try {
      const [prog, bms, mems] = await Promise.all([
        apiClient.getLessonProgress(),
        apiClient.listBookmarks(),
        apiClient.listMemories(),
      ]);
      setProgress(prog);
      setBookmarks(bms);
      setMemories(mems);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not load your journey data.",
      );
    } finally {
      setLoadingData(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      void loadJourney();
    }
  }, [user, loadJourney]);

  if (authLoading) {
    return (
      <div className="mx-auto max-w-4xl rounded-2xl border border-stone-200 bg-white p-8 text-sm text-slate-500">
        Loading your journey…
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-amber-200 bg-amber-50/60 p-8">
        <h1 className="font-serif text-2xl font-bold text-slate-900">
          My Journey &amp; Memory Controls
        </h1>
        <p className="mt-2 text-sm text-slate-700">
          Sign in to track daily lesson streaks, manage bookmarked shlokas, and view, edit, approve, or permanently delete saved personal memories.
        </p>
        <div className="mt-5 flex gap-3">
          <Link
            href="/login"
            className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800"
          >
            Sign in
          </Link>
          <Link
            href="/register"
            className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-stone-50"
          >
            Create account
          </Link>
        </div>
      </div>
    );
  }

  const memoryEnabled = preferences?.memory_enabled ?? true;

  const handleToggleMemoryEnabled = async (enabled: boolean) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.updateMemorySettings(enabled);
      if (preferences) {
        setPreferences({ ...preferences, memory_enabled: res.memory_enabled });
      }
      setNotice(
        res.memory_enabled
          ? "Personal memory enabled. Only approved items will personalize reflections."
          : "Personal memory paused. Zero saved memories will be included in AI prompts.",
      );
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not update memory setting.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCreateMemory = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = memoryContent.trim();
    if (!cleaned || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const finalContent = sealWithVault
        ? await sealClientSecret(cleaned, vaultPassphrase)
        : cleaned;
      const created = await apiClient.createMemory({
        memory_type: memoryType,
        content: finalContent,
        user_approved: true,
      });
      setMemories((prev) => [created, ...prev]);
      setMemoryContent("");
      setNotice(
        sealWithVault
          ? "Saved browser-encrypted (zero-knowledge e2ee:v1) note."
          : "Saved approved personal memory.",
      );
    } catch (err) {
      setError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : "Could not save memory.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleApproveMemory = async (memoryId: string) => {
    setBusy(true);
    setError(null);
    try {
      const updated = await apiClient.updateMemory(memoryId, { user_approved: true });
      setMemories((prev) => prev.map((m) => (m.id === memoryId ? updated : m)));
      setNotice("Memory approved.");
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not approve memory.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (memoryId: string) => {
    const cleaned = editingText.trim();
    if (!cleaned) {
      setEditingId(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await apiClient.updateMemory(memoryId, { content: cleaned });
      setMemories((prev) => prev.map((m) => (m.id === memoryId ? updated : m)));
      setEditingId(null);
      setNotice("Memory updated.");
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not update memory.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteMemory = async (memoryId: string) => {
    setBusy(true);
    setError(null);
    try {
      await apiClient.deleteMemory(memoryId);
      setMemories((prev) => prev.filter((m) => m.id !== memoryId));
      setNotice("Memory permanently deleted and derived prompt caches purged.");
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not delete memory.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteBookmark = async (verseId: string) => {
    setBusy(true);
    setError(null);
    try {
      await apiClient.deleteBookmark(verseId);
      setBookmarks((prev) => prev.filter((b) => b.verse_id !== verseId));
      setNotice("Bookmark removed.");
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not remove bookmark.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:rounded-3xl sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-widest text-amber-800">
          Personal Growth &amp; Privacy
        </p>
        <h1 className="mt-1 font-serif text-2xl font-semibold text-slate-900 sm:text-3xl">
          My Journey
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Review your daily lesson streak, bookmarked Bhagavad Gita shlokas, and full transparency over saved personal context.
        </p>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:mt-6 sm:grid-cols-4">
          <div className="rounded-2xl border border-stone-200 bg-[#FAF7F2] p-4">
            <p className="text-xs text-slate-500">Current Streak</p>
            <p className="mt-1 text-2xl font-bold text-amber-900">
              {progress?.current_streak_days ?? 0} days
            </p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-[#FAF7F2] p-4">
            <p className="text-xs text-slate-500">Lessons Completed</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">
              {progress?.total_completed ?? 0}
            </p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-[#FAF7F2] p-4">
            <p className="text-xs text-slate-500">Bookmarked Verses</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{bookmarks.length}</p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-[#FAF7F2] p-4">
            <p className="text-xs text-slate-500">Approved Memories</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">
              {memories.filter((m) => m.user_approved).length}
            </p>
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

      {/* Personal Memory Controls */}
      <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-100 pb-4">
          <div>
            <h2 className="font-serif text-xl font-semibold text-slate-900">
              Personal Memory Controls
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Only approved memories are shared with the AI reflection assistant when memory is enabled. Deleting a memory permanently purges it and resets cached summaries.
            </p>
          </div>
          <div className="min-w-[240px]">
            <ToggleSwitch
              id="journey-memory-enabled"
              checked={memoryEnabled}
              onChange={(checked) => void handleToggleMemoryEnabled(checked)}
              label={memoryEnabled ? "Personal Memory Active" : "Personal Memory Paused"}
              description={
                memoryEnabled
                  ? "Approved notes personalize Talk responses."
                  : "Excluded from all AI prompts."
              }
            />
          </div>
        </div>

        <form onSubmit={(e) => void handleCreateMemory(e)} className="space-y-2.5">
          <div className="grid gap-3 sm:grid-cols-[190px_minmax(0,1fr)_auto]">
            <select
              suppressHydrationWarning
              value={memoryType}
              onChange={(e) => setMemoryType(e.target.value as MemoryType)}
              className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-amber-600 focus:outline-none"
            >
              <option value="goal">Goal</option>
              <option value="preference">Preference</option>
              <option value="ongoing_context">Ongoing Context</option>
            </select>
            <input
              type="text"
              suppressHydrationWarning
              value={memoryContent}
              onChange={(e) => setMemoryContent(e.target.value)}
              placeholder="e.g. Preparing for exams calmly while balancing family responsibilities"
              maxLength={500}
              className="rounded-xl border border-stone-300 px-3.5 py-2 text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
            />
            <button
              type="submit"
              suppressHydrationWarning
              disabled={busy || !memoryContent.trim()}
              className="rounded-xl bg-amber-700 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
            >
              Add Memory
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <label className="inline-flex items-center gap-2 font-medium">
              <input
                type="checkbox"
                suppressHydrationWarning
                checked={sealWithVault}
                onChange={(e) => setSealWithVault(e.target.checked)}
                className="rounded border-stone-300 accent-amber-700"
              />
              <span>Lock in Browser Vault (Zero-Knowledge E2EE, excluded from AI prompts)</span>
            </label>
            {(sealWithVault || memories.some((m) => isClientSealed(m.content))) && (
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  suppressHydrationWarning
                  value={vaultPassphrase}
                  onChange={(e) => setVaultPassphrase(e.target.value)}
                  placeholder="Vault passphrase (min 6 chars)…"
                  className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
                />
                {memories.some((m) => isClientSealed(m.content)) && (
                  <button
                    type="button"
                    suppressHydrationWarning
                    onClick={async () => {
                      setError(null);
                      const next: Record<string, string> = {};
                      try {
                        for (const m of memories) {
                          if (isClientSealed(m.content)) {
                            next[m.id] = await unsealClientSecret(
                              m.content,
                              vaultPassphrase,
                            );
                          }
                        }
                        setUnsealedMap(next);
                        setNotice("Unlocked sealed browser-vault memories.");
                      } catch {
                        setError("Incorrect vault passphrase for one or more sealed memories.");
                      }
                    }}
                    className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    Unlock Sealed
                  </button>
                )}
              </div>
            )}
          </div>
        </form>

        <div className="space-y-2.5">
          {loadingData && memories.length === 0 ? (
            <p className="text-xs text-slate-500">Loading saved memories…</p>
          ) : memories.length === 0 ? (
            <p className="rounded-xl bg-stone-50 p-4 text-xs text-slate-600">
              No personal memories saved yet. Add one above if you want the AI guide to keep your goals or context in mind.
            </p>
          ) : (
            memories.map((mem) => (
              <div
                key={mem.id}
                className="rounded-xl border border-stone-200 bg-stone-50/50 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-stone-200 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                      {MEMORY_TYPE_LABELS[mem.memory_type]}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        mem.user_approved
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-900"
                      }`}
                    >
                      {mem.user_approved ? "Approved" : "Pending Approval"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    {!mem.user_approved && (
                      <button
                        type="button"
                        suppressHydrationWarning
                        disabled={busy}
                        onClick={() => void handleApproveMemory(mem.id)}
                        className="rounded-lg bg-emerald-700 px-2.5 py-1 font-semibold text-white hover:bg-emerald-800"
                      >
                        Approve
                      </button>
                    )}
                    <button
                      type="button"
                      suppressHydrationWarning
                      onClick={() => {
                        setEditingId(mem.id);
                        setEditingText(mem.content);
                      }}
                      className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-stone-100"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      suppressHydrationWarning
                      disabled={busy}
                      onClick={() => void handleDeleteMemory(mem.id)}
                      className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      Delete
                    </button>
                  </div>
                </div>

                {editingId === mem.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleSaveEdit(mem.id);
                    }}
                    className="mt-3 flex gap-2"
                  >
                    <input
                      type="text"
                      suppressHydrationWarning
                      value={editingText}
                      onChange={(e) => setEditingText(e.target.value)}
                      className="flex-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                    />
                    <button
                      type="submit"
                      suppressHydrationWarning
                      className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      suppressHydrationWarning
                      onClick={() => setEditingId(null)}
                      className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs text-slate-600"
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <p className="mt-2 text-sm text-slate-800">
                    {isClientSealed(mem.content)
                      ? unsealedMap[mem.id] || "🔒 Sealed in Browser Vault (enter passphrase and click Unlock Sealed)"
                      : mem.content}
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      {/* Bookmarked Verses */}
      <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <h2 className="font-serif text-xl font-semibold text-slate-900">
          Bookmarked Shlokas ({bookmarks.length})
        </h2>
        {bookmarks.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            No verses bookmarked yet. Explore{" "}
            <Link href="/gita" className="font-semibold text-amber-800 hover:underline">
              Bhagavad Gita
            </Link>{" "}
            or{" "}
            <Link href="/lessons" className="font-semibold text-amber-800 hover:underline">
              Daily Lessons
            </Link>{" "}
            to save meaningful shlokas here.
          </p>
        ) : (
          <div className="mt-4 grid gap-3">
            {bookmarks.map((bm) => (
              <div
                key={bm.id}
                className="rounded-xl border border-stone-200 bg-[#FAF7F2] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    href={`/gita/verses/${bm.verse_id}`}
                    className="text-xs font-bold text-amber-900 hover:underline"
                  >
                    Bhagavad Gita {bm.reference} →
                  </Link>
                  <button
                    type="button"
                    suppressHydrationWarning
                    disabled={busy}
                    onClick={() => void handleDeleteBookmark(bm.verse_id)}
                    className="text-xs font-semibold text-rose-700 hover:underline"
                  >
                    Remove
                  </button>
                </div>
                <p className="font-devanagari mt-2 text-sm text-slate-900">
                  {bm.sanskrit_text}
                </p>
                {bm.translation && (
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                    {bm.translation}
                  </p>
                )}
                {bm.note && (
                  <p className="mt-2 rounded-lg bg-white px-3 py-1.5 text-xs italic text-slate-600">
                    Note: {bm.note}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Completed Lessons History */}
      <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <h2 className="font-serif text-xl font-semibold text-slate-900">
          Completed Daily Lessons ({progress?.total_completed ?? 0})
        </h2>
        {!progress || progress.items.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            Complete your first daily lesson on{" "}
            <Link href="/lessons" className="font-semibold text-amber-800 hover:underline">
              Daily Lessons
            </Link>{" "}
            to build your reflection streak.
          </p>
        ) : (
          <div className="mt-4 space-y-2">
            {progress.items.map((item) => (
              <div
                key={item.lesson_id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 px-4 py-3 text-xs"
              >
                <div>
                  <span className="font-semibold text-amber-900">
                    BG {item.verse_reference}
                  </span>
                  <span className="mx-2 text-stone-300">|</span>
                  <span className="font-medium text-slate-900">{item.title}</span>
                </div>
                <span className="text-slate-500">{item.lesson_date}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
