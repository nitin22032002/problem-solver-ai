"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { KrishnaAvatar } from "@/components/KrishnaAvatar";
import { MicButton, SpeakButton } from "@/components/VoiceControls";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useAuth } from "@/features/auth/AuthContext";
import { ApiClientError, apiClient } from "@/lib/api";
import { LANGUAGE_SEGMENTS } from "@/lib/constants";
import type {
  AskScopeType,
  PreferredLanguage,
  ScriptureAskResponse,
} from "@/types/api";

interface ScriptureAskPanelProps {
  scopeType: AskScopeType;
  verseId?: string | null;
  verseReference?: string | null;
  chapterId?: string | null;
  chapterLabel?: string | null;
  defaultLanguage?: PreferredLanguage;
  initialPrompt?: string | null;
  onSelectVerseId?: (verseId: string) => void;
}

const VERSE_PROMPTS = [
  "Explain this shloka in simple practical terms.",
  "How can I apply this verse to stress or uncertainty?",
  "What mistake does this shloka warn us against?",
];

const CHAPTER_PROMPTS = [
  "Summarize the core message of this chapter.",
  "What practical daily habits does this chapter teach?",
  "Which teaching here helps with fear or overthinking?",
];

const GENERAL_PROMPTS = [
  "I feel anxious about career outcomes. What does the Gita teach?",
  "How do I stay calm when someone treats me unfairly?",
  "How do I build discipline without burning out?",
];

