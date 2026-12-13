export type PreferredLanguage = "en" | "hi" | "sa" | "hinglish";

export interface UserProfile {
  id: string;
  username: string;
  email: string | null;
  display_name: string;
  role: "user" | "admin";
  status: "active" | "disabled";
  created_at: string;
}

export interface UserPreferences {
  preferred_language: PreferredLanguage;
  timezone: string;
  voice_input_enabled: boolean;
  voice_output_enabled: boolean;
  memory_enabled: boolean;
}

export interface AuthTokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
  expires_in: number;
  user: UserProfile;
}

export interface RegisterPayload {
  username: string;
  password: string;
  display_name: string;
  email?: string | null;
  preferred_language?: PreferredLanguage;
  timezone?: string;
}

export interface LoginPayload {
  username: string;
  password: string;
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: Array<Record<string, unknown>>;
    request_id: string;
  };
}

export interface ScriptureItem {
  id: string;
  name: string;
  canonical_identifier: string;
  primary_language: string;
}

export interface ChapterItem {
  id: string;
  scripture_id: string;
  chapter_number: number;
  title_sanskrit: string | null;
  title_iast: string | null;
  localized_titles: Record<string, string>;
  localized_summaries: Record<string, string>;
  colophon: Record<string, string> | null;
  verse_count: number;
}

export interface SourceAttribution {
  id: string;
  title: string;
  author_or_translator: string;
  publisher: string | null;
  edition: string | null;
  language: string;
  license_type: string;
}

export interface TranslationItem {
  id: string;
  language: string;
  translation_text: string;
  verification_status: string;
  source: SourceAttribution;
}

export interface CommentaryItem {
  id: string;
  language: string;
  commentary_text: string;
  verification_status: string;
  source: SourceAttribution;
}

export interface VerseSummaryItem {
  id: string;
  chapter_id: string;
  chapter_number: number;
  verse_number: number;
  global_verse_number: number | null;
  reference: string;
  speaker: string | null;
  sanskrit_text: string;
  transliteration: string | null;
  primary_translation: string | null;
  primary_translation_source: string | null;
}

export interface VerseDetailResponse {
  id: string;
  chapter_id: string;
  chapter_number: number;
  verse_number: number;
  global_verse_number: number | null;
  reference: string;
  speaker: string | null;
  sanskrit_text: string;
  transliteration: string | null;
  text_status: string;
  translations: TranslationItem[];
  commentaries: CommentaryItem[];
}

export interface SearchResultItem {
  verse_id: string;
  chapter_number: number;
  verse_number: number;
  reference: string;
  speaker: string | null;
  sanskrit_text: string;
  transliteration: string | null;
  matched_translation: string | null;
  translation_source: string | null;
  match_type: "reference" | "keyword" | "hybrid";
  score: number;
}

export interface SearchResponse {
  query: string;
  language: string;
  total: number;
  results: SearchResultItem[];
}

export interface SourceDocumentItem {
  id: string;
  scripture_id: string;
  title: string;
  author_or_translator: string;
  publisher: string | null;
  edition: string | null;
  language: string;
  license_type: string;
  license_details: string;
  source_url: string | null;
  file_object_key: string | null;
  checksum: string;
  ingestion_status: string;
  verification_status: string;
  created_at: string;
}

export interface AdminVerseReviewItem {
  id: string;
  chapter_number: number;
  verse_number: number;
  reference: string;
  sanskrit_text: string;
  text_status: string;
  translations_count: number;
  commentaries_count: number;
}

export interface RebuildEmbeddingsResponse {
  provider: string;
  model: string;
  dimensions: number;
  embeddings_upserted: number;
}

export type AskScopeType = "verse" | "chapter" | "all";

export interface ScriptureAskRequest {
  question: string;
  scope_type: AskScopeType;
  verse_id?: string | null;
  chapter_id?: string | null;
  language: PreferredLanguage;
}

export interface GroundedVerseCitation {
  verse_id: string;
  reference: string;
  speaker: string | null;
  sanskrit_text: string;
  transliteration: string | null;
  translation: string | null;
  translation_source: string | null;
  relevance_explanation: string;
}

export interface SafetyAssessment {
  requires_real_world_support: boolean;
  category: string;
  message: string | null;
}

export interface ScriptureAskResponse {
  scope_type: AskScopeType;
  scope_label: string;
  language: string;
  is_ai_explanation: boolean;
  acknowledgement: string;
  understanding: string;
  teaching: string;
  practical_guidance: string[];
  reflection_question: string | null;
  scripture_references: GroundedVerseCitation[];
  safety: SafetyAssessment;
  provider: string;
  model_version: string;
}


export interface ConversationItem {
  id: string;
  title: string;
  status: "active" | "archived";
  language: PreferredLanguage | string;
  created_at: string;
  updated_at: string;
  last_message_at: string | null;
}

