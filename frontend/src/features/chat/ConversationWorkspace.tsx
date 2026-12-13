"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { KrishnaAvatar } from "@/components/KrishnaAvatar";
import { MicButton, SpeakButton } from "@/components/VoiceControls";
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
  "Why should I keep doing good even if others respond poorly?",
];

const SUPPORTED_LANGS: PreferredLanguage[] = ["en", "hi", "hinglish", "sa"];

function normalizeLang(lang?: string | null): PreferredLanguage {
  if (lang && SUPPORTED_LANGS.includes(lang as PreferredLanguage)) {
    return lang as PreferredLanguage;
  }
  return "en";
}

function stripMarkdown(raw: string): string {
  return raw
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/__(.*?)__/g, "$1")
    .replace(/\*\*/g, "")
    .replace(/^#{1,4}\s+/gm, "")
    .trim();
}

function parseLegacyContent(rawContent: string): {
  lead: string;
  steps: string[];
  reflect: string | null;
} {
  const cleaned = stripMarkdown(rawContent);
  let lead = cleaned;
  let steps: string[] = [];
  let reflect: string | null = null;

  const reflectSplit = cleaned.split(/\n+Reflect:\s*/i);
  if (reflectSplit.length > 1) {
    lead = reflectSplit[0].trim();
    reflect = reflectSplit.slice(1).join(" ").trim();
  }

  const stepsSplit = lead.split(/\n+Practical Steps:\s*\n?/i);
  if (stepsSplit.length > 1) {
    lead = stepsSplit[0].trim();
    steps = stepsSplit[1]
      .split("\n")
      .map((line) => line.replace(/^[-•*]\s*/, "").trim())
      .filter(Boolean);
  }

  return { lead, steps, reflect };
}

interface ConversationWorkspaceProps {
  initialTopicTitle?: string | null;
  initialPrompt?: string | null;
  onTopicConsumed?: () => void;
}

