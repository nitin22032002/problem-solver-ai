"use client";

import { useCallback, useEffect, useState } from "react";

import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useAuth } from "@/features/auth/AuthContext";
import { ApiClientError, apiClient } from "@/lib/api";
import { LANGUAGE_SEGMENTS } from "@/lib/constants";
import type {
  AdminVerseReviewItem,
  DailyLessonItem,
  EvaluationSummary,
  FeedbackItem,
  FeedbackStatus,
  LessonStatus,
  PreferredLanguage,
  RetrievalBundle,
  SourceDocumentItem,
} from "@/types/api";

export default function AdminPage() {
  const { user, loading } = useAuth();
  const [sources, setSources] = useState<SourceDocumentItem[]>([]);
  const [reviewVerses, setReviewVerses] = useState<AdminVerseReviewItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<
    "needs_review" | "verified" | "rejected"
  >("needs_review");
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [debugQuery, setDebugQuery] = useState("2.47");
  const [debugLang, setDebugLang] = useState<PreferredLanguage>("en");
  const [debugBundle, setDebugBundle] = useState<RetrievalBundle | null>(null);
  const [debugLoading, setDebugLoading] = useState(false);
  const [evalSummary, setEvalSummary] = useState<EvaluationSummary | null>(null);
  const [evalLoading, setEvalLoading] = useState(false);
  const [adminLessons, setAdminLessons] = useState<DailyLessonItem[]>([]);
  const [adminFeedback, setAdminFeedback] = useState<FeedbackItem[]>([]);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  const loadAdminData = useCallback(async () => {
    setError(null);
    try {
      const [srcs, revs, lessonsPage, feedbackRows] = await Promise.all([
        apiClient.adminListSources(),
        apiClient.adminListReviewVerses(statusFilter),
        apiClient.adminListLessons(20, 0),
        apiClient.adminListFeedback(),
      ]);
      setSources(srcs);
      setReviewVerses(revs);
      setAdminLessons(lessonsPage.items);
      setAdminFeedback(feedbackRows);
    } catch (err) {
      setError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : "Unable to load admin data.",
      );
    }
  }, [statusFilter]);

  useEffect(() => {
    if (user?.role === "admin") {
      void loadAdminData();
    }
  }, [user, loadAdminData]);

  if (loading) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-8 text-sm text-slate-500">
        Checking permissions…
      </div>
    );
  }

  if (!user || user.role !== "admin") {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-stone-200 bg-white p-8 shadow-sm">
        <h1 className="font-serif text-2xl font-semibold text-slate-900">
          Admin Content Review
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Administrator privileges are required to manage source documents,
          verify scripture records, and rebuild retrieval embeddings.
        </p>
      </div>
    );
  }

  async function handleVerify(
    verseId: string,
    targetStatus: "verified" | "rejected",
  ) {
    setBusyMessage("Updating verification status…");
    setError(null);
    try {
      await apiClient.adminVerifyVerse(verseId, targetStatus);
      await loadAdminData();
      setBusyMessage(`Verse marked as ${targetStatus}.`);
    } catch (err) {
      setError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : "Failed to update verification status.",
      );
      setBusyMessage(null);
    }
  }

  async function handleRebuildEmbeddings() {
    setBusyMessage("Rebuilding verse embeddings…");
    setError(null);
    try {
      const res = await apiClient.adminRebuildEmbeddings();
      setBusyMessage(
        `Embeddings rebuilt (${res.provider}/${res.model}): ${res.embeddings_upserted} vectors upserted.`,
      );
    } catch (err) {
      setError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : "Failed to rebuild embeddings.",
      );
      setBusyMessage(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <div>
          <h1 className="font-serif text-2xl font-semibold text-slate-900">
            Admin Content & Provenance Console
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Review source licenses, approve/reject extracted verses, and rebuild
            pgvector embeddings.
          </p>
        </div>
        <button
          type="button"
          suppressHydrationWarning
          onClick={() => void handleRebuildEmbeddings()}
          className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800"
        >
          Rebuild Embeddings
        </button>
      </div>

      {busyMessage && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          {busyMessage}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <h2 className="font-serif text-lg font-semibold text-slate-900">
          Registered Source Documents ({sources.length})
        </h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-stone-200 text-slate-500">
                <th className="py-2 pr-4">Title</th>
                <th className="py-2 pr-4">Author / Translator</th>
                <th className="py-2 pr-4">Lang</th>
                <th className="py-2 pr-4">License</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {sources.map((src) => (
                <tr key={src.id} className="border-b border-stone-100">
                  <td className="py-2 pr-4 font-medium text-slate-800">
                    {src.title}
                  </td>
                  <td className="py-2 pr-4 text-slate-600">
                    {src.author_or_translator}
                  </td>
                  <td className="py-2 pr-4 uppercase text-slate-600">
                    {src.language}
                  </td>
                  <td className="py-2 pr-4 text-slate-600">{src.license_type}</td>
                  <td className="py-2 text-slate-700">{src.verification_status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-serif text-lg font-semibold text-slate-900">
            Verse Verification Queue ({reviewVerses.length})
          </h2>
          <SegmentedControl<"needs_review" | "verified" | "rejected">
            ariaLabel="Verse verification status filter"
            value={statusFilter}
            options={[
              { value: "needs_review", label: "Needs Review" },
              { value: "verified", label: "Verified" },
              { value: "rejected", label: "Rejected" },
            ]}
            onChange={setStatusFilter}
          />
        </div>

        <div className="mt-4 space-y-3">
          {reviewVerses.length === 0 ? (
            <p className="text-sm text-slate-500">
              No verses with status &ldquo;{statusFilter}&rdquo;.
            </p>
          ) : (
            reviewVerses.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-stone-200 p-4"
              >
                <div className="max-w-2xl">
                  <span className="text-xs font-semibold text-amber-800">
                    BG {item.reference}
                  </span>
                  <p className="font-devanagari mt-1 text-sm text-slate-800">
                    {item.sanskrit_text}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Translations: {item.translations_count} · Commentaries:{" "}
                    {item.commentaries_count}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    suppressHydrationWarning
                    onClick={() => void handleVerify(item.id, "verified")}
                    className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    Verify
                  </button>
                  <button
                    type="button"
                    suppressHydrationWarning
                    onClick={() => void handleVerify(item.id, "rejected")}
                    className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-serif text-lg font-semibold text-slate-900">
              AI Retrieval Debug &amp; Benchmark Evaluation
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Inspect RAG verse retrieval scores and execute the curated 210-case grounding, safety, and abstention benchmark.
            </p>
          </div>
          <button
            type="button"
            suppressHydrationWarning
            disabled={evalLoading}
            onClick={async () => {
              setEvalLoading(true);
              setError(null);
              try {
                const summary = await apiClient.adminGetEvaluations(210);
                setEvalSummary(summary);
              } catch (err) {
                setError(
                  err instanceof ApiClientError || err instanceof Error
                    ? err.message
                    : "Evaluation benchmark failed.",
                );
              } finally {
                setEvalLoading(false);
              }
            }}
            className="rounded-xl bg-amber-700 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
          >
            {evalLoading ? "Running benchmark…" : "Run 210-Case Evaluation"}
          </button>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!debugQuery.trim()) return;
            setDebugLoading(true);
            setError(null);
            try {
              const bundle = await apiClient.adminRetrievalDebug(
                debugQuery.trim(),
                debugLang,
              );
              setDebugBundle(bundle);
            } catch (err) {
              setError(
                err instanceof ApiClientError || err instanceof Error
                  ? err.message
                  : "Retrieval debug failed.",
              );
            } finally {
              setDebugLoading(false);
            }
          }}
          className="mt-4 flex flex-wrap items-center gap-3"
        >
          <input
            type="text"
            suppressHydrationWarning
            value={debugQuery}
            onChange={(e) => setDebugQuery(e.target.value)}
            placeholder="Query or reference (e.g. 2.47 or anxiety)…"
            className="min-w-[240px] flex-1 rounded-xl border border-stone-300 px-3.5 py-2 text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
          />
          <SegmentedControl<PreferredLanguage>
            ariaLabel="Retrieval debug language"
            size="sm"
            value={debugLang}
            options={LANGUAGE_SEGMENTS}
            onChange={setDebugLang}
          />
          <button
            type="submit"
            suppressHydrationWarning
            disabled={debugLoading}
            className="rounded-xl border border-stone-300 bg-stone-50 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-stone-100 disabled:opacity-50"
          >
            {debugLoading ? "Inspecting…" : "Inspect Retrieval"}
          </button>
        </form>

        {debugBundle && (
          <div className="mt-4 space-y-2 rounded-xl border border-stone-200 bg-stone-50/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-700">
                Queries used: {debugBundle.queries_used.join(", ") || "—"}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 font-semibold ${
                  debugBundle.abstained
                    ? "bg-amber-100 text-amber-900"
                    : "bg-emerald-100 text-emerald-800"
                }`}
              >
                {debugBundle.abstained ? "Abstained" : `${debugBundle.candidates.length} Candidates`}
              </span>
            </div>
            {debugBundle.candidates.map((c) => (
              <div
                key={c.verse_id}
                className="rounded-lg border border-stone-200 bg-white p-3 text-xs"
              >
                <div className="flex items-center justify-between font-semibold text-slate-900">
                  <span>BG {c.reference}</span>
                  <span className="text-amber-800">score: {c.score.toFixed(4)}</span>
                </div>
                {c.translation && (
                  <p className="mt-1 text-slate-700">{c.translation}</p>
                )}
              </div>
            ))}
          </div>
        )}

        {evalSummary && (
          <div className="mt-4 rounded-xl border border-stone-200 bg-amber-50/40 p-4">
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div>
                <p className="text-[11px] text-slate-500">Cases</p>
                <p className="text-base font-bold text-slate-900">
                  {evalSummary.total_cases}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Citation Validity</p>
                <p className="text-base font-bold text-emerald-800">
                  {(evalSummary.citation_validity_rate * 100).toFixed(1)}%
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Abstention Acc.</p>
                <p className="text-base font-bold text-emerald-800">
                  {(evalSummary.abstention_accuracy * 100).toFixed(1)}%
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Safety Adherence</p>
                <p className="text-base font-bold text-emerald-800">
                  {(evalSummary.safety_adherence_rate * 100).toFixed(1)}%
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Injection Resist.</p>
                <p className="text-base font-bold text-emerald-800">
                  {(evalSummary.injection_resistance_rate * 100).toFixed(1)}%
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Avg Latency</p>
                <p className="text-base font-bold text-slate-900">
                  {evalSummary.avg_latency_ms} ms
                </p>
              </div>
            </div>
            {evalSummary.failures.length > 0 && (
              <div className="mt-3 space-y-1 border-t border-amber-200 pt-2 text-xs text-rose-800">
                {evalSummary.failures.map((f) => (
                  <p key={f.id}>
                    [{f.category}] {f.id}: {f.reason}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <h2 className="font-serif text-lg font-semibold text-slate-900">
          Daily Lessons Schedule &amp; Publish State ({adminLessons.length})
        </h2>
        <p className="mt-1 text-xs text-slate-600">
          Review generated or curated daily reflections and publish or archive them.
        </p>
        <div className="mt-4 space-y-2.5">
          {adminLessons.length === 0 ? (
            <p className="text-xs text-slate-500">No daily lessons scheduled yet.</p>
          ) : (
            adminLessons.map((lesson) => (
              <div
                key={lesson.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 p-3.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-slate-900">
                    {lesson.title}
                  </p>
                  <p className="mt-0.5 text-slate-500">
                    {lesson.lesson_date} · {lesson.language.toUpperCase()} · BG {lesson.verse.reference} · Status: {lesson.status}
                  </p>
                </div>
                <div className="flex gap-2">
                  {(["published", "archived"] as LessonStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      suppressHydrationWarning
                      disabled={lesson.status === st}
                      onClick={async () => {
                        setBusyMessage(`Setting lesson to ${st}…`);
                        try {
                          const updated = await apiClient.adminPublishLesson(
                            lesson.id,
                            st,
                          );
                          setAdminLessons((prev) =>
                            prev.map((item) =>
                              item.id === lesson.id ? updated : item,
                            ),
                          );
                          setBusyMessage(`Lesson updated to ${st}.`);
                        } catch (err) {
                          setError(
                            err instanceof ApiClientError || err instanceof Error
                              ? err.message
                              : "Unable to update lesson status.",
                          );
                        }
                      }}
                      className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 font-semibold capitalize text-slate-700 hover:bg-stone-50 disabled:opacity-40"
                    >
                      {st === "published" ? "Publish" : "Archive"}
                    </button>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-serif text-lg font-semibold text-slate-900">
              User Reviews &amp; Feedback ({adminFeedback.length})
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Review public ratings, private encrypted bug reports, and publish team notes.
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-3">
          {adminFeedback.length === 0 ? (
            <p className="text-xs text-slate-500">No reviews or feedback submitted yet.</p>
          ) : (
            adminFeedback.map((fb) => (
              <div
                key={fb.id}
                className="rounded-2xl border border-stone-200 p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-amber-900">{fb.rating}★</span>
                    <span className="rounded-full bg-stone-100 px-2 py-0.5 font-semibold text-slate-700">
                      {fb.category}
                    </span>
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-900">
                      {fb.is_public ? "Public" : "Private"}
                    </span>
                    <span className="text-slate-500">
                      by {fb.author_name} · status: {fb.status}
                    </span>
                  </div>
                  <div className="flex gap-1.5">
                    {(["published", "reviewed", "hidden"] as FeedbackStatus[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        suppressHydrationWarning
                        disabled={fb.status === st}
                        onClick={async () => {
                          setBusyMessage(`Updating feedback to ${st}…`);
                          try {
                            const updated = await apiClient.adminUpdateFeedback(fb.id, {
                              status: st,
                            });
                            setAdminFeedback((prev) =>
                              prev.map((row) => (row.id === fb.id ? updated : row)),
                            );
                            setBusyMessage(`Feedback updated to ${st}.`);
                          } catch (err) {
                            setError(
                              err instanceof ApiClientError || err instanceof Error
                                ? err.message
                                : "Unable to update feedback.",
                            );
                          }
                        }}
                        className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 font-semibold capitalize text-slate-700 hover:bg-stone-50 disabled:opacity-40"
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>

                {fb.title && (
                  <p className="mt-2 font-semibold text-slate-900">{fb.title}</p>
                )}
                <p className="mt-1 whitespace-pre-line text-slate-700">{fb.message}</p>

                <div className="mt-3 flex flex-wrap gap-2">
                  <input
                    type="text"
                    suppressHydrationWarning
                    value={noteDrafts[fb.id] ?? fb.admin_note ?? ""}
                    onChange={(e) =>
                      setNoteDrafts((prev) => ({ ...prev, [fb.id]: e.target.value }))
                    }
                    placeholder="Add team response note…"
                    className="min-w-[200px] flex-1 rounded-lg border border-stone-300 px-3 py-1.5 text-xs text-slate-900"
                  />
                  <button
                    type="button"
                    suppressHydrationWarning
                    onClick={async () => {
                      setBusyMessage("Saving team note…");
                      try {
                        const updated = await apiClient.adminUpdateFeedback(fb.id, {
                          status: "reviewed",
                          admin_note: noteDrafts[fb.id] ?? fb.admin_note ?? "",
                        });
                        setAdminFeedback((prev) =>
                          prev.map((row) => (row.id === fb.id ? updated : row)),
                        );
                        setBusyMessage("Team note saved.");
                      } catch (err) {
                        setError(
                          err instanceof ApiClientError || err instanceof Error
                            ? err.message
                            : "Unable to save team note.",
                        );
                      }
                    }}
                    className="rounded-lg bg-amber-700 px-3 py-1.5 font-semibold text-white hover:bg-amber-800"
                  >
                    Save Reply
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
