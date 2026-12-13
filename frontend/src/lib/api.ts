import type {
  AdminVerseReviewItem,
  ApiErrorEnvelope,
  AuthTokenResponse,
  ChapterItem,
  LoginPayload,
  PreferredLanguage,
  RebuildEmbeddingsResponse,
  RegisterPayload,
  ScriptureAskRequest,
  ScriptureAskResponse,
  ScriptureItem,
  SearchResponse,
  SourceDocumentItem,
  UserPreferences,
  UserProfile,
  VerseDetailResponse,
  VerseSummaryItem,
} from "@/types/api";

export const DEFAULT_API_BASE = "/api/v1";
export const SERVER_BACKEND_ORIGIN = "https://problem-solver-ai-api.onrender.com";
export const SERVER_API_BASE = `${SERVER_BACKEND_ORIGIN}/api/v1`;
const ACCESS_TOKEN_KEY = "sps_access_token";
const REFRESH_TOKEN_KEY = "sps_refresh_token";
const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function isLocalHostname(hostname: string): boolean {
  if (LOCAL_HOSTNAMES.has(hostname) || hostname.endsWith(".local")) {
    return true;
  }
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname)) {
    return true;
  }
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)) {
    return true;
  }
  const match172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(hostname);
  if (match172) {
    const secondOctet = Number(match172[1]);
    return secondOctet >= 16 && secondOctet <= 31;
  }
  return false;
}

export type RunningMode = "local" | "server";

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;
  readonly requestId?: string;

  constructor(message: string, code: string, status: number, requestId?: string) {
    super(message);
    this.name = "ApiClientError";
    this.code = code;
    this.status = status;
    this.requestId = requestId;
  }
}

export function getRunningMode(): RunningMode {
  const explicitMode = process.env.NEXT_PUBLIC_RUNNING_MODE?.trim().toLowerCase();
  if (explicitMode === "server" || explicitMode === "production") {
    return "server";
  }
  if (explicitMode === "local" || explicitMode === "development") {
    return "local";
  }

  if (typeof window !== "undefined") {
    return isLocalHostname(window.location.hostname) ? "local" : "server";
  }

  return process.env.NODE_ENV === "production" ? "server" : "local";
}

export function getApiBaseUrl(): string {
  const override = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  if (override) {
    return override.replace(/\/+$/, "");
  }
  return getRunningMode() === "server" ? SERVER_API_BASE : DEFAULT_API_BASE;
}

export const tokenStorage = {
  getAccessToken(): string | null {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(ACCESS_TOKEN_KEY);
  },
  getRefreshToken(): string | null {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(REFRESH_TOKEN_KEY);
  },
  setTokens(accessToken: string, refreshToken: string): void {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    window.localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  },
  clear(): void {
    if (typeof window === "undefined") return;
    window.localStorage.removeItem(ACCESS_TOKEN_KEY);
    window.localStorage.removeItem(REFRESH_TOKEN_KEY);
  },
};

function formatDetailMessages(details?: Array<Record<string, unknown>>): string | null {
  if (!Array.isArray(details) || details.length === 0) return null;
  const messages = details
    .map((item) => {
      const msg = typeof item.msg === "string" ? item.msg : null;
      if (!msg) return null;
      const loc = Array.isArray(item.loc)
        ? item.loc.filter((part) => part !== "body").join(".")
        : "";
      return loc ? `${loc}: ${msg}` : msg;
    })
    .filter((m): m is string => Boolean(m));
  return messages.length > 0 ? messages.join("; ") : null;
}

async function parseErrorResponse(res: Response): Promise<ApiClientError> {
  try {
    const body = (await res.json()) as Partial<ApiErrorEnvelope>;
    if (body?.error?.message) {
      const detailSummary = formatDetailMessages(body.error.details);
      const message =
        body.error.code === "validation_error" && detailSummary
          ? detailSummary
          : body.error.message;
      return new ApiClientError(
        message,
        body.error.code || `http_${res.status}`,
        res.status,
        body.error.request_id,
      );
    }
  } catch {
    // Non-JSON response fallback
  }
  return new ApiClientError(
    `Request failed with status ${res.status}`,
    `http_${res.status}`,
    res.status,
  );
}

