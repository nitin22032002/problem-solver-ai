import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ApiClientError,
  DEFAULT_API_BASE,
  SERVER_API_BASE,
  apiClient,
  apiRequest,
  getApiBaseUrl,
  getRunningMode,
  streamConversationMessage,
  tokenStorage,
} from "@/lib/api";
import {
  isClientSealed,
  sealClientSecret,
  unsealClientSecret,
} from "@/lib/cryptoVault";
import { mapLanguageToSpeechLocale } from "@/components/VoiceControls";

describe("apiClient & token refresh", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("stores tokens on register and parses FastAPI error envelopes", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            access_token: "acc_1",
            refresh_token: "ref_1",
            token_type: "bearer",
            expires_in: 900,
            user: {
              id: "u1",
              username: "arjuna",
              email: null,
              display_name: "Arjuna",
              role: "user",
              status: "active",
              created_at: "2026-12-13T00:00:00Z",
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              code: "username_taken",
              message: "That username is already registered.",
              details: [],
              request_id: "req-1",
            },
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        ),
      );

    const res = await apiClient.register({
      username: "arjuna",
      password: "StrongPassword123!",
      display_name: "Arjuna",
    });

    expect(res.user.username).toBe("arjuna");
    expect(tokenStorage.getAccessToken()).toBe("acc_1");
    expect(tokenStorage.getRefreshToken()).toBe("ref_1");

    await expect(
      apiClient.register({
        username: "arjuna",
        password: "StrongPassword123!",
        display_name: "Arjuna",
      }),
    ).rejects.toMatchObject({
      code: "username_taken",
      status: 409,
      message: "That username is already registered.",
    } satisfies Partial<ApiClientError>);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("refreshes access token once on 401 and retries request", async () => {
    tokenStorage.setTokens("expired_access", "valid_refresh");

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            access_token: "fresh_access",
            refresh_token: "fresh_refresh",
            token_type: "bearer",
            expires_in: 900,
            user: {
              id: "u1",
              username: "arjuna",
              email: null,
              display_name: "Arjuna",
              role: "user",
              status: "active",
              created_at: "2026-12-13T00:00:00Z",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "u1",
            username: "arjuna",
            email: null,
            display_name: "Arjuna",
            role: "user",
            status: "active",
            created_at: "2026-12-13T00:00:00Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const me = await apiRequest<{ username: string }>("/users/me", { auth: true });
    expect(me.username).toBe("arjuna");
    expect(tokenStorage.getAccessToken()).toBe("fresh_access");
    expect(tokenStorage.getRefreshToken()).toBe("fresh_refresh");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("extracts FastAPI validation details and wraps network failures", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              code: "validation_error",
              message: "Request validation failed",
              details: [{ loc: ["body", "timezone"], msg: "Value error, Unknown IANA timezone: Mars" }],
              request_id: "req-val",
            },
          }),
          { status: 422, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await expect(
      apiClient.register({
        username: "arjuna",
        password: "StrongPassword123!",
        display_name: "Arjuna",
        preferred_language: "hinglish",
        timezone: "Mars",
      }),
    ).rejects.toMatchObject({
      code: "validation_error",
      status: 422,
      message: "timezone: Value error, Unknown IANA timezone: Mars",
    });

    await expect(apiRequest("/users/me")).rejects.toMatchObject({
      code: "network_error",
      status: 0,
    });
  });

  it("parses SSE meta, delta, citations, safety, and done events cleanly", async () => {
    tokenStorage.setTokens("acc_stream", "ref_stream");

    const encoder = new TextEncoder();
    const ssePayload = [
      'event: meta\ndata: {"user_message_id":"u1","assistant_message_id":"a1","conversation_title":"Duty and detachment","request_id":"r1"}\n\n',
      'event: delta\ndata: {"section":"summary","text":"Act with steadiness."}\n\n',
      'event: citations\ndata: {"scripture_references":[{"verse_id":"v1","reference":"2.47","speaker":"Krishna","sanskrit_text":"कर्मण्येवाधिकारस्ते","transliteration":null,"translation":"You have a right to action alone.","translation_source":"Curated","relevance_explanation":"Core verse"}]}\n\n',
      'event: done\ndata: {"message":{"id":"a1","conversation_id":"c1","role":"assistant","content":"Act with steadiness.","structured_payload":{"provider":"mock"},"scripture_references":[],"language":"en","status":"completed","model_version":"mock","prompt_version":"v1.0.0","created_at":"2026-12-13T00:00:00Z"}}\n\n',
    ];

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of ssePayload) {
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      },
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(stream, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }),
    );

    const events: string[] = [];
    let finalTitle = "";
    let citationRef = "";
    let finalStatus = "";

    await streamConversationMessage(
      "c1",
      { content: "Help me with 2.47", language: "en", stream: true },
      {
        onMeta: (m) => {
          events.push("meta");
          finalTitle = m.conversation_title;
        },
        onDelta: () => {
          events.push("delta");
        },
        onCitations: (c) => {
          events.push("citations");
          citationRef = c.scripture_references[0]?.reference ?? "";
        },
        onDone: (d) => {
          events.push("done");
          finalStatus = d.message.status;
        },
      },
    );

    expect(events).toEqual(["meta", "delta", "citations", "done"]);
    expect(finalTitle).toBe("Duty and detachment");
    expect(citationRef).toBe("2.47");
    expect(finalStatus).toBe("completed");
  });

  it("supports Phase 4 lessons, bookmarks, and memory API helpers", async () => {
    tokenStorage.setTokens("acc_p4", "ref_p4");

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "l1",
            lesson_date: "2026-12-13",
            language: "hinglish",
            verse_id: "v1",
            title: "Aaj Ka Chintan",
            explanation: "Steady action",
            real_life_example: "Calm focus",
            practical_action: "One step",
            reflection_question: "Reflect?",
            status: "published",
            completed: false,
            completed_at: null,
            verse: {
              verse_id: "v1",
              reference: "2.47",
              speaker: "Sri Bhagavan",
              sanskrit_text: "कर्मण्येवाधिकारस्ते",
              transliteration: null,
              translation: "Right to action alone.",
              translation_source: "Curated",
            },
            created_at: "2026-12-13T00:00:00Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ memory_enabled: false }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const today = await apiClient.getTodayLesson("hinglish", "Asia/Kolkata");
    expect(today.verse.reference).toBe("2.47");
    expect(fetchMock.mock.calls[0][0]).toContain(
      "/lessons/today?language=hinglish&timezone=Asia%2FKolkata",
    );

    const toggled = await apiClient.updateMemorySettings(false);
    expect(toggled.memory_enabled).toBe(false);

    await apiClient.deleteMemory("mem-1");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  describe("running mode backend URL resolution", () => {
    const origRunningMode = process.env.NEXT_PUBLIC_RUNNING_MODE;
    const origApiBase = process.env.NEXT_PUBLIC_API_BASE_URL;

    afterEach(() => {
      if (origRunningMode === undefined) {
        delete process.env.NEXT_PUBLIC_RUNNING_MODE;
      } else {
        process.env.NEXT_PUBLIC_RUNNING_MODE = origRunningMode;
      }
      if (origApiBase === undefined) {
        delete process.env.NEXT_PUBLIC_API_BASE_URL;
      } else {
        process.env.NEXT_PUBLIC_API_BASE_URL = origApiBase;
      }
    });

    it("defaults to local proxy on localhost and uses Render URL in server mode", () => {
      delete process.env.NEXT_PUBLIC_RUNNING_MODE;
      delete process.env.NEXT_PUBLIC_API_BASE_URL;
      expect(getRunningMode()).toBe("local");
      expect(getApiBaseUrl()).toBe(DEFAULT_API_BASE);

      process.env.NEXT_PUBLIC_RUNNING_MODE = "server";
      expect(getRunningMode()).toBe("server");
      expect(getApiBaseUrl()).toBe(SERVER_API_BASE);
      expect(SERVER_API_BASE).toBe("https://problem-solver-ai-api.onrender.com/api/v1");
    });

    it("treats LAN IPv4 addresses like 192.168.0.10 as local mode", () => {
      delete process.env.NEXT_PUBLIC_RUNNING_MODE;
      const origLocation = window.location;
      Object.defineProperty(window, "location", {
        configurable: true,
        value: { ...origLocation, hostname: "192.168.0.10" },
      });
      try {
        expect(getRunningMode()).toBe("local");
        expect(getApiBaseUrl()).toBe(DEFAULT_API_BASE);
      } finally {
        Object.defineProperty(window, "location", {
          configurable: true,
          value: origLocation,
        });
      }
    });

    it("honors explicit NEXT_PUBLIC_API_BASE_URL override", () => {
      process.env.NEXT_PUBLIC_RUNNING_MODE = "server";
      process.env.NEXT_PUBLIC_API_BASE_URL = "https://custom.example.com/api/v1/";
      expect(getApiBaseUrl()).toBe("https://custom.example.com/api/v1");
    });
  });

  it("seals and unseals zero-knowledge client vault notes via WebCrypto", async () => {
    const secretNote = "Private exam anxiety reflection";
    const sealed = await sealClientSecret(secretNote, "my-secret-pass-2026");

    expect(isClientSealed(sealed)).toBe(true);
    expect(sealed).not.toContain("Private exam");

    const decrypted = await unsealClientSecret(sealed, "my-secret-pass-2026");
    expect(decrypted).toBe(secretNote);

    await expect(
      unsealClientSecret(sealed, "wrong-passphrase"),
    ).rejects.toThrow();
  });

  it("rotates tokens cleanly when changing password", async () => {
    tokenStorage.setTokens("old_acc", "old_ref");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          access_token: "new_acc",
          refresh_token: "new_ref",
          token_type: "bearer",
          expires_in: 900,
          user: {
            id: "u1",
            username: "arjuna",
            email: null,
            display_name: "Arjuna",
            role: "user",
            status: "active",
            created_at: "2026-12-13T00:00:00Z",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await apiClient.changePassword({
      current_password: "OldPassword123!",
      new_password: "NewPassword456!",
    });
    expect(res.access_token).toBe("new_acc");
    expect(tokenStorage.getAccessToken()).toBe("new_acc");
    expect(tokenStorage.getRefreshToken()).toBe("new_ref");
  });

  it("uploads multipart FormData for voice transcription without forcing JSON Content-Type and synthesizes WAV audio", async () => {
    tokenStorage.setTokens("voice_acc", "voice_ref");

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            text: "How do I stay calm?",
            language: "hinglish",
            provider: "mock",
            retention_seconds: 0,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(new Uint8Array([82, 73, 70, 70]), {
          status: 200,
          headers: { "Content-Type": "audio/wav" },
        }),
      );

    const blob = new Blob(["dummy-audio"], { type: "audio/webm" });
    const transcribed = await apiClient.transcribeAudio(blob, "hinglish");
    expect(transcribed.text).toBe("How do I stay calm?");
    expect(transcribed.retention_seconds).toBe(0);

    const firstInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const firstHeaders = new Headers(firstInit.headers);
    expect(firstHeaders.get("Authorization")).toBe("Bearer voice_acc");
    expect(firstHeaders.has("Content-Type")).toBe(false);
    expect(firstInit.body).toBeInstanceOf(FormData);

    const wavBlob = await apiClient.synthesizeSpeech({
      text: "Stay steady in action.",
      language: "en",
    });
    expect(wavBlob.size).toBe(4);
    expect(mapLanguageToSpeechLocale("hi")).toBe("hi-IN");
    expect(mapLanguageToSpeechLocale("hinglish")).toBe("hi-IN");
    expect(mapLanguageToSpeechLocale("sa")).toBe("sa-IN");
  });

  it("submits and lists public reviews and deletes owned feedback", async () => {
    tokenStorage.setTokens("fb_acc", "fb_ref");
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "fb-1",
            author_name: "Arjuna",
            rating: 5,
            category: "guidance",
            title: "Great experience",
            message: "Helpful Gita reflections.",
            page_context: "feedback_tab",
            is_public: true,
            status: "published",
            admin_note: null,
            is_owner: true,
            created_at: "2026-12-13T12:00:00Z",
            updated_at: "2026-12-13T12:00:00Z",
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            average_rating: 5.0,
            total_reviews: 1,
            rating_counts: { "5": 1, "4": 0, "3": 0, "2": 0, "1": 0 },
            items: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const created = await apiClient.submitFeedback({
      rating: 5,
      category: "guidance",
      title: "Great experience",
      message: "Helpful Gita reflections.",
      is_public: true,
    });
    expect(created.id).toBe("fb-1");

    const pub = await apiClient.listPublicFeedback("guidance");
    expect(pub.average_rating).toBe(5);
    expect(pub.total_reviews).toBe(1);

    await expect(apiClient.deleteFeedback("fb-1")).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