export function ConversationWorkspace({
  initialTopicTitle = null,
  initialPrompt = null,
  onTopicConsumed,
}: ConversationWorkspaceProps = {}) {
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

  const [expandedVerses, setExpandedVerses] = useState<Record<string, boolean>>({});
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>({});

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [failedPrompt, setFailedPrompt] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const skipNextLoadForIdRef = useRef<string | null>(null);
  const autoStartedTopicRef = useRef<string | null>(null);
  const activeStreamConvIdRef = useRef<string | null>(null);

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
      setConversations((prev) => {
        if (
          activeStreamConvIdRef.current &&
          !res.items.some((c) => c.id === activeStreamConvIdRef.current)
        ) {
          const current = prev.find((c) => c.id === activeStreamConvIdRef.current);
          return current ? [current, ...res.items] : res.items;
        }
        return res.items;
      });
      setActiveId((prev) => {
        if (
          prev &&
          (prev === activeStreamConvIdRef.current ||
            res.items.some((c) => c.id === prev))
        ) {
          return prev;
        }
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
      if (skipNextLoadForIdRef.current === activeId) {
        skipNextLoadForIdRef.current = null;
        return;
      }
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
    const el = messagesScrollRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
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

  const submitPrompt = useCallback(
    async (
      promptText: string,
      opts?: {
        forceNewConversation?: boolean;
        conversationTitle?: string;
        languageOverride?: PreferredLanguage;
      },
    ) => {
      const trimmed = promptText.trim();
      if (!trimmed || streaming || !user) return;

      const activeLang = opts?.languageOverride ?? language;
      if (opts?.languageOverride) {
        setLanguage(opts.languageOverride);
      }

      setErrorMsg(null);
      setFailedPrompt(null);
      setStreaming(true);
      setStreamingText("");
      setStreamingCitations([]);
      setStreamingSafety(null);

      let targetId = opts?.forceNewConversation ? null : activeId;
      try {
        if (!targetId) {
          const created = await apiClient.createConversation({
            title: opts?.conversationTitle || undefined,
            language: activeLang,
          });
          skipNextLoadForIdRef.current = created.id;
          activeStreamConvIdRef.current = created.id;
          setConversations((prev) => [created, ...prev]);
          setActiveId(created.id);
          setMessages([]);
          targetId = created.id;
        } else {
          activeStreamConvIdRef.current = targetId;
        }

        const optimisticUserMessage: MessageItem = {
          id: `temp-user-${Date.now()}`,
          conversation_id: targetId,
          role: "user",
          content: trimmed,
          structured_payload: null,
          scripture_references: [],
          language: activeLang,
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
          { content: trimmed, language: activeLang, stream: true },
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
              const cleanDelta = stripMarkdown(delta.text);
              setStreamingText((prev) =>
                prev ? `${prev} ${cleanDelta}` : cleanDelta,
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
              setMessages((prev) =>
                prev.filter((m) => m.id !== optimisticUserMessage.id),
              );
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
        activeStreamConvIdRef.current = null;
        setStreaming(false);
        setStreamingText("");
        setStreamingCitations([]);
        setStreamingSafety(null);
      }
    },
    [activeId, language, loadConversations, loadMessages, streaming, user],
  );

  useEffect(() => {
    if (authLoading || !user || !initialPrompt) return;
    const topicKey = `${initialTopicTitle || ""}:${initialPrompt}`;
    if (autoStartedTopicRef.current === topicKey) return;
    autoStartedTopicRef.current = topicKey;

    const preferredLang = normalizeLang(
      preferences?.preferred_language || language,
    );
    void submitPrompt(initialPrompt, {
      forceNewConversation: true,
      conversationTitle: initialTopicTitle || undefined,
      languageOverride: preferredLang,
    }).finally(() => {
      onTopicConsumed?.();
    });
  }, [
    authLoading,
    initialPrompt,
    initialTopicTitle,
    language,
    onTopicConsumed,
    preferences?.preferred_language,
    submitPrompt,
    user,
  ]);

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const toggleVerseExpand = (key: string) => {
    setExpandedVerses((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleStepDone = (key: string) => {
    setCheckedSteps((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleReplyToReflection = (question: string) => {
    setInput(`Reflecting on "${question}": `);
    inputRef.current?.focus();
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
        <div className="flex items-center gap-2.5">
          <KrishnaAvatar size="sm" />
          <span className="inline-flex rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
            Krishna AI · Grounded in Bhagavad Gita
          </span>
        </div>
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
    <div className="space-y-3">
      <div className="flex items-center gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/70 px-4 py-2 text-xs text-amber-950">
        <KrishnaAvatar size="sm" />
        <span>
          <span className="font-semibold">Krishna AI Notice:</span> Guidance is generated by an AI reflection assistant grounded in verified Bhagavad Gita verses — not a divine voice or human counselor.
        </span>
      </div>

      <div className="grid gap-4 lg:grid-cols-[270px_minmax(0,1fr)] lg:gap-5">
        {/* Sidebar: hidden behind toggle on mobile so chat stays above the fold */}
        <aside
          className={`${
            mobileHistoryOpen ? "flex" : "hidden"
          } flex-col rounded-2xl border border-stone-200 bg-white p-4 shadow-xs lg:flex`}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Reflections</h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                suppressHydrationWarning
                disabled={streaming}
                onClick={() => {
                  setMobileHistoryOpen(false);
                  void handleNewConversation();
                }}
                className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
              >
                + New
              </button>
              <button
                type="button"
                suppressHydrationWarning
                onClick={() => setMobileHistoryOpen(false)}
                className="rounded-lg border border-stone-200 px-2 py-1.5 text-xs font-medium text-slate-600 lg:hidden"
              >
                Close
              </button>
            </div>
          </div>

          <div className="scrollbar-thin mt-3 max-h-[300px] space-y-1.5 overflow-y-auto pr-1 lg:max-h-[520px]">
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
                          onClick={() => {
                            setActiveId(conv.id);
                            setMobileHistoryOpen(false);
                          }}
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

        {/* Bounded Interactive Chat Area */}
        <section className="flex flex-col rounded-2xl border border-stone-200 bg-white shadow-xs">
          {/* Pinned Chat Header */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-stone-200 px-3.5 py-2.5 sm:px-5 sm:py-3">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <KrishnaAvatar size="sm" />
              <div className="min-w-0 flex-1">
                <h2 className="truncate font-serif text-sm font-bold text-slate-900 sm:text-base">
                  {activeConversation ? activeConversation.title : "Krishna AI"}
                </h2>
                <p className="truncate text-[11px] text-slate-500">
                  {streaming ? "Krishna AI is typing…" : "Grounded in verified Bhagavad Gita verses"}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                suppressHydrationWarning
                onClick={() => setMobileHistoryOpen((v) => !v)}
                className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-stone-50 lg:hidden"
              >
                {mobileHistoryOpen
                  ? "Hide Chats"
                  : `Chats (${conversations.length})`}
              </button>
              <button
                type="button"
                suppressHydrationWarning
                disabled={streaming}
                onClick={() => void handleNewConversation()}
                className="rounded-lg bg-amber-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50 lg:hidden"
              >
                + New
              </button>
              <SegmentedControl
                ariaLabel="Conversation response language"
                size="sm"
                value={language}
                options={LANGUAGE_SEGMENTS}
                onChange={setLanguage}
              />
            </div>
          </div>

          {/* Internally Scrollable Message Window (fluid viewport height) */}
          <div
            ref={messagesScrollRef}
            className="scrollbar-thin h-[56dvh] min-h-[340px] max-h-[540px] space-y-4 overflow-y-auto p-3.5 sm:p-5"
          >
            {loadingMessages && messages.length === 0 ? (
              <p className="py-12 text-center text-sm text-slate-500">
                Loading messages…
              </p>
            ) : messages.length === 0 && !streaming ? (
              <div className="mx-auto max-w-xl py-6 text-center">
                <div className="mx-auto mb-3 flex justify-center">
                  <KrishnaAvatar size="md" />
                </div>
                <p className="font-serif text-lg font-semibold text-slate-900">
                  What is on your mind today?
                </p>
                <p className="mt-1 text-xs text-slate-600 sm:text-sm">
                  Share a dilemma in English, Hindi, or Hinglish for concise Gita guidance.
                </p>
                <div className="mt-5 grid gap-2 text-left sm:grid-cols-2">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      suppressHydrationWarning
                      onClick={() => void submitPrompt(prompt)}
                      className="rounded-xl border border-stone-200 bg-stone-50/80 p-3 text-xs leading-relaxed text-slate-700 transition hover:border-amber-300 hover:bg-amber-50/70"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === "user";
                if (isUser) {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-amber-700 px-4 py-2.5 text-sm leading-relaxed text-white shadow-xs">
                        {msg.content}
                      </div>
                    </div>
                  );
                }

                const sp = msg.structured_payload;
                const safety = sp?.safety;
                const parsed = parseLegacyContent(msg.content);
                const ackText = sp?.acknowledgement ? stripMarkdown(sp.acknowledgement) : "";
                const teachText = sp?.teaching ? stripMarkdown(sp.teaching) : "";
                const mainBody =
                  ackText || teachText
                    ? [ackText, teachText].filter(Boolean).join(" ")
                    : parsed.lead;
                const steps =
                  Array.isArray(sp?.practical_guidance) && sp.practical_guidance.length > 0
                    ? sp.practical_guidance.map((s) => stripMarkdown(String(s)))
                    : parsed.steps;
                const reflectionQuestion = sp?.reflection_question
                  ? stripMarkdown(String(sp.reflection_question))
                  : parsed.reflect;

                return (
                  <div key={msg.id} className="flex items-start gap-2.5">
                    <div className="mt-1">
                      <KrishnaAvatar size="sm" />
                    </div>
                    <div className="min-w-0 max-w-[90%] flex-1 rounded-2xl rounded-tl-sm border border-stone-200 bg-[#FAF7F2] px-4 py-3 text-slate-800 shadow-xs">
                      <div className="mb-1.5 flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-amber-950">
                          Krishna AI
                        </span>
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                          AI Explanation
                        </span>
                        {sp?.abstained_from_citation && (
                          <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                            No Direct Verse Forced
                          </span>
                        )}
                        {msg.status === "failed" && (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-800">
                            Incomplete
                          </span>
                        )}
                        <SpeakButton
                          text={[mainBody, steps.join(". "), reflectionQuestion]
                            .filter(Boolean)
                            .join(" ")}
                          language={normalizeLang(msg.language)}
                          enabled={preferences?.voice_output_enabled ?? true}
                          className="ml-auto"
                        />
                      </div>

                      {safety?.requires_real_world_support && (
                        <div className="mb-2.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900">
                          <p className="font-semibold">Support &amp; Safety Notice</p>
                          <p className="mt-0.5">
                            {safety.message ||
                              "If you are in immediate danger or distress, please contact local emergency services or a trusted crisis helpline right away."}
                          </p>
                        </div>
                      )}

                      <p className="text-sm leading-relaxed text-slate-800">
                        {mainBody}
                      </p>

                      {/* Interactive Action Checklist */}
                      {steps.length > 0 && (
                        <div className="mt-3 space-y-1.5 rounded-xl border border-stone-200/80 bg-white/80 p-3">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-900">
                            Try Today
                          </p>
                          {steps.map((step, idx) => {
                            const stepKey = `${msg.id}-${idx}`;
                            const done = Boolean(checkedSteps[stepKey]);
                            return (
                              <button
                                key={stepKey}
                                type="button"
                                suppressHydrationWarning
                                onClick={() => toggleStepDone(stepKey)}
                                className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${
                                  done
                                    ? "bg-emerald-50 text-emerald-800 line-through"
                                    : "text-slate-700 hover:bg-amber-50/70"
                                }`}
                              >
                                <span
                                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold ${
                                    done
                                      ? "border-emerald-600 bg-emerald-600 text-white"
                                      : "border-amber-400 bg-white text-transparent"
                                  }`}
                                >
                                  ✓
                                </span>
                                <span>{step}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Clickable Reflection Prompt Pill */}
                      {reflectionQuestion && (
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs">
                          <span className="text-amber-950">
                            <span className="font-semibold">Reflect:</span>{" "}
                            {reflectionQuestion}
                          </span>
                          <button
                            type="button"
                            suppressHydrationWarning
                            onClick={() => handleReplyToReflection(reflectionQuestion)}
                            className="shrink-0 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 shadow-xs ring-1 ring-amber-200 hover:bg-amber-100"
                          >
                            Reply →
                          </button>
                        </div>
                      )}

                      {/* Compact Expandable Shloka Citation Pills */}
                      {msg.scripture_references.length > 0 && (
                        <div className="mt-3 space-y-1.5 border-t border-stone-200/80 pt-2.5">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                            Grounded Shlokas ({msg.scripture_references.length})
                          </p>
                          <div className="space-y-1.5">
                            {msg.scripture_references.map((ref) => {
                              const cardKey = `${msg.id}-${ref.verse_id}`;
                              const isExpanded = Boolean(expandedVerses[cardKey]);
                              return (
                                <div
                                  key={ref.verse_id}
                                  className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <button
                                      type="button"
                                      suppressHydrationWarning
                                      onClick={() => toggleVerseExpand(cardKey)}
                                      className="flex items-center gap-2 text-left font-bold text-amber-900 hover:text-amber-700"
                                    >
                                      <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px]">
                                        BG {ref.reference}
                                      </span>
                                      <span className="text-[11px] font-medium text-slate-600">
                                        {isExpanded ? "Hide Shloka ▴" : "View Shloka ▾"}
                                      </span>
                                    </button>
                                    <Link
                                      href={`/gita/verses/${ref.verse_id}`}
                                      className="text-[11px] font-semibold text-amber-800 hover:underline"
                                    >
                                      Full Verse →
                                    </Link>
                                  </div>
                                  {ref.translation && !isExpanded && (
                                    <p className="mt-1 line-clamp-2 text-[11px] text-slate-600">
                                      {ref.translation}
                                    </p>
                                  )}
                                  {isExpanded && (
                                    <div className="mt-2 space-y-1.5 border-t border-stone-100 pt-2">
                                      <p className="font-devanagari text-sm text-slate-900">
                                        {ref.sanskrit_text}
                                      </p>
                                      {ref.transliteration && (
                                        <p className="text-[11px] italic text-slate-500">
                                          {ref.transliteration}
                                        </p>
                                      )}
                                      {ref.translation && (
                                        <p className="text-xs leading-relaxed text-slate-700">
                                          {ref.translation}
                                        </p>
                                      )}
                                      {ref.relevance_explanation && (
                                        <p className="text-[11px] text-amber-900">
                                          {ref.relevance_explanation}
                                        </p>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {/* Active Krishna AI Typing & Streaming Bubble */}
            {streaming && (
              <div className="flex items-start gap-2.5">
                <div className="mt-1 animate-pulse">
                  <KrishnaAvatar size="sm" />
                </div>
                <div className="max-w-[90%] flex-1 rounded-2xl rounded-tl-sm border border-amber-300 bg-[#FAF7F2] px-4 py-3 text-slate-800 shadow-xs">
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className="text-xs font-bold text-amber-950">
                      Krishna AI is typing
                    </span>
                    <span className="inline-flex items-center gap-1" aria-hidden="true">
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-amber-700 [animation-delay:-0.2s]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-amber-700 [animation-delay:-0.1s]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-amber-700" />
                    </span>
                  </div>
                  {streamingSafety?.requires_real_world_support && (
                    <div className="mb-2 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900">
                      {streamingSafety.message ||
                        "Please seek immediate crisis or emergency support if you or someone else is at risk."}
                    </div>
                  )}
                  <p className="text-sm leading-relaxed text-slate-700">
                    {streamingText || "Finding matching Bhagavad Gita shlokas for your situation…"}
                  </p>
                  {streamingCitations.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5 border-t border-stone-200 pt-2">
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

          {/* Pinned Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitPrompt(input);
            }}
            className="border-t border-stone-200 p-3.5 sm:p-4"
          >
            <div className="flex flex-col gap-2 sm:flex-row">
              <textarea
                ref={inputRef}
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void submitPrompt(input);
                  }
                }}
                placeholder="Ask a question or describe a situation (English, Hindi, or Hinglish)…"
                className="min-h-[48px] flex-1 resize-none rounded-xl border border-stone-300 px-3.5 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
                disabled={streaming}
              />
              <div className="flex items-end gap-2">
                <MicButton
                  language={language}
                  enabled={preferences?.voice_input_enabled ?? true}
                  disabled={streaming}
                  onTranscript={(transcript) =>
                    setInput((prev) =>
                      prev.trim() ? `${prev.trim()} ${transcript}` : transcript,
                    )
                  }
                  onError={(msg) => setErrorMsg(msg)}
                  className="h-[48px]"
                />
                {streaming ? (
                  <button
                    type="button"
                    suppressHydrationWarning
                    onClick={handleStop}
                    className="h-[48px] rounded-xl border border-rose-300 bg-rose-50 px-4 text-sm font-semibold text-rose-800 hover:bg-rose-100"
                  >
                    Stop
                  </button>
                ) : (
                  <button
                    type="submit"
                    suppressHydrationWarning
                    disabled={!input.trim()}
                    className="h-[48px] rounded-xl bg-amber-700 px-5 text-sm font-semibold text-white hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-50"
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
