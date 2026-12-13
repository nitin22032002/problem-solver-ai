"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { useAuth } from "@/features/auth/AuthContext";
import { ApiClientError, apiClient } from "@/lib/api";
import type {
  FeedbackCategory,
  FeedbackItem,
  PublicFeedbackListResponse,
} from "@/types/api";

const CATEGORY_OPTIONS: { value: FeedbackCategory; label: string }[] = [
  { value: "guidance", label: "Krishna AI Guidance" },
  { value: "gita_reader", label: "Bhagavad Gita Reader" },
  { value: "audio", label: "Voice & Audio" },
  { value: "feature", label: "Feature Idea" },
  { value: "bug", label: "Bug Report" },
  { value: "general", label: "General" },
];

const RATING_LABELS: Record<number, string> = {
  1: "Needs improvement",
  2: "Fair",
  3: "Good",
  4: "Very helpful",
  5: "Deeply helpful",
};

function categoryLabel(category: FeedbackCategory): string {
  return CATEGORY_OPTIONS.find((c) => c.value === category)?.label || category;
}

function StarDisplay({ rating }: { rating: number }) {
  return (
    <div className="inline-flex items-center gap-0.5" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <svg
          key={star}
          viewBox="0 0 24 24"
          className={`h-4 w-4 ${
            star <= rating ? "fill-amber-500 text-amber-500" : "fill-stone-200 text-stone-200"
          }`}
          aria-hidden="true"
        >
          <path d="M12 2.5l2.9 5.88 6.49.94-4.7 4.58 1.11 6.46L12 17.3l-5.8 3.06 1.11-6.46-4.7-4.58 6.49-.94L12 2.5z" />
        </svg>
      ))}
    </div>
  );
}

