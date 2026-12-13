"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useAuth } from "@/features/auth/AuthContext";
import { ApiClientError, apiClient, streamConversationMessage } from "@/lib/api";
import { LANGUAGE_SEGMENTS } from "@/lib/constants";
import type {
  ConversationItem,
  MessageItem,
  PreferredLanguage,
  SafetyAssessment,
  ScriptureReferenceCard,
} from "@/types/api";

const STARTER_PROMPTS = [
  "I feel overwhelmed by expectations and fear of failure.",
  "What does Bhagavad Gita 2.47 teach about duty and outcomes?",
  "How can I steady a restless or anxious mind?",
  "Why does Krishna emphasize equanimity in Chapter 2?",
];

const SUPPORTED_LANGS: PreferredLanguage[] = ["en", "hi", "hinglish", "sa"];

function normalizeLang(lang?: string | null): PreferredLanguage {
  if (lang && SUPPORTED_LANGS.includes(lang as PreferredLanguage)) {
    return lang as PreferredLanguage;
  }
  return "en";
}

export function ConversationWorkspace() {
  const { user, preferences, loading: authLoading } = useAuth();

  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [language, setLanguage] = useState<PreferredLanguage>("en");

  const [loadingList, setLoadingList] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [streamingCitations, setStreamingCitations] = useState<ScriptureReferenceCard[]>([]);
  const [streamingSafety, setStreamingSafety] = useState<SafetyAssessment | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [failedPrompt, setFailedPrompt] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");

  const abortRef = useRef<AbortController | null>(null);
  const endOfMessagesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (preferences?.preferred_language) {
      setLanguage(normalizeLang(preferences.preferred_language));
    }
  }, [preferences?.preferred_language]);

  const loadConversations = useCallback(async () => {
    if (!user) return;
    setLoadingList(true);
    try {
      const res = await apiClient.listConversations(30, 0);
      setConversations(res.items);
      setActiveId((prev) => {
        if (prev && res.items.some((c) => c.id === prev)) return prev;
        return res.items[0]?.id ?? null;
      });
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : "Could not load conversations.",
      );
    } finally {
      setLoadingList(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      void loadConversations();
    } else {
      setConversations([]);
      setActiveId(null);
      setMessages([]);
    }
  }, [user, loadConversations]);

  const loadMessages = useCallback(async (conversationId: string) => {
    setLoadingMessages(true);
    setErrorMsg(null);
    try {
      const res = await apiClient.listConversationMessages(conversationId, 50, 0);
      setMessages(res.items);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : "Could not load conversation history.",
      );
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    if (activeId && user) {
      const conv = conversations.find((c) => c.id === activeId);
      if (conv) {
        setLanguage(normalizeLang(conv.language));
      }
      void loadMessages(activeId);
    } else {
      setMessages([]);
    }
  }, [activeId, user, loadMessages, conversations]);

  useEffect(() => {
    endOfMessagesRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, streamingText]);

  const handleNewConversation = async () => {
    if (streaming) return;
    setErrorMsg(null);
    setFailedPrompt(null);
    try {
      const created = await apiClient.createConversation({ language });
      setConversations((prev) => [created, ...prev]);
      setActiveId(created.id);
      setMessages([]);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : "Could not create a new reflection.",
      );
    }
  };

  const handleSaveRename = async (conversationId: string) => {
    const trimmed = editingTitle.trim();
    if (!trimmed) {
      setEditingId(null);
      return;
    }
    try {
      const updated = await apiClient.updateConversation(conversationId, {
        title: trimmed,
      });
      setConversations((prev) =>
        prev.map((c) => (c.id === conversationId ? updated : c)),
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : "Could not rename conversation.",
      );
    } finally {
      setEditingId(null);
    }
  };

  const handleDeleteConversation = async (conversationId: string) => {
    if (streaming) return;
    try {
      await apiClient.deleteConversation(conversationId);
      setConversations((prev) => {
        const remaining = prev.filter((c) => c.id !== conversationId);
        if (activeId === conversationId) {
          setActiveId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : "Could not delete conversation.",
      );
    }
  };

  const submitPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || streaming || !user) return;

    setErrorMsg(null);
    setFailedPrompt(null);
    setStreaming(true);
    setStreamingText("");
    setStreamingCitations([]);
    setStreamingSafety(null);

    let targetId = activeId;
    try {
      if (!targetId) {
        const created = await apiClient.createConversation({ language });
        setConversations((prev) => [created, ...prev]);
        setActiveId(created.id);
        targetId = created.id;
      }

      const optimisticUserMessage: MessageItem = {
        id: `temp-user-${Date.now()}`,
        conversation_id: targetId,
        role: "user",
        content: trimmed,
        structured_payload: null,
        scripture_references: [],
        language,
        status: "completed",
        model_version: null,
        prompt_version: null,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticUserMessage]);
      setInput("");

      const controller = new AbortController();
      abortRef.current = controller;

      let receivedDone = false;
      await streamConversationMessage(
        targetId,
        { content: trimmed, language, stream: true },
        {
          onMeta: (meta) => {
            setConversations((prev) =>
              prev.map((c) =>
                c.id === targetId && meta.conversation_title
                  ? { ...c, title: meta.conversation_title }
                  : c,
              ),
            );
          },
          onDelta: (delta) => {
            setStreamingText((prev) =>
              prev ? `${prev}\n\n${delta.text}` : delta.text,
            );
          },
          onCitations: (cit) => {
            setStreamingCitations(cit.scripture_references);
          },
          onSafety: (safety) => {
            setStreamingSafety(safety);
          },
          onDone: (doneEvent) => {
            receivedDone = true;
            setMessages((prev) => {
              const filtered = prev.filter((m) => m.id !== optimisticUserMessage.id);
              return filtered;
            });
            void loadMessages(targetId!);
            void loadConversations();
            if (doneEvent.message.status === "failed") {
              setFailedPrompt(trimmed);
            }
          },
          onError: (streamErr) => {
            setErrorMsg(streamErr.message || "Guidance stream interrupted.");
            if (streamErr.retryable !== false) {
              setFailedPrompt(trimmed);
            }
          },
        },
        controller.signal,
      );

      if (!receivedDone && targetId) {
        await loadMessages(targetId);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setErrorMsg("Generation stopped.");
        if (targetId) {
          await loadMessages(targetId);
        }
      } else {
        const message =
          err instanceof ApiClientError
            ? err.message
            : "Could not complete reflection request.";
        setErrorMsg(message);
        setFailedPrompt(trimmed);
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
      setStreamingText("");
      setStreamingCitations([]);
      setStreamingSafety(null);
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  if (authLoading) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-slate-500">
        Loading your reflection workspace…
      </div>
    );
  }

  if (!user) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-6 sm:p-8">
        <span className="inline-flex rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
          AI Guidance Grounded in Scripture
        </span>
        <h2 className="mt-3 font-serif text-xl font-bold text-slate-900">
          Sign in for multi-turn persistent conversations
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-700">
          Multi-turn reflection chats are saved privately to your account with verified Bhagavad Gita verse citations. You can also switch to{" "}
          <span className="font-semibold">Scoped Q&amp;A</span> above to ask about a specific chapter or shloka right away.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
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

  const activeConversation = conversations.find((c) => c.id === activeId) ?? null;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-950">
        <span className="font-semibold">AI Transparency Notice:</span> Responses are generated by an AI reflection assistant grounded in verified Bhagavad Gita verses — not a divine voice, medical authority, or human counselor.
      </div>

      <div className="grid gap-5 lg:grid-cols-[290px_minmax(0,1fr)]">
        {/* Sidebar */}
        <aside className="flex flex-col rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Reflections</h2>
            <button
              type="button"
              suppressHydrationWarning
              disabled={streaming}
              onClick={() => void handleNewConversation()}
              className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
            >
              + New
            </button>
          </div>

          <div className="mt-3 max-h-[420px] space-y-1.5 overflow-y-auto pr-1">
            {loadingList && conversations.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">Loading history…</p>
            ) : conversations.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">
                No conversations yet. Start a reflection!
              </p>
            ) : (
              conversations.map((conv) => {
                const isActive = conv.id === activeId;
                const isEditing = editingId === conv.id;
                return (
                  <div
                    key={conv.id}
                    className={`group rounded-xl border p-2.5 transition-colors ${
                      isActive
                        ? "border-amber-300 bg-amber-50/70"
                        : "border-transparent hover:border-stone-200 hover:bg-stone-50"
                    }`}
                  >
                    {isEditing ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleSaveRename(conv.id);
                        }}
                        className="flex items-center gap-1.5"
                      >
                        <input
                          type="text"
                          suppressHydrationWarning
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-2 py-1 text-xs text-slate-900 focus:outline-none"
                          autoFocus
                        />
                        <button
                          type="submit"
                          suppressHydrationWarning
                          className="rounded-md bg-amber-700 px-2 py-1 text-[11px] font-semibold text-white"
                        >
                          Save
                        </button>
                      </form>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          suppressHydrationWarning
                          disabled={streaming}
                          onClick={() => setActiveId(conv.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate text-xs font-semibold text-slate-900">
                            {conv.title}
                          </p>
                          <p className="mt-0.5 text-[11px] uppercase tracking-wide text-slate-500">
                            {conv.language}
                          </p>
                        </button>
                        <div className="flex shrink-0 items-center gap-1 opacity-80 group-hover:opacity-100">
                          <button
                            type="button"
                            suppressHydrationWarning
                            aria-label={`Rename ${conv.title}`}
                            onClick={() => {
                              setEditingId(conv.id);
                              setEditingTitle(conv.title);
                            }}
                            className="rounded px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-stone-200 hover:text-slate-900"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            suppressHydrationWarning
                            aria-label={`Delete ${conv.title}`}
                            disabled={streaming}
                            onClick={() => void handleDeleteConversation(conv.id)}
                            className="rounded px-1.5 py-0.5 text-[11px] text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                          >
                            Del
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Chat Area */}
        <section className="flex min-h-[540px] flex-col rounded-2xl border border-stone-200 bg-white shadow-xs">
          {/* Chat Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 px-5 py-3.5">
            <div className="min-w-0">
              <h2 className="truncate font-serif text-base font-bold text-slate-900">
                {activeConversation ? activeConversation.title : "New Grounded Reflection"}
              </h2>
              <p className="text-xs text-slate-500">
                Citations are strictly verified against the local Bhagavad Gita corpus.
              </p>
            </div>
            <SegmentedControl
              ariaLabel="Conversation response language"
              size="sm"
              value={language}
              options={LANGUAGE_SEGMENTS}
              onChange={setLanguage}
            />
          </div>

          {/* Messages */}
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {loadingMessages && messages.length === 0 ? (
              <p className="py-12 text-center text-sm text-slate-500">
                Loading messages…
              </p>
            ) : messages.length === 0 && !streaming ? (
              <div className="mx-auto max-w-xl py-8 text-center">
                <p className="font-serif text-lg font-semibold text-slate-900">
                  What is weighing on your mind today?
                </p>
                <p className="mt-1.5 text-sm text-slate-600">
                  Share a dilemma, life question, or ask about any Bhagavad Gita teaching.
                </p>
                <div className="mt-5 grid gap-2 text-left sm:grid-cols-2">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      suppressHydrationWarning
                      onClick={() => void submitPrompt(prompt)}
                      className="rounded-xl border border-stone-200 bg-stone-50/70 p-3 text-xs leading-relaxed text-slate-700 transition hover:border-amber-300 hover:bg-amber-50/60"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === "user";
                const safety = msg.structured_payload?.safety;
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isUser ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[92%] rounded-2xl px-4 py-3 sm:max-w-[85%] ${
                        isUser
                          ? "bg-amber-700 text-white"
                          : "border border-stone-200 bg-[#FAF7F2] text-slate-800"
                      }`}
                    >
                      {!isUser && (
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                            AI Explanation
                          </span>
                          {msg.structured_payload?.abstained && (
                            <span className="rounded-full bg-stone-200 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                              Honest Abstention
                            </span>
                          )}
                          {msg.status === "failed" && (
                            <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-semibold text-rose-800">
                              Incomplete / Failed
                            </span>
                          )}
                        </div>
                      )}

                      {!isUser && safety?.requires_real_world_support && (
                        <div className="mb-3 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900">
                          <p className="font-semibold">Support &amp; Safety Notice</p>
                          <p className="mt-0.5">
                            {safety.message ||
                              "If you are in immediate danger or distress, please contact local emergency services or a trusted crisis helpline right away."}
                          </p>
                        </div>
                      )}

                      <div className="whitespace-pre-line text-sm leading-relaxed">
                        {msg.content}
                      </div>

                      {!isUser && msg.scripture_references.length > 0 && (
                        <div className="mt-4 space-y-2 border-t border-stone-200/80 pt-3">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-900">
                            Verified Bhagavad Gita Citations
                          </p>
                          <div className="grid gap-2">
                            {msg.scripture_references.map((ref) => (
                              <Link
                                key={ref.verse_id}
                                href={`/gita/verses/${ref.verse_id}`}
                                className="block rounded-xl border border-stone-200 bg-white p-3 transition hover:border-amber-300"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-bold text-amber-900">
                                    Bhagavad Gita {ref.reference}
                                  </span>
                                  {ref.speaker && (
                                    <span className="text-[11px] text-slate-500">
                                      {ref.speaker}
                                    </span>
                                  )}
                                </div>
                                <p className="font-devanagari mt-1.5 text-sm text-slate-900">
                                  {ref.sanskrit_text}
                                </p>
                                {ref.translation && (
                                  <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                                    {ref.translation}
                                  </p>
                                )}
                                {ref.relevance_explanation && (
                                  <p className="mt-1 text-[11px] text-amber-900/90">
                                    {ref.relevance_explanation}
                                  </p>
                                )}
                              </Link>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {/* Active Streaming Bubble */}
            {streaming && (
              <div className="flex justify-start">
                <div className="max-w-[92%] rounded-2xl border border-amber-200 bg-[#FAF7F2] px-4 py-3 text-slate-800 sm:max-w-[85%]">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                      AI Explanation · Streaming
                    </span>
                  </div>
                  {streamingSafety?.requires_real_world_support && (
                    <div className="mb-3 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900">
                      {streamingSafety.message ||
                        "Please seek immediate crisis or emergency support if you or someone else is at risk."}
                    </div>
                  )}
                  <div className="whitespace-pre-line text-sm leading-relaxed">
                    {streamingText || "Reflecting on relevant Bhagavad Gita verses…"}
                  </div>
                  {streamingCitations.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5 border-t border-stone-200 pt-2">
                      {streamingCitations.map((c) => (
                        <span
                          key={c.verse_id}
                          className="rounded-full border border-amber-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-amber-900"
                        >
                          BG {c.reference}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div ref={endOfMessagesRef} />
          </div>

          {/* Error / Retry Strip */}
          {errorMsg && (
            <div className="mx-5 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800">
              <span>{errorMsg}</span>
              {failedPrompt && !streaming && (
                <button
                  type="button"
                  suppressHydrationWarning
                  onClick={() => void submitPrompt(failedPrompt)}
                  className="rounded-lg bg-rose-700 px-2.5 py-1 font-semibold text-white hover:bg-rose-800"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitPrompt(input);
            }}
            className="border-t border-stone-200 p-4"
          >
            <div className="flex flex-col gap-2 sm:flex-row">
              <textarea
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void submitPrompt(input);
                  }
                }}
                placeholder="Ask a question or describe a situation you'd like to reflect on…"
                className="min-h-[52px] flex-1 resize-none rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
                disabled={streaming}
              />
              <div className="flex items-end gap-2">
                {streaming ? (
                  <button
                    type="button"
                    suppressHydrationWarning
                    onClick={handleStop}
                    className="h-[52px] rounded-xl border border-rose-300 bg-rose-50 px-4 text-sm font-semibold text-rose-800 hover:bg-rose-100"
                  >
                    Stop
                  </button>
                ) : (
                  <button
                    type="submit"
                    suppressHydrationWarning
                    disabled={!input.trim()}
                    className="h-[52px] rounded-xl bg-amber-700 px-5 text-sm font-semibold text-white hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Send
                  </button>
                )}
              </div>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