export function ScriptureAskPanel({
  scopeType,
  verseId = null,
  verseReference = null,
  chapterId = null,
  chapterLabel = null,
  defaultLanguage = "en",
  initialPrompt = null,
  onSelectVerseId,
}: ScriptureAskPanelProps) {
  const { preferences } = useAuth();
  const [language, setLanguage] = useState<PreferredLanguage>(defaultLanguage);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<ScriptureAskResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const autoAskedPromptRef = useRef<string | null>(null);

  useEffect(() => {
    setLanguage(defaultLanguage);
  }, [defaultLanguage]);

  useEffect(() => {
    setAnswer(null);
    setError(null);
  }, [scopeType, verseId, chapterId]);

  const prompts =
    scopeType === "verse"
      ? VERSE_PROMPTS
      : scopeType === "chapter"
        ? CHAPTER_PROMPTS
        : GENERAL_PROMPTS;

  const scopeBadgeText =
    scopeType === "verse" && verseReference
      ? `Scoped to Bhagavad Gita ${verseReference}`
      : scopeType === "chapter" && chapterLabel
        ? `Scoped to ${chapterLabel}`
        : "Across Entire Bhagavad Gita (700 verses)";

  const submitQuestion = useCallback(
    async (text: string) => {
      const cleaned = text.trim();
      if (cleaned.length < 2) return;
      setQuestion(cleaned);
      setAsking(true);
      setError(null);
      try {
        const resp = await apiClient.askScripture({
          question: cleaned,
          scope_type: scopeType,
          verse_id: scopeType === "verse" ? verseId : null,
          chapter_id: scopeType === "chapter" ? chapterId : null,
          language,
        });
        setAnswer(resp);
      } catch (err) {
        setError(
          err instanceof ApiClientError || err instanceof Error
            ? err.message
            : "Unable to generate a grounded response.",
        );
      } finally {
        setAsking(false);
      }
    },
    [chapterId, language, scopeType, verseId],
  );

  useEffect(() => {
    if (!initialPrompt) return;
    const cleaned = initialPrompt.trim();
    if (cleaned.length < 2 || autoAskedPromptRef.current === cleaned) return;
    autoAskedPromptRef.current = cleaned;
    void submitQuestion(cleaned);
  }, [initialPrompt, submitQuestion]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await submitQuestion(question);
  }

  return (
    <div className="rounded-2xl border border-amber-200/90 bg-gradient-to-br from-amber-50/50 via-white to-stone-50 p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-block rounded-full bg-amber-100 px-3 py-0.5 text-[11px] font-semibold text-amber-950">
            {scopeBadgeText}
          </span>
          <h3 className="mt-1.5 font-serif text-lg font-semibold text-slate-900">
            Ask a Question
          </h3>
        </div>

        <SegmentedControl<PreferredLanguage>
          ariaLabel="Answer language"
          value={language}
          options={LANGUAGE_SEGMENTS}
          onChange={setLanguage}
        />
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {prompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            suppressHydrationWarning
            disabled={asking}
            onClick={() => void submitQuestion(prompt)}
            className="rounded-full border border-stone-200 bg-white px-3 py-1 text-left text-xs text-slate-700 hover:border-amber-300 hover:bg-amber-50 disabled:opacity-50"
          >
            {prompt}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="mt-4 flex flex-wrap gap-2">
        <input
          type="text"
          suppressHydrationWarning
          required
          minLength={2}
          maxLength={2000}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={
            scopeType === "verse"
              ? `Ask anything about shloka ${verseReference || ""}…`
              : scopeType === "chapter"
                ? `Ask anything about ${chapterLabel || "this chapter"}…`
                : "Describe your question or challenge…"
          }
          className="min-w-[220px] flex-1 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm text-slate-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20"
        />
        <MicButton
          language={language}
          enabled={preferences?.voice_input_enabled ?? true}
          disabled={asking}
          onTranscript={(transcript) =>
            setQuestion((prev) =>
              prev.trim() ? `${prev.trim()} ${transcript}` : transcript,
            )
          }
          onError={(msg) => setError(msg)}
        />
        <button
          type="submit"
          disabled={asking}
          suppressHydrationWarning
          className="rounded-xl bg-amber-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
        >
          {asking ? "Reflecting…" : "Ask AI Guide"}
        </button>
      </form>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
        >
          {error}
        </div>
      )}

      {answer && (
        <div className="mt-5 space-y-4 rounded-2xl border border-stone-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
            <div className="flex items-center gap-2">
              <KrishnaAvatar size="sm" />
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-900">
                Krishna AI · AI Explanation
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-slate-400">
                {answer.scope_label} · {answer.provider}/{answer.model_version}
              </span>
              <SpeakButton
                text={[
                  answer.acknowledgement,
                  answer.teaching,
                  ...answer.practical_guidance,
                  answer.reflection_question,
                ]
                  .filter(Boolean)
                  .join(" ")}
                language={language}
                enabled={preferences?.voice_output_enabled ?? true}
              />
            </div>
          </div>

          {answer.safety.requires_real_world_support && answer.safety.message && (
            <div
              role="alert"
              className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900"
            >
              <strong className="block font-semibold">
                Immediate Real-World Support Recommended
              </strong>
              <p className="mt-1">{answer.safety.message}</p>
            </div>
          )}

          <p className="text-sm text-slate-600">{answer.acknowledgement}</p>

          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-900">
              Teaching & Reflection
            </h4>
            <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-slate-800">
              {answer.teaching}
            </p>
          </div>

          {answer.practical_guidance.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Practical Next Steps
              </h4>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-slate-700">
                {answer.practical_guidance.map((step, idx) => (
                  <li key={idx}>{step}</li>
                ))}
              </ul>
            </div>
          )}

          {answer.reflection_question && (
            <div className="rounded-xl bg-amber-50/60 p-3.5 text-sm text-amber-950">
              <strong>Reflect:</strong> {answer.reflection_question}
            </div>
          )}

          {answer.scripture_references.length > 0 && (
            <div className="space-y-2.5 border-t border-stone-100 pt-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Verified Scripture References ({answer.scripture_references.length})
              </h4>
              {answer.scripture_references.map((ref) => (
                <div
                  key={ref.verse_id}
                  className="rounded-xl border border-stone-200 bg-stone-50/70 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-amber-900">
                      Bhagavad Gita {ref.reference}
                    </span>
                    <div className="flex items-center gap-3">
                      {onSelectVerseId && (
                        <button
                          type="button"
                          suppressHydrationWarning
                          onClick={() => onSelectVerseId(ref.verse_id)}
                          className="text-xs font-semibold text-amber-800 hover:underline"
                        >
                          Open in Reader
                        </button>
                      )}
                      <Link
                        href={`/gita/verses/${ref.verse_id}`}
                        className="text-xs font-medium text-slate-600 hover:underline"
                      >
                        Full verse →
                      </Link>
                    </div>
                  </div>
                  <p
                    lang="sa"
                    className="font-devanagari mt-2 whitespace-pre-line text-sm text-slate-900"
                  >
                    {ref.sanskrit_text}
                  </p>
                  {ref.translation && (
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                      {ref.translation}
                    </p>
                  )}
                  <p className="mt-1 text-[11px] text-slate-500">
                    {ref.relevance_explanation}
                    {ref.translation_source ? ` · ${ref.translation_source}` : ""}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