export default function FeedbackPage() {
  const { user } = useAuth();
  const [feedTab, setFeedTab] = useState<"community" | "mine">("community");
  const [categoryFilter, setCategoryFilter] = useState<FeedbackCategory | "all">("all");

  const [publicData, setPublicData] = useState<PublicFeedbackListResponse | null>(null);
  const [myItems, setMyItems] = useState<FeedbackItem[]>([]);
  const [loadingFeed, setLoadingFeed] = useState(true);

  const [rating, setRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [category, setCategory] = useState<FeedbackCategory>("guidance");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [authorName, setAuthorName] = useState("");
  const [isPublic, setIsPublic] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (user?.display_name && !authorName) {
      setAuthorName(user.display_name);
    }
  }, [user?.display_name, authorName]);

  const loadFeedback = useCallback(async () => {
    setLoadingFeed(true);
    setError(null);
    try {
      const cat = categoryFilter === "all" ? null : categoryFilter;
      const [pub, mine] = await Promise.all([
        apiClient.listPublicFeedback(cat, 40, 0),
        user ? apiClient.listMyFeedback() : Promise.resolve([]),
      ]);
      setPublicData(pub);
      setMyItems(mine);
    } catch (err) {
      setError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : "Unable to load reviews right now.",
      );
    } finally {
      setLoadingFeed(false);
    }
  }, [categoryFilter, user]);

  useEffect(() => {
    void loadFeedback();
  }, [loadFeedback]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setNotice(null);

    if (!isPublic && message.trim().length < 3) {
      setError("Please add a brief note so our team knows what to review or fix.");
      return;
    }

    setSubmitting(true);
    try {
      const created = await apiClient.submitFeedback({
        rating,
        category,
        title: title.trim() || null,
        message: message.trim(),
        author_name: authorName.trim() || null,
        is_public: isPublic,
        page_context: "feedback_tab",
      });

      setTitle("");
      setMessage("");
      setNotice(
        created.is_public
          ? "Thank you! Your review is now shared with the community."
          : "Thank you! Your private feedback has been encrypted and sent to our team.",
      );
      if (!created.is_public && user) {
        setFeedTab("mine");
      }
      await loadFeedback();
    } catch (err) {
      setError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : "Could not submit your feedback. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(feedbackId: string) {
    setDeletingId(feedbackId);
    setError(null);
    try {
      await apiClient.deleteFeedback(feedbackId);
      setNotice("Feedback removed.");
      await loadFeedback();
    } catch (err) {
      setError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : "Unable to remove feedback item.",
      );
    } finally {
      setDeletingId(null);
    }
  }

  const displayedRating = hoverRating ?? rating;
  const activeItems = feedTab === "mine" ? myItems : (publicData?.items ?? []);

  return (
    <div className="space-y-6">
      {/* Header & Rating Overview */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:rounded-3xl sm:p-8">
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_280px] md:items-center">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-amber-800">
              Community Voice &amp; Product Feedback
            </p>
            <h1 className="mt-1.5 font-serif text-2xl font-semibold text-slate-900 sm:text-3xl">
              Reviews &amp; Feedback
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
              Share how Problem Solver by Krishna is helping your daily reflection, suggest
              improvements, or privately report an issue. Private feedback is encrypted at rest.
            </p>
          </div>

          <div className="rounded-2xl border border-amber-200/80 bg-[#FAF7F2] p-4">
            <div className="flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1.5">
                <span className="font-serif text-3xl font-bold text-slate-900">
                  {publicData && publicData.total_reviews > 0
                    ? publicData.average_rating.toFixed(1)
                    : "—"}
                </span>
                <span className="text-xs text-slate-500">/ 5</span>
              </div>
              <span className="text-xs font-medium text-amber-900">
                {publicData?.total_reviews ?? 0}{" "}
                {(publicData?.total_reviews ?? 0) === 1 ? "review" : "reviews"}
              </span>
            </div>

            <div className="mt-3 space-y-1.5">
              {[5, 4, 3, 2, 1].map((star) => {
                const count = publicData?.rating_counts?.[String(star)] ?? 0;
                const total = publicData?.total_reviews ?? 0;
                const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                return (
                  <div key={star} className="flex items-center gap-2 text-[11px] text-slate-600">
                    <span className="w-6 text-right font-semibold">{star}★</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-stone-200">
                      <div
                        className="h-full rounded-full bg-amber-600 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-6 text-right text-slate-500">{count}</span>
                  </div>
                );
              })}
            </div>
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
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900">
          {notice}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[400px_minmax(0,1fr)]">
        {/* Submission Form */}
        <section className="h-fit rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-serif text-lg font-semibold text-slate-900">
              Write a Review or Feedback
            </h2>
            {!user && (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-800">
                No sign-in needed
              </span>
            )}
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
            <div>
              <span className="block text-xs font-semibold text-slate-700">
                Your Rating
              </span>
              <div className="mt-2 flex items-center gap-2">
                <div className="flex items-center gap-1" role="radiogroup" aria-label="Star rating">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      suppressHydrationWarning
                      aria-label={`${star} star${star > 1 ? "s" : ""}`}
                      aria-checked={rating === star}
                      role="radio"
                      onMouseEnter={() => setHoverRating(star)}
                      onMouseLeave={() => setHoverRating(null)}
                      onClick={() => setRating(star)}
                      className="rounded-md p-1 transition-transform hover:scale-110"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        className={`h-6 w-6 ${
                          star <= displayedRating
                            ? "fill-amber-500 text-amber-500"
                            : "fill-stone-200 text-stone-300"
                        }`}
                        aria-hidden="true"
                      >
                        <path d="M12 2.5l2.9 5.88 6.49.94-4.7 4.58 1.11 6.46L12 17.3l-5.8 3.06 1.11-6.46-4.7-4.58 6.49-.94L12 2.5z" />
                      </svg>
                    </button>
                  ))}
                </div>
                <span className="text-xs font-medium text-amber-900">
                  {RATING_LABELS[displayedRating]}
                </span>
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold text-slate-700">
                Category
              </span>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {CATEGORY_OPTIONS.map((opt) => {
                  const selected = category === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      suppressHydrationWarning
                      onClick={() => {
                        setCategory(opt.value);
                        if (opt.value === "bug") {
                          setIsPublic(false);
                        }
                      }}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                        selected
                          ? "border-amber-600 bg-amber-100 text-amber-950"
                          : "border-stone-200 bg-stone-50 text-slate-700 hover:bg-stone-100"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="fb-title" className="block text-xs font-semibold text-slate-700">
                Headline (optional)
              </label>
              <input
                id="fb-title"
                type="text"
                suppressHydrationWarning
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Hinglish audio and Gita reader are very helpful"
                className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="fb-message" className="block text-xs font-semibold text-slate-700">
                Your Review / Feedback {isPublic ? "(optional)" : "(required)"}
              </label>
              <textarea
                id="fb-message"
                rows={4}
                maxLength={2000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Tell us what worked well, what could feel calmer or faster, or any feature you'd love to see…"
                className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="fb-author" className="block text-xs font-semibold text-slate-700">
                Display Name (optional)
              </label>
              <input
                id="fb-author"
                type="text"
                suppressHydrationWarning
                maxLength={80}
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                placeholder="Anonymous Seeker"
                className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
              />
            </div>

            <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3">
              <ToggleSwitch
                id="fb-public-toggle"
                checked={isPublic}
                onChange={setIsPublic}
                label="Share publicly as a Community Review"
                description={
                  isPublic
                    ? "Visible on the Reviews tab alongside your display name."
                    : "Encrypted private feedback visible only to you and admins."
                }
              />
            </div>

            <button
              type="submit"
              suppressHydrationWarning
              disabled={submitting}
              className="w-full rounded-xl bg-amber-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? "Submitting…" : isPublic ? "Post Review" : "Send Private Feedback"}
            </button>
          </form>
        </section>

        {/* Reviews & Submissions Feed */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
            {user ? (
              <SegmentedControl<"community" | "mine">
                ariaLabel="Feedback feed view"
                value={feedTab}
                options={[
                  { value: "community", label: `Community (${publicData?.total_reviews ?? 0})` },
                  { value: "mine", label: `My Submissions (${myItems.length})` },
                ]}
                onChange={setFeedTab}
                size="sm"
              />
            ) : (
              <h2 className="font-serif text-base font-semibold text-slate-900">
                Community Reviews
              </h2>
            )}

            {feedTab === "community" && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  suppressHydrationWarning
                  onClick={() => setCategoryFilter("all")}
                  className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                    categoryFilter === "all"
                      ? "bg-amber-700 text-white"
                      : "bg-stone-100 text-slate-700 hover:bg-stone-200"
                  }`}
                >
                  All
                </button>
                {CATEGORY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    suppressHydrationWarning
                    onClick={() => setCategoryFilter(opt.value)}
                    className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                      categoryFilter === opt.value
                        ? "bg-amber-700 text-white"
                        : "bg-stone-100 text-slate-700 hover:bg-stone-200"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {loadingFeed ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-slate-500">
              Loading reviews and feedback…
            </div>
          ) : activeItems.length === 0 ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-slate-600">
              {feedTab === "mine"
                ? "You haven't submitted any reviews or feedback yet."
                : "No public reviews in this category yet. Be the first to share your experience!"}
            </div>
          ) : (
            <div className="space-y-3">
              {activeItems.map((item) => (
                <article
                  key={item.id}
                  className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <StarDisplay rating={item.rating} />
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                        {categoryLabel(item.category)}
                      </span>
                      {!item.is_public && (
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                          Private &amp; Encrypted
                        </span>
                      )}
                      {item.status === "reviewed" && (
                        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                          Reviewed by Team
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-400">
                      {new Date(item.created_at).toLocaleDateString()}
                    </span>
                  </div>

                  {item.title && (
                    <h3 className="mt-2.5 text-sm font-semibold text-slate-900">
                      {item.title}
                    </h3>
                  )}

                  {item.message && (
                    <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-slate-700">
                      {item.message}
                    </p>
                  )}

                  {item.admin_note && (
                    <div className="mt-3 rounded-xl border border-amber-200/80 bg-amber-50/70 p-3 text-xs text-amber-950">
                      <strong className="font-semibold">Team Response:</strong>{" "}
                      {item.admin_note}
                    </div>
                  )}

                  <div className="mt-3 flex items-center justify-between border-t border-stone-100 pt-2.5 text-xs text-slate-500">
                    <span>By {item.author_name}</span>
                    {item.is_owner && (
                      <button
                        type="button"
                        suppressHydrationWarning
                        disabled={deletingId === item.id}
                        onClick={() => void handleDelete(item.id)}
                        className="font-semibold text-rose-600 hover:underline disabled:opacity-50"
                      >
                        {deletingId === item.id ? "Removing…" : "Delete"}
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