async function safeFetch(input: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch {
    const hint =
      getRunningMode() === "server"
        ? `Ensure the backend server is reachable (${SERVER_BACKEND_ORIGIN}).`
        : "Ensure FastAPI is running on port 8000.";
    throw new ApiClientError(
      `Unable to reach the backend API. ${hint}`,
      "network_error",
      0,
    );
  }
}

async function tryRefreshTokens(): Promise<string | null> {
  const refreshToken = tokenStorage.getRefreshToken();
  if (!refreshToken) return null;

  try {
    const res = await safeFetch(`${getApiBaseUrl()}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!res.ok) {
      tokenStorage.clear();
      return null;
    }
    const data = (await res.json()) as AuthTokenResponse;
    tokenStorage.setTokens(data.access_token, data.refresh_token);
    return data.access_token;
  } catch {
    return null;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { auth?: boolean; retryOn401?: boolean } = {},
): Promise<T> {
  const { auth = false, retryOn401 = true, headers, ...fetchOptions } = options;
  const finalHeaders = new Headers(headers);
  if (
    !finalHeaders.has("Content-Type") &&
    fetchOptions.body &&
    !(typeof FormData !== "undefined" && fetchOptions.body instanceof FormData)
  ) {
    finalHeaders.set("Content-Type", "application/json");
  }

  if (auth) {
    const token = tokenStorage.getAccessToken();
    if (token) {
      finalHeaders.set("Authorization", `Bearer ${token}`);
    }
  }

  const response = await safeFetch(`${getApiBaseUrl()}${path}`, {
    ...fetchOptions,
    headers: finalHeaders,
  });

  if (response.status === 401 && auth && retryOn401) {
    const newAccessToken = await tryRefreshTokens();
    if (newAccessToken) {
      finalHeaders.set("Authorization", `Bearer ${newAccessToken}`);
      const retryResponse = await safeFetch(`${getApiBaseUrl()}${path}`, {
        ...fetchOptions,
        headers: finalHeaders,
      });
      if (retryResponse.ok) {
        if (retryResponse.status === 204) return undefined as T;
        return (await retryResponse.json()) as T;
      }
      throw await parseErrorResponse(retryResponse);
    }
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export const apiClient = {
  async register(payload: RegisterPayload): Promise<AuthTokenResponse> {
    const data = await apiRequest<AuthTokenResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    tokenStorage.setTokens(data.access_token, data.refresh_token);
    return data;
  },

  async login(payload: LoginPayload): Promise<AuthTokenResponse> {
    const data = await apiRequest<AuthTokenResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    tokenStorage.setTokens(data.access_token, data.refresh_token);
    return data;
  },

  async changePassword(
    payload: import("@/types/api").ChangePasswordPayload,
  ): Promise<AuthTokenResponse> {
    const data = await apiRequest<AuthTokenResponse>("/auth/change-password", {
      method: "POST",
      body: JSON.stringify(payload),
      auth: true,
    });
    tokenStorage.setTokens(data.access_token, data.refresh_token);
    return data;
  },

  async logout(): Promise<void> {
    const refreshToken = tokenStorage.getRefreshToken();
    try {
      if (refreshToken && tokenStorage.getAccessToken()) {
        await apiRequest<void>("/auth/logout", {
          method: "POST",
          auth: true,
          retryOn401: false,
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
      }
    } finally {
      tokenStorage.clear();
    }
  },

  getMe(): Promise<UserProfile> {
    return apiRequest<UserProfile>("/users/me", { auth: true });
  },

  updateMe(payload: { display_name?: string; email?: string | null }): Promise<UserProfile> {
    return apiRequest<UserProfile>("/users/me", {
      method: "PATCH",
      auth: true,
      body: JSON.stringify(payload),
    });
  },

  getPreferences(): Promise<UserPreferences> {
    return apiRequest<UserPreferences>("/users/me/preferences", { auth: true });
  },

  updatePreferences(payload: Partial<UserPreferences>): Promise<UserPreferences> {
    return apiRequest<UserPreferences>("/users/me/preferences", {
      method: "PATCH",
      auth: true,
      body: JSON.stringify(payload),
    });
  },

  getScriptures(): Promise<ScriptureItem[]> {
    return apiRequest<ScriptureItem[]>("/scriptures");
  },

  getChapters(scriptureId: string): Promise<ChapterItem[]> {
    return apiRequest<ChapterItem[]>(`/scriptures/${scriptureId}/chapters`);
  },

  getChapterVerses(
    chapterId: string,
    language: PreferredLanguage = "en",
  ): Promise<VerseSummaryItem[]> {
    return apiRequest<VerseSummaryItem[]>(
      `/chapters/${chapterId}/verses?language=${encodeURIComponent(language)}`,
    );
  },

  getVerseDetail(verseId: string): Promise<VerseDetailResponse> {
    return apiRequest<VerseDetailResponse>(`/verses/${verseId}`);
  },

  searchScriptures(
    query: string,
    language: PreferredLanguage = "en",
    limit = 15,
  ): Promise<SearchResponse> {
    const params = new URLSearchParams({
      q: query,
      language,
      limit: String(limit),
    });
    return apiRequest<SearchResponse>(`/scriptures/search?${params.toString()}`);
  },

  adminListSources(): Promise<SourceDocumentItem[]> {
    return apiRequest<SourceDocumentItem[]>("/admin/source-documents", {
      auth: true,
    });
  },

  adminListReviewVerses(
    statusFilter: "needs_review" | "verified" | "rejected" | "draft" = "needs_review",
  ): Promise<AdminVerseReviewItem[]> {
    return apiRequest<AdminVerseReviewItem[]>(
      `/admin/verses/review?status=${encodeURIComponent(statusFilter)}&limit=50`,
      { auth: true },
    );
  },

  adminVerifyVerse(
    verseId: string,
    statusValue: "verified" | "rejected" | "needs_review",
    notes?: string,
  ): Promise<AdminVerseReviewItem> {
    return apiRequest<AdminVerseReviewItem>(
      `/admin/verses/${verseId}/verification`,
      {
        method: "PATCH",
        auth: true,
        body: JSON.stringify({ status: statusValue, notes }),
      },
    );
  },

  adminRebuildEmbeddings(): Promise<RebuildEmbeddingsResponse> {
    return apiRequest<RebuildEmbeddingsResponse>("/admin/embeddings/rebuild", {
      method: "POST",
      auth: true,
      body: JSON.stringify({ languages: ["en", "hi", "hinglish"] }),
    });
  },

  askScripture(payload: ScriptureAskRequest): Promise<ScriptureAskResponse> {
    return apiRequest<ScriptureAskResponse>("/scriptures/ask", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  listConversations(limit = 30, offset = 0) {
    return apiRequest<import("@/types/api").PaginatedConversations>(
      `/conversations?limit=${limit}&offset=${offset}`,
      { auth: true },
    );
  },
  createConversation(payload: import("@/types/api").CreateConversationPayload = {}) {
    return apiRequest<import("@/types/api").ConversationItem>("/conversations", {
      method: "POST",
      body: JSON.stringify(payload),
      auth: true,
    });
  },
  getConversation(conversationId: string) {
    return apiRequest<import("@/types/api").ConversationItem>(
      `/conversations/${conversationId}`,
      { auth: true },
    );
  },
  updateConversation(
    conversationId: string,
    payload: import("@/types/api").UpdateConversationPayload,
  ) {
    return apiRequest<import("@/types/api").ConversationItem>(
      `/conversations/${conversationId}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
        auth: true,
      },
    );
  },
  deleteConversation(conversationId: string) {
    return apiRequest<void>(`/conversations/${conversationId}`, {
      method: "DELETE",
      auth: true,
    });
  },
  listConversationMessages(conversationId: string, limit = 50, offset = 0) {
    return apiRequest<import("@/types/api").PaginatedMessages>(
      `/conversations/${conversationId}/messages?limit=${limit}&offset=${offset}`,
      { auth: true },
    );
  },
  sendConversationMessageSync(
    conversationId: string,
    payload: import("@/types/api").CreateMessagePayload,
  ) {
    return apiRequest<import("@/types/api").MessageItem>(
      `/conversations/${conversationId}/messages`,
      {
        method: "POST",
        body: JSON.stringify({ ...payload, stream: false }),
        auth: true,
      },
    );
  },
  adminRetrievalDebug(query: string, language = "en") {
    const search = new URLSearchParams({ q: query, language });
    return apiRequest<import("@/types/api").RetrievalBundle>(
      `/admin/ai/retrieval-debug?${search.toString()}`,
      { auth: true },
    );
  },
  adminGetEvaluations(limit = 210) {
    return apiRequest<import("@/types/api").EvaluationSummary>(
      `/admin/ai/evaluations?limit=${limit}`,
      { auth: true },
    );
  },
  getTodayLesson(language?: PreferredLanguage, timezone?: string) {
    const search = new URLSearchParams();
    if (language) search.set("language", language);
    if (timezone) search.set("timezone", timezone);
    const qs = search.toString();
    return apiRequest<import("@/types/api").DailyLessonItem>(
      `/lessons/today${qs ? `?${qs}` : ""}`,
      { auth: true },
    );
  },
  listLessons(language?: PreferredLanguage, limit = 20, offset = 0) {
    const search = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
    });
    if (language) search.set("language", language);
    return apiRequest<import("@/types/api").PaginatedLessons>(
      `/lessons?${search.toString()}`,
      { auth: true },
    );
  },
  getLesson(lessonId: string) {
    return apiRequest<import("@/types/api").DailyLessonItem>(
      `/lessons/${lessonId}`,
      { auth: true },
    );
  },
  completeLesson(lessonId: string) {
    return apiRequest<import("@/types/api").LessonCompletionResponse>(
      `/lessons/${lessonId}/complete`,
      { method: "POST", auth: true },
    );
  },
  getLessonProgress() {
    return apiRequest<import("@/types/api").UserLessonProgressSummary>(
      "/users/me/lesson-progress",
      { auth: true },
    );
  },
  listBookmarks() {
    return apiRequest<import("@/types/api").BookmarkItem[]>(
      "/users/me/bookmarks",
      { auth: true },
    );
  },
  saveBookmark(payload: import("@/types/api").CreateBookmarkPayload) {
    return apiRequest<import("@/types/api").BookmarkItem>(
      "/users/me/bookmarks",
      {
        method: "POST",
        body: JSON.stringify(payload),
        auth: true,
      },
    );
  },
  deleteBookmark(verseId: string) {
    return apiRequest<void>(`/users/me/bookmarks/${verseId}`, {
      method: "DELETE",
      auth: true,
    });
  },
  listMemories() {
    return apiRequest<import("@/types/api").UserMemoryItem[]>(
      "/users/me/memories",
      { auth: true },
    );
  },
  createMemory(payload: import("@/types/api").CreateMemoryPayload) {
    return apiRequest<import("@/types/api").UserMemoryItem>(
      "/users/me/memories",
      {
        method: "POST",
        body: JSON.stringify(payload),
        auth: true,
      },
    );
  },
  updateMemory(
    memoryId: string,
    payload: import("@/types/api").UpdateMemoryPayload,
  ) {
    return apiRequest<import("@/types/api").UserMemoryItem>(
      `/users/me/memories/${memoryId}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
        auth: true,
      },
    );
  },
  deleteMemory(memoryId: string) {
    return apiRequest<void>(`/users/me/memories/${memoryId}`, {
      method: "DELETE",
      auth: true,
    });
  },
  updateMemorySettings(memoryEnabled: boolean) {
    return apiRequest<{ memory_enabled: boolean }>(
      "/users/me/memory-settings",
      {
        method: "PATCH",
        body: JSON.stringify({ memory_enabled: memoryEnabled }),
        auth: true,
      },
    );
  },
  adminListLessons(limit = 50, offset = 0) {
    return apiRequest<import("@/types/api").PaginatedLessons>(
      `/admin/lessons?limit=${limit}&offset=${offset}`,
      { auth: true },
    );
  },
  adminCreateLesson(payload: import("@/types/api").AdminCreateLessonPayload) {
    return apiRequest<import("@/types/api").DailyLessonItem>("/admin/lessons", {
      method: "POST",
      body: JSON.stringify(payload),
      auth: true,
    });
  },
  adminPublishLesson(
    lessonId: string,
    statusValue: import("@/types/api").LessonStatus,
  ) {
    return apiRequest<import("@/types/api").DailyLessonItem>(
      `/admin/lessons/${lessonId}/publish`,
      {
        method: "POST",
        body: JSON.stringify({ status: statusValue }),
        auth: true,
      },
    );
  },
  transcribeAudio(audioBlob: Blob, language: PreferredLanguage) {
    const formData = new FormData();
    const ext = audioBlob.type.includes("wav")
      ? "wav"
      : audioBlob.type.includes("ogg")
        ? "ogg"
        : audioBlob.type.includes("mp4")
          ? "m4a"
          : "webm";
    formData.append("audio", audioBlob, `recording.${ext}`);
    formData.append("language", language);
    return apiRequest<import("@/types/api").VoiceTranscribeResponse>("/voice/transcribe", {
      method: "POST",
      body: formData,
      auth: true,
    });
  },
  async synthesizeSpeech(
    payload: import("@/types/api").VoiceSynthesizePayload,
  ): Promise<Blob> {
    const sendSynth = (accessToken: string | null) =>
      safeFetch(`${getApiBaseUrl()}/voice/synthesize`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(payload),
      });

    let response = await sendSynth(tokenStorage.getAccessToken());
    if (response.status === 401) {
      const refreshed = await tryRefreshTokens();
      if (refreshed) {
        response = await sendSynth(refreshed);
      }
    }
    if (!response.ok) {
      throw await parseErrorResponse(response);
    }
    return response.blob();
  },
  getVoiceCapabilities() {
    return apiRequest<import("@/types/api").VoiceCapabilitiesResponse>(
      "/voice/capabilities",
    );
  },
  listPublicFeedback(
    category?: import("@/types/api").FeedbackCategory | null,
    limit = 30,
    offset = 0,
  ) {
    const params = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
    });
    if (category) params.set("category", category);
    return apiRequest<import("@/types/api").PublicFeedbackListResponse>(
      `/feedback?${params.toString()}`,
      { auth: Boolean(tokenStorage.getAccessToken()) },
    );
  },
  submitFeedback(payload: import("@/types/api").CreateFeedbackPayload) {
    return apiRequest<import("@/types/api").FeedbackItem>("/feedback", {
      method: "POST",
      body: JSON.stringify(payload),
      auth: Boolean(tokenStorage.getAccessToken()),
    });
  },
  listMyFeedback() {
    return apiRequest<import("@/types/api").FeedbackItem[]>("/feedback/mine", {
      auth: true,
    });
  },
  deleteFeedback(feedbackId: string) {
    return apiRequest<void>(`/feedback/${feedbackId}`, {
      method: "DELETE",
      auth: true,
    });
  },
  adminListFeedback(statusFilter?: import("@/types/api").FeedbackStatus) {
    const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : "";
    return apiRequest<import("@/types/api").FeedbackItem[]>(
      `/admin/feedback${qs}`,
      { auth: true },
    );
  },
  adminUpdateFeedback(
    feedbackId: string,
    payload: import("@/types/api").AdminUpdateFeedbackPayload,
  ) {
    return apiRequest<import("@/types/api").FeedbackItem>(
      `/admin/feedback/${feedbackId}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
        auth: true,
      },
    );
  },
};