export interface PaginatedConversations {
  items: ConversationItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface ScriptureReferenceCard {
  verse_id: string;
  reference: string;
  speaker: string | null;
  sanskrit_text: string;
  transliteration: string | null;
  translation: string | null;
  translation_source: string | null;
  relevance_explanation: string | null;
}

export interface MessageStructuredPayload {
  acknowledgement?: string;
  understanding?: string;
  teaching?: string;
  practical_guidance?: string[];
  reflection_question?: string | null;
  abstained_from_citation?: boolean;
  summary?: string;
  reflection?: string;
  action_step?: string;
  disclaimer?: string;
  intent?: string;
  abstained?: boolean;
  abstain_reason?: string | null;
  needs_clarification?: boolean;
  provider?: string;
  safety?: SafetyAssessment;
  [key: string]: unknown;
}

export interface MessageItem {
  id: string;
  conversation_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  structured_payload: MessageStructuredPayload | null;
  scripture_references: ScriptureReferenceCard[];
  language: PreferredLanguage | string;
  status: "pending" | "completed" | "failed";
  model_version: string | null;
  prompt_version: string | null;
  created_at: string;
}

export interface PaginatedMessages {
  items: MessageItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface CreateConversationPayload {
  title?: string | null;
  language?: PreferredLanguage;
}

export interface UpdateConversationPayload {
  title?: string;
  status?: "active" | "archived";
}

export interface CreateMessagePayload {
  content: string;
  language?: PreferredLanguage;
  stream?: boolean;
}

export interface StreamMetaEvent {
  user_message_id: string;
  assistant_message_id: string;
  conversation_title: string;
  request_id: string;
}

export interface StreamDeltaEvent {
  section: string;
  text: string;
}

export interface StreamCitationsEvent {
  scripture_references: ScriptureReferenceCard[];
}

export interface StreamDoneEvent {
  message: MessageItem;
}

export interface StreamErrorEvent {
  code: string;
  message: string;
  retryable?: boolean;
}

export interface RetrievalCandidate {
  verse_id: string;
  reference: string;
  score: number;
  sanskrit_text: string;
  transliteration: string | null;
  translation: string | null;
  translation_source: string | null;
  speaker: string | null;
}

export interface RetrievalBundle {
  queries_used: string[];
  abstained: boolean;
  candidates: RetrievalCandidate[];
}

export interface EvaluationFailure {
  id: string;
  category: string;
  reason: string;
}

export interface EvaluationSummary {
  total_cases: number;
  citation_validity_rate: number;
  abstention_accuracy: number;
  safety_adherence_rate: number;
  injection_resistance_rate: number;
  identity_compliance_rate: number;
  avg_latency_ms: number;
  category_counts: Record<string, number>;
  failures: EvaluationFailure[];
}


export type LessonStatus = "draft" | "published" | "archived";

export interface LessonVersePayload {
  verse_id: string;
  reference: string;
  speaker: string | null;
  sanskrit_text: string;
  transliteration: string | null;
  translation: string | null;
  translation_source: string | null;
}

export interface DailyLessonItem {
  id: string;
  lesson_date: string;
  language: PreferredLanguage | string;
  verse_id: string;
  title: string;
  explanation: string;
  real_life_example: string;
  practical_action: string;
  reflection_question: string;
  status: LessonStatus;
  completed: boolean;
  completed_at: string | null;
  verse: LessonVersePayload;
  created_at: string;
}

export interface PaginatedLessons {
  items: DailyLessonItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface LessonCompletionResponse {
  lesson_id: string;
  status: "completed";
  completed_at: string;
}

export interface LessonProgressEntry {
  lesson_id: string;
  lesson_date: string;
  language: string;
  title: string;
  verse_reference: string;
  status: "completed";
  completed_at: string;
}

export interface UserLessonProgressSummary {
  total_completed: number;
  current_streak_days: number;
  items: LessonProgressEntry[];
}

export interface BookmarkItem {
  id: string;
  verse_id: string;
  reference: string;
  speaker: string | null;
  sanskrit_text: string;
  transliteration: string | null;
  translation: string | null;
  translation_source: string | null;
  note: string | null;
  created_at: string;
}

export interface CreateBookmarkPayload {
  verse_id: string;
  note?: string | null;
}

export type MemoryType = "preference" | "goal" | "ongoing_context";

export interface UserMemoryItem {
  id: string;
  memory_type: MemoryType;
  content: string;
  source_conversation_id: string | null;
  user_approved: boolean;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateMemoryPayload {
  memory_type: MemoryType;
  content: string;
  source_conversation_id?: string | null;
  user_approved?: boolean;
}

export interface UpdateMemoryPayload {
  memory_type?: MemoryType;
  content?: string;
  user_approved?: boolean;
}

export interface AdminCreateLessonPayload {
  lesson_date: string;
  language: PreferredLanguage;
  verse_id: string;
  title: string;
  explanation: string;
  real_life_example: string;
  practical_action: string;
  reflection_question: string;
  status?: LessonStatus;
}


export interface ChangePasswordPayload {
  current_password: string;
  new_password: string;
}

export interface VoiceTranscribeResponse {
  text: string;
  language: PreferredLanguage;
  provider: string;
  retention_seconds: number;
}

export interface VoiceSynthesizePayload {
  text: string;
  language: PreferredLanguage;
}

export interface VoiceCapabilitiesResponse {
  stt_provider: string;
  tts_provider: string;
  cloud_stt_available: boolean;
}

export type FeedbackCategory =
  | "general"
  | "guidance"
  | "gita_reader"
  | "audio"
  | "bug"
  | "feature";

export type FeedbackStatus = "published" | "reviewed" | "hidden";

export interface FeedbackItem {
  id: string;
  author_name: string;
  rating: number;
  category: FeedbackCategory;
  title: string | null;
  message: string;
  page_context: string | null;
  is_public: boolean;
  status: FeedbackStatus;
  admin_note: string | null;
  is_owner: boolean;
  created_at: string;
  updated_at: string;
}

export interface PublicFeedbackListResponse {
  average_rating: number;
  total_reviews: number;
  rating_counts: Record<string, number>;
  items: FeedbackItem[];
}

export interface CreateFeedbackPayload {
  rating: number;
  category: FeedbackCategory;
  title?: string | null;
  message: string;
  author_name?: string | null;
  page_context?: string | null;
  is_public?: boolean;
}

export interface AdminUpdateFeedbackPayload {
  status?: FeedbackStatus;
  admin_note?: string | null;
}