export interface StreamConversationCallbacks {
  onMeta?: (data: import("@/types/api").StreamMetaEvent) => void;
  onDelta?: (data: import("@/types/api").StreamDeltaEvent) => void;
  onCitations?: (data: import("@/types/api").StreamCitationsEvent) => void;
  onSafety?: (data: import("@/types/api").SafetyAssessment) => void;
  onDone?: (data: import("@/types/api").StreamDoneEvent) => void;
  onError?: (data: import("@/types/api").StreamErrorEvent) => void;
}

export async function streamConversationMessage(
  conversationId: string,
  payload: import("@/types/api").CreateMessagePayload,
  callbacks: StreamConversationCallbacks,
  signal?: AbortSignal,
): Promise<void> {
  const sendFetch = (accessToken: string | null) =>
    fetch(`${getApiBaseUrl()}/conversations/${conversationId}/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify({ ...payload, stream: true }),
      signal,
    });

  let res: Response;
  try {
    res = await sendFetch(tokenStorage.getAccessToken());
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiClientError("Network error. Please check your connection.", "network_error", 0);
  }

  if (res.status === 401 && tokenStorage.getRefreshToken()) {
    try {
      const refreshRes = await fetch(`${getApiBaseUrl()}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: tokenStorage.getRefreshToken() }),
        signal,
      });
      if (refreshRes.ok) {
        const refreshed = (await refreshRes.json()) as {
          access_token: string;
          refresh_token: string;
        };
        tokenStorage.setTokens(refreshed.access_token, refreshed.refresh_token);
        res = await sendFetch(refreshed.access_token);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw err;
      }
    }
  }

  if (!res.ok) {
    let code = "stream_error";
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as {
        error?: { code?: string; message?: string };
      };
      if (body.error?.code) code = body.error.code;
      if (body.error?.message) message = body.error.message;
    } catch {
      // ignore non-JSON error body
    }
    throw new ApiClientError(message, code, res.status);
  }

  if (!res.body) {
    throw new ApiClientError("Streaming response body missing.", "stream_missing_body", 500);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const dispatchBlock = (block: string) => {
    const lines = block.split(/\r?\n/);
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return;
    const rawData = dataLines.join("\n");
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      return;
    }
    switch (eventName) {
      case "meta":
        callbacks.onMeta?.(parsed as import("@/types/api").StreamMetaEvent);
        break;
      case "delta":
        callbacks.onDelta?.(parsed as import("@/types/api").StreamDeltaEvent);
        break;
      case "citations":
        callbacks.onCitations?.(parsed as import("@/types/api").StreamCitationsEvent);
        break;
      case "safety":
        callbacks.onSafety?.(parsed as import("@/types/api").SafetyAssessment);
        break;
      case "done":
        callbacks.onDone?.(parsed as import("@/types/api").StreamDoneEvent);
        break;
      case "error":
        callbacks.onError?.(parsed as import("@/types/api").StreamErrorEvent);
        break;
      default:
        break;
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = parts.pop() ?? "";
      for (const part of parts) {
        if (part.trim()) {
          dispatchBlock(part);
        }
      }
    }
    if (buffer.trim()) {
      dispatchBlock(buffer);
    }
  } finally {
    reader.releaseLock();
  }
}
