"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { apiClient, ApiClientError, tokenStorage } from "@/lib/api";
import type { PreferredLanguage } from "@/types/api";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  }
}

const VOICE_STOP_EVENT = "sps:voice-stop-all";
type MicMode = "auto" | "en" | "hi" | "ai";

let cachedCloudSttPromise: Promise<boolean> | null = null;

async function checkCloudSttAvailable(): Promise<boolean> {
  if (!tokenStorage.getAccessToken()) return false;
  if (!cachedCloudSttPromise) {
    cachedCloudSttPromise = apiClient
      .getVoiceCapabilities()
      .then((res) => Boolean(res.cloud_stt_available))
      .catch(() => false);
  }
  return cachedCloudSttPromise;
}

export function mapLanguageToSpeechLocale(language: PreferredLanguage): string {
  switch (language) {
    case "hi":
      return "hi-IN";
    case "sa":
      return "sa-IN";
    case "hinglish":
      return "hi-IN";
    case "en":
    default:
      return "en-IN";
  }
}

const HINGLISH_MARKERS = new Set([
  "aap", "aapka", "aapko", "aapke", "mujhe", "muje", "hum", "hume", "humein",
  "kya", "kaise", "kyon", "kyunki", "hai", "hain", "nahi", "nahin", "karna",
  "karne", "karein", "karen", "chahiye", "mann", "karm", "shlok", "dukh",
  "sukh", "samajh", "samajhna", "rakhna", "rakhein", "bura", "buraai", "acha",
  "achha", "accha", "bhalai", "apne", "apna", "dusro", "dusre", "duniya",
  "jeevan", "parantu", "lekin", "jab", "tab", "bhi", "sirf", "mein", "lagta",
  "milta", "milti", "sakta", "sakti", "shanti", "shaant", "swabhav", "swabhavik",
  "sandarbh", "vyavahar", "apeksha", "pratikriya", "anubhav", "manushya", "phal",
]);

const HINGLISH_TO_DEVANAGARI: Record<string, string> = {
  aap: "आप", aapka: "आपका", aapke: "आपके", aapki: "आपकी", aapko: "आपको",
  yeh: "यह", ye: "ये", yehi: "यही", yahi: "यही", woh: "वह", vo: "वो",
  mujhe: "मुझे", muje: "मुझे", mujhko: "मुझको", mera: "मेरा", meri: "मेरी", mere: "मेरे",
  hum: "हम", hume: "हमें", humein: "हमें", humara: "हमारा", hamara: "हमारा",
  tum: "तुम", tumhe: "तुम्हें", tumhara: "तुम्हारा", main: "मैं",
  sab: "सब", sabhi: "सभी", sabse: "सबसे", kuch: "कुछ", kuchh: "कुछ", koi: "कोई", kisi: "किसी",
  kya: "क्या", kaise: "कैसे", kaisa: "कैसा", kaisi: "कैसी", kyon: "क्यों", kyo: "क्यों",
  kyunki: "क्योंकि", kyuki: "क्योंकि", kab: "कब", kahan: "कहाँ", kaun: "कौन", kitna: "कितना",
  hai: "है", hain: "हैं", ho: "हो", hota: "होता", hoti: "होती", hote: "होते",
  hoga: "होगा", hogi: "होगी", hua: "हुआ", hui: "हुई", hue: "हुए",
  tha: "था", thi: "थी", the: "थे", nahi: "नहीं", nahin: "नहीं", na: "न", mat: "मत",
  kar: "कर", karo: "करो", karna: "करना", karne: "करने", karni: "करनी",
  karein: "करें", karen: "करें", karta: "करता", karti: "करती", karte: "करते",
  kiya: "किया", kiye: "किये", karke: "करके",
  chahiye: "चाहिए", chaiye: "चाहिए", sakta: "सकता", sakti: "सकती", sakte: "सकते",
  milta: "मिलता", milti: "मिलती", milte: "मिलते", milega: "मिलेगा",
  lagta: "लगता", lagti: "लगती", lagte: "लगते",
  jaata: "जाता", jata: "जाता", jaate: "जाते", jaati: "जाती",
  rehta: "रहता", rehti: "रहती", rehte: "रहते", rahega: "रहेगा",
  rakhein: "रखें", rakhna: "रखना", rakho: "रखो", rakhta: "रखता",
  samajhna: "समझना", samajh: "समझ", samjhein: "समझें", samjho: "समझो",
  soch: "सोच", sochna: "सोचना", sochein: "सोचें",
  bolna: "बोलना", bolein: "बोलें", kehna: "कहना", sunna: "सुनना",
  dekhna: "देखना", dekhein: "देखें", aana: "आना", jaana: "जाना", jana: "जाना",
  dena: "देना", lena: "लेना", banaye: "बनाए", banana: "बनाना",
  mann: "मन", man: "मन", dil: "दिल", dimag: "दिमाग",
  jeevan: "जीवन", jivan: "जीवन", duniya: "दुनिया", log: "लोग", logon: "लोगों",
  dusro: "दूसरों", dusron: "दूसरों", dusre: "दूसरे", doosro: "दूसरों",
  apna: "अपना", apne: "अपने", apni: "अपनी", khud: "खुद", swayam: "स्वयं",
  saath: "साथ", sath: "साथ", bina: "बिना", baad: "बाद", pehle: "पहले", pahle: "पहले",
  andar: "अंदर", bahar: "बाहर", upar: "ऊपर", neeche: "नीचे", paas: "पास",
  jab: "जब", tab: "तब", agar: "अगर", yadi: "यदि", lekin: "लेकिन", magar: "मगर",
  par: "पर", parantu: "परंतु", phir: "फिर", fir: "फिर", bhi: "भी", hi: "ही", toh: "तो", to: "तो",
  sirf: "सिर्फ", kewal: "केवल", keval: "केवल", bas: "बस", bilkul: "बिल्कुल",
  bahut: "बहुत", zyada: "ज़्यादा", kam: "कम", theek: "ठीक", thik: "ठीक",
  acha: "अच्छा", achha: "अच्छा", accha: "अच्छा", bura: "बुरा", buraai: "बुराई", burai: "बुराई",
  bhalai: "भलाई", bhala: "भला", sahi: "सही", galat: "गलत",
  dukh: "दुख", dukhi: "दुखी", sukh: "सुख", sukhi: "सुखी",
  shanti: "शांति", shaanti: "शांति", shaant: "शांत", shant: "शांत", sthir: "स्थिर",
  krodh: "क्रोध", gussa: "गुस्सा", dar: "डर", darr: "डर", chinta: "चिंता", bhay: "भय",
  prem: "प्रेम", pyaar: "प्यार", karm: "कर्म", karma: "कर्म", dharm: "धर्म", dharma: "धर्म",
  bhakti: "भक्ति", gyan: "ज्ञान", gyaan: "ज्ञान", yog: "योग", yoga: "योग",
  shlok: "श्लोक", shloka: "श्लोक", gita: "गीता", geeta: "गीता",
  bhagavad: "भगवद्", bhagwad: "भगवद्", krishna: "कृष्ण", arjun: "अर्जुन", arjuna: "अर्जुन",
  ishwar: "ईश्वर", bhagwan: "भगवान", atma: "आत्मा", aatma: "आत्मा",
  buddhi: "बुद्धि", vivek: "विवेक", phal: "फल", fal: "फल",
  asli: "असली", sach: "सच", jhooth: "झूठ", asha: "आशा", aasha: "आशा",
  umeed: "उम्मीद", ummeed: "उम्मीद", vishwas: "विश्वास", bharosa: "भरोसा",
  prayas: "प्रयास", koshish: "कोशिश", sandarbh: "संदर्भ", vishesh: "विशेष",
  sthiti: "स्थिति", vyavahar: "व्यवहार", swabhav: "स्वभाव", swabhavik: "स्वाभाविक",
  swarth: "स्वार्थ", apeksha: "अपेक्षा", pratikriya: "प्रतिक्रिया", anubhav: "अनुभव",
  manushya: "मनुष्य", aam: "आम", uplabdh: "उपलब्ध", mahatva: "महत्व",
  liye: "लिए", liya: "लिया", diya: "दिया", mein: "में", me: "में",
  se: "से", ko: "को", ka: "का", ki: "की", ke: "के", aur: "और", ya: "या",
  ek: "एक", badle: "बदले", prati: "प्रति", taaki: "ताकि", taki: "ताकि",
  isliye: "इसलिए", isiliye: "इसीलिए", waise: "वैसे", jaise: "जैसे", wahi: "वही",
  har: "हर", roz: "रोज़", aaj: "आज", kal: "कल", abhi: "अभी", ab: "अब",
  hamesha: "हमेशा", kabhi: "कभी", zaroor: "ज़रूर", jarur: "ज़रूर",
  // Common English words appearing inside Hinglish guidance so Hindi voice reads naturally
  stress: "स्ट्रेस", focus: "फोकस", focused: "फोकस्ड", practical: "प्रैक्टिकल",
  steps: "स्टेप्स", step: "स्टेप", reflect: "रिफ्लेक्ट", balance: "बैलेंस",
  control: "कंट्रोल", anxiety: "एंग्ज़ायटी", peaceful: "पीसफुल",
  mind: "माइंड", action: "एक्शन", duty: "ड्यूटी", career: "करियर",
  result: "रिज़ल्ट", results: "रिज़ल्ट्स", work: "वर्क", calm: "काम",
  today: "टुडे", positive: "पॉज़िटिव", negative: "नेगेटिव",
};

export function detectSpeechLanguage(
  text: string,
  declaredLanguage: PreferredLanguage,
): PreferredLanguage {
  if (/[\u0900-\u097F]/.test(text)) {
    return declaredLanguage === "sa" ? "sa" : "hi";
  }
  if (declaredLanguage === "hi" || declaredLanguage === "hinglish" || declaredLanguage === "sa") {
    return declaredLanguage;
  }
  const words = text.toLowerCase().match(/[a-z]+/g) || [];
  let matches = 0;
  for (const w of words) {
    if (HINGLISH_MARKERS.has(w)) {
      matches += 1;
      if (matches >= 2) return "hinglish";
    }
  }
  return declaredLanguage;
}

export function transliterateHinglishForSpeech(text: string): string {
  return text.replace(/[A-Za-z]+/g, (word) => {
    const mapped = HINGLISH_TO_DEVANAGARI[word.toLowerCase()];
    return mapped ?? word;
  });
}

export function mapLanguageToSttLocale(language: PreferredLanguage): string {
  switch (language) {
    case "hi":
    case "hinglish":
    case "sa":
      return "hi-IN";
    case "en":
    default:
      return "en-IN";
  }
}

function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function splitSpeechChunks(text: string, maxLen = 200): string[] {
  const cleaned = cleanTextForSpeech(text);
  if (!cleaned) return [];
  const sentences = cleaned
    .split(/(?<=[.!?।॥])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if (sentence.length > maxLen) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      const subParts = sentence.split(/(?<=[,;:])\s+/);
      for (const part of subParts) {
        if (current && current.length + 1 + part.length > maxLen) {
          chunks.push(current);
          current = part;
        } else {
          current = current ? `${current} ${part}` : part;
        }
      }
      continue;
    }
    if (current && current.length + 1 + sentence.length > maxLen) {
      chunks.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current) chunks.push(current);
  return chunks.length > 0 ? chunks : [cleaned];
}

export function scoreSpeechVoice(
  voice: Pick<SpeechSynthesisVoice, "name" | "lang" | "localService">,
  language: PreferredLanguage,
): number {
  const lang = (voice.lang || "").toLowerCase();
  const name = (voice.name || "").toLowerCase();
  const preferredLangs =
    language === "hi"
      ? ["hi-in", "hi"]
      : language === "sa"
        ? ["sa-in", "hi-in", "hi"]
        : language === "hinglish"
          ? ["hi-in", "hi", "en-in"]
          : ["en-in", "en-gb", "en-us", "en"];

  let langScore = 0;
  for (let i = 0; i < preferredLangs.length; i += 1) {
    const tag = preferredLangs[i];
    const isIndicMatch = lang === tag || lang.startsWith(`${tag.split("-")[0]}-`) || lang === tag.split("-")[0];
    if (!isIndicMatch) continue;

    if (language === "hi" || language === "sa" || language === "hinglish") {
      // Strictly prioritize Hindi/Indic voices ahead of en-IN so Hinglish/Hindi uses an Indian Hindi voice.
      langScore = lang === tag ? 320 - i * 80 : 240 - i * 70;
    } else {
      langScore = lang === tag ? 100 - i * 10 : 60 - i * 8;
    }
    break;
  }
  if (langScore === 0) return -1;

  let qualityScore = 0;
  if (name.includes("natural") || name.includes("neural") || name.includes("online")) {
    qualityScore += 150;
  }
  if (name.includes("google")) {
    qualityScore += 110;
  }
  if (voice.localService === false) {
    qualityScore += 50;
  }
  if (
    /neerja|swara|prabhat|madhur|aria|jenny|sonia|samantha|lekha|veena|kajal|aditi|rishi|uk english female|daniel/.test(
      name,
    )
  ) {
    qualityScore += 25;
  }
  if (/desktop|espeak|festival|\bdavid\b|\bzira\b|\bmark\b|\bravi\b|\bhemant\b/.test(name)) {
    qualityScore -= 40;
  }
  return langScore + qualityScore;
}

export function pickVoice(
  voices: SpeechSynthesisVoice[],
  language: PreferredLanguage,
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;
  let best: SpeechSynthesisVoice | null = null;
  let bestScore = -1;
  for (const voice of voices) {
    const score = scoreSpeechVoice(voice, language);
    if (score > bestScore) {
      bestScore = score;
      best = voice;
    }
  }
  // Never fall back to an unrelated English voices[0] (e.g. Microsoft David) when Hindi/Sanskrit wasn't found.
  return best;
}

async function waitForVoices(synth: SpeechSynthesis): Promise<SpeechSynthesisVoice[]> {
  const existing = synth.getVoices();
  if (existing.length > 0) return existing;
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      synth.removeEventListener?.("voiceschanged", done);
      resolve(synth.getVoices());
    };
    synth.addEventListener?.("voiceschanged", done);
    setTimeout(done, 350);
  });
}

interface MicButtonProps {
  language: PreferredLanguage;
  enabled?: boolean;
  disabled?: boolean;
  onTranscript: (text: string) => void;
  onError?: (message: string) => void;
  className?: string;
  compact?: boolean;
}

export function MicButton({
  language,
  enabled = true,
  disabled = false,
  onTranscript,
  onError,
  className = "",
  compact = false,
}: MicButtonProps) {
  const [status, setStatus] = useState<"idle" | "listening" | "transcribing">(
    "idle",
  );
  const [recordingWithMedia, setRecordingWithMedia] = useState(false);
  const [micMode, setMicMode] = useState<MicMode>("auto");
  const [cloudSttReady, setCloudSttReady] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (!tokenStorage.getAccessToken()) return;
    let cancelled = false;
    void checkCloudSttAvailable().then((ready) => {
      if (!cancelled) setCloudSttReady(ready);
    });
    return () => {
      cancelled = true;
    };
  }, [language]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  function stopTracks() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  function resolveEffectiveMode(): {
    useCloudStt: boolean;
    sttLocale: string;
    transcribeLang: PreferredLanguage;
    badgeLabel: string;
  } {
    if (micMode === "ai" && cloudSttReady) {
      return {
        useCloudStt: true,
        sttLocale: mapLanguageToSttLocale(language),
        transcribeLang: language === "en" ? "hinglish" : language,
        badgeLabel: "EN+HI",
      };
    }
    if (micMode === "hi") {
      return {
        useCloudStt: false,
        sttLocale: "hi-IN",
        transcribeLang: "hi",
        badgeLabel: "HI",
      };
    }
    if (micMode === "en") {
      return {
        useCloudStt: false,
        sttLocale: "en-IN",
        transcribeLang: "en",
        badgeLabel: "EN",
      };
    }
    // Auto mode: use bilingual AI STT for Hinglish (or when logged-in cloud STT is ready for Hinglish),
    // and map Hinglish/Hindi/Sanskrit browser STT to hi-IN so Hindi words are never dropped.
    if (language === "hinglish" && cloudSttReady) {
      return {
        useCloudStt: true,
        sttLocale: "hi-IN",
        transcribeLang: "hinglish",
        badgeLabel: "EN+HI",
      };
    }
    const sttLocale = mapLanguageToSttLocale(language);
    return {
      useCloudStt: false,
      sttLocale,
      transcribeLang: language,
      badgeLabel: sttLocale === "hi-IN" ? "HI" : "EN",
    };
  }

  const effective = resolveEffectiveMode();

  function cycleMicMode() {
    if (status !== "idle" || disabled || !enabled) return;
    const order: MicMode[] = cloudSttReady
      ? ["auto", "hi", "en", "ai"]
      : ["auto", "hi", "en"];
    const nextIdx = (order.indexOf(micMode) + 1) % order.length;
    setMicMode(order[nextIdx]);
  }

  async function startMediaRecorderFallback(transcribeLang: PreferredLanguage) {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      onError?.("Voice input is not supported in this browser.");
      setStatus("idle");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const preferredMime = MediaRecorder.isTypeSupported(
        "audio/webm;codecs=opus",
      )
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "";
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        stopTracks();
        setRecordingWithMedia(false);
        const blobType = recorder.mimeType || "audio/webm";
        const audioBlob = new Blob(chunksRef.current, { type: blobType });
        chunksRef.current = [];
        if (audioBlob.size === 0) {
          setStatus("idle");
          return;
        }
        setStatus("transcribing");
        try {
          const res = await apiClient.transcribeAudio(audioBlob, transcribeLang);
          if (res.text.trim()) {
            onTranscript(res.text.trim());
          }
        } catch (err) {
          const msg =
            err instanceof ApiClientError
              ? err.message
              : "Could not transcribe voice recording. Please try typing instead.";
          onError?.(msg);
        } finally {
          setStatus("idle");
        }
      };

      recorderRef.current = recorder;
      recorder.start();
      setRecordingWithMedia(true);
      setStatus("listening");
    } catch {
      stopTracks();
      setRecordingWithMedia(false);
      setStatus("idle");
      onError?.("Microphone permission was denied or no microphone was found.");
    }
  }

  function handleClick() {
    if (!enabled) {
      onError?.("Voice input is disabled in your Settings.");
      return;
    }
    if (disabled) return;

    if (status === "listening") {
      recognitionRef.current?.stop();
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      } else {
        setStatus("idle");
      }
      return;
    }
    if (status === "transcribing") return;

    if (effective.useCloudStt) {
      void startMediaRecorderFallback(effective.transcribeLang);
      return;
    }

    const SpeechCtor =
      typeof window !== "undefined"
        ? window.SpeechRecognition || window.webkitSpeechRecognition
        : undefined;

    if (SpeechCtor) {
      try {
        const recognition = new SpeechCtor();
        recognition.lang = effective.sttLocale;
        recognition.interimResults = false;
        recognition.continuous = false;
        recognition.maxAlternatives = 1;

        recognition.onresult = (event) => {
          const transcript = event.results?.[0]?.[0]?.transcript?.trim();
          if (transcript) {
            onTranscript(transcript);
          }
        };

        recognition.onerror = (event) => {
          recognitionRef.current = null;
          setStatus("idle");
          if (
            event.error === "not-allowed" ||
            event.error === "service-not-allowed"
          ) {
            onError?.("Microphone permission was denied in the browser.");
          } else if (
            event.error === "network" ||
            event.error === "audio-capture"
          ) {
            void startMediaRecorderFallback(effective.transcribeLang);
          } else if (
            event.error &&
            event.error !== "aborted" &&
            event.error !== "no-speech"
          ) {
            onError?.(`Voice input stopped (${event.error}).`);
          }
        };

        recognition.onend = () => {
          recognitionRef.current = null;
          setStatus((prev) => (prev === "listening" ? "idle" : prev));
        };

        recognitionRef.current = recognition;
        setRecordingWithMedia(false);
        setStatus("listening");
        recognition.start();
        return;
      } catch {
        recognitionRef.current = null;
      }
    }

    void startMediaRecorderFallback(effective.transcribeLang);
  }

  const label =
    status === "listening"
      ? recordingWithMedia
        ? "Tap to stop recording"
        : "Stop listening"
      : status === "transcribing"
        ? "Transcribing audio"
        : enabled
          ? "Speak question"
          : "Voice input disabled in Settings";

  return (
    <div className={`inline-flex items-stretch ${className}`}>
      <button
        type="button"
        onClick={handleClick}
        disabled={disabled || status === "transcribing" || !enabled}
        suppressHydrationWarning
        aria-label={label}
        title={`${label} (${effective.badgeLabel})`}
        className={`inline-flex items-center justify-center gap-1.5 border px-3 py-2 text-xs font-medium transition ${
          compact ? "rounded-xl" : "rounded-l-xl border-r-0"
        } ${
          status === "listening"
            ? "border-red-300 bg-red-50 text-red-700 animate-pulse"
            : !enabled
              ? "cursor-not-allowed border-stone-200 bg-stone-50 text-stone-400"
              : "border-stone-300 bg-white text-stone-700 hover:border-amber-400 hover:bg-amber-50 hover:text-amber-900"
        }`}
      >
        <span aria-hidden="true" className="inline-flex items-center">
          {status === "listening" ? (
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor">
              <rect x="6" y="6" width="12" height="12" rx="2" />
            </svg>
          ) : status === "transcribing" ? (
            <svg
              className="h-3.5 w-3.5 animate-spin"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
            >
              <path d="M21 12a9 9 0 1 1-6.219-8.56" strokeLinecap="round" />
            </svg>
          ) : (
            <svg
              className="h-3.5 w-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" x2="12" y1="19" y2="22" />
            </svg>
          )}
        </span>
        {!compact && (
          <span>
            {status === "listening"
              ? recordingWithMedia
                ? "Tap Stop"
                : "Listening..."
              : status === "transcribing"
                ? "Transcribing..."
                : "Speak"}
          </span>
        )}
      </button>
      {!compact && (
        <button
          type="button"
          onClick={cycleMicMode}
          disabled={disabled || status !== "idle" || !enabled}
          suppressHydrationWarning
          aria-label={`Switch mic listening language (current: ${effective.badgeLabel})`}
          title="Switch mic language: HI (Hindi/Hinglish), EN (English), or EN+HI (Bilingual AI)"
          className="inline-flex items-center rounded-r-xl border border-stone-300 bg-stone-50 px-2 py-2 text-[11px] font-bold text-amber-900 transition hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {effective.badgeLabel}
        </button>
      )}
    </div>
  );
}

interface SpeakButtonProps {
  text: string;
  language: PreferredLanguage;
  enabled?: boolean;
  label?: string;
  stopLabel?: string;
  compact?: boolean;
  className?: string;
}

const SPEECH_RATE_OPTIONS = [0.75, 0.85, 1.0] as const;
const SPEECH_RATE_KEY = "sps_voice_rate_v1";

export function SpeakButton({
  text,
  language,
  enabled = true,
  label = "Listen",
  stopLabel = "Stop",
  compact = false,
  className = "",
}: SpeakButtonProps) {
  const instanceId = useId();
  const [speaking, setSpeaking] = useState(false);
  const [loadingFallback, setLoadingFallback] = useState(false);
  const [speechRate, setSpeechRate] = useState<number>(0.85);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const playbackGenRef = useRef(0);
  const pauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = Number(window.localStorage.getItem(SPEECH_RATE_KEY));
    if (SPEECH_RATE_OPTIONS.includes(saved as (typeof SPEECH_RATE_OPTIONS)[number])) {
      setSpeechRate(saved);
    }
  }, []);

  function clearPauseTimer() {
    if (pauseTimerRef.current) {
      clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
  }

  const cleanupAudioElement = useCallback(() => {
    clearPauseTimer();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    const handleGlobalStop = (event: Event) => {
      const custom = event as CustomEvent<string>;
      if (custom.detail !== instanceId) {
        playbackGenRef.current += 1;
        cleanupAudioElement();
        setSpeaking(false);
      }
    };
    window.addEventListener(VOICE_STOP_EVENT, handleGlobalStop);
    return () => {
      playbackGenRef.current += 1;
      window.removeEventListener(VOICE_STOP_EVENT, handleGlobalStop);
      cleanupAudioElement();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [cleanupAudioElement, instanceId]);

  function cycleSpeechRate() {
    if (speaking || !enabled) return;
    const idx = SPEECH_RATE_OPTIONS.indexOf(
      speechRate as (typeof SPEECH_RATE_OPTIONS)[number],
    );
    const next = SPEECH_RATE_OPTIONS[(idx + 1) % SPEECH_RATE_OPTIONS.length];
    setSpeechRate(next);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(SPEECH_RATE_KEY, String(next));
    }
  }

  async function handleToggle() {
    if (!enabled) return;

    if (speaking) {
      playbackGenRef.current += 1;
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      cleanupAudioElement();
      setSpeaking(false);
      return;
    }

    const spokenText = cleanTextForSpeech(text);
    if (!spokenText) return;

    const myGen = ++playbackGenRef.current;
    window.dispatchEvent(
      new CustomEvent(VOICE_STOP_EVENT, { detail: instanceId }),
    );

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        const synth = window.speechSynthesis;
        synth.cancel();
        const voices = await waitForVoices(synth);
        if (playbackGenRef.current !== myGen) return;

        const effectiveLang = detectSpeechLanguage(spokenText, language);
        const selectedVoice = pickVoice(voices, effectiveLang);
        const useHindiPronunciation =
          effectiveLang === "hinglish" &&
          (!selectedVoice || selectedVoice.lang.toLowerCase().startsWith("hi"));
        const preparedText = useHindiPronunciation
          ? transliterateHinglishForSpeech(spokenText)
          : spokenText;
        const chunks = splitSpeechChunks(preparedText, 200);
        const effectiveRate = effectiveLang === "sa" ? Math.min(speechRate, 0.8) : speechRate;

        setSpeaking(true);
        const speakChunk = (chunkIdx: number) => {
          if (playbackGenRef.current !== myGen || chunkIdx >= chunks.length) {
            if (playbackGenRef.current === myGen) {
              setSpeaking(false);
            }
            return;
          }
          const utterance = new SpeechSynthesisUtterance(chunks[chunkIdx]);
          utterance.lang =
            selectedVoice?.lang || mapLanguageToSpeechLocale(effectiveLang);
          utterance.rate = effectiveRate;
          utterance.pitch = 0.98;
          if (selectedVoice) {
            utterance.voice = selectedVoice;
          }
          utterance.onend = () => {
            if (playbackGenRef.current !== myGen) return;
            if (chunkIdx + 1 >= chunks.length) {
              setSpeaking(false);
              return;
            }
            // Brief natural breath pause between sentences
            pauseTimerRef.current = setTimeout(() => speakChunk(chunkIdx + 1), 110);
          };
          utterance.onerror = () => {
            if (playbackGenRef.current === myGen) {
              setSpeaking(false);
            }
          };
          synth.speak(utterance);
        };

        speakChunk(0);
        return;
      } catch {
        setSpeaking(false);
      }
    }

    // Fallback to backend WAV synthesis endpoint when browser speechSynthesis is unavailable
    setLoadingFallback(true);
    try {
      const blob = await apiClient.synthesizeSpeech({
        text: spokenText.slice(0, 2400),
        language,
      });
      if (playbackGenRef.current !== myGen) return;
      const url = URL.createObjectURL(blob);
      objectUrlRef.current = url;
      const audio = new Audio(url);
      audio.playbackRate = speechRate;
      audioRef.current = audio;
      audio.onended = () => {
        cleanupAudioElement();
        setSpeaking(false);
      };
      audio.onerror = () => {
        cleanupAudioElement();
        setSpeaking(false);
      };
      setSpeaking(true);
      await audio.play();
    } catch {
      cleanupAudioElement();
      setSpeaking(false);
    } finally {
      setLoadingFallback(false);
    }
  }

  return (
    <div className={`inline-flex items-stretch ${className}`}>
      <button
        type="button"
        onClick={() => void handleToggle()}
        disabled={!enabled || loadingFallback || !text.trim()}
        suppressHydrationWarning
        title={
          enabled
            ? `${speaking ? stopLabel : label} aloud (${speechRate}x)`
            : "Audio playback disabled in Settings"
        }
        aria-label={speaking ? stopLabel : label}
        className={`inline-flex items-center gap-1.5 border px-2.5 py-1 text-xs font-medium transition ${
          compact ? "rounded-lg" : "rounded-l-lg border-r-0"
        } ${
          speaking
            ? "border-amber-500 bg-amber-100 text-amber-900"
            : !enabled
              ? "cursor-not-allowed border-stone-200 bg-stone-50 text-stone-400"
              : "border-stone-200 bg-white text-stone-700 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-900"
        }`}
      >
        <span aria-hidden="true" className="inline-flex items-center">
          {loadingFallback ? (
            <svg
              className="h-3.5 w-3.5 animate-spin"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
            >
              <path d="M21 12a9 9 0 1 1-6.219-8.56" strokeLinecap="round" />
            </svg>
          ) : speaking ? (
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor">
              <rect x="6" y="6" width="12" height="12" rx="2" />
            </svg>
          ) : (
            <svg
              className="h-3.5 w-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
              <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
            </svg>
          )}
        </span>
        {!compact && (
          <span>
            {loadingFallback ? "Loading..." : speaking ? stopLabel : label}
          </span>
        )}
      </button>
      {!compact && (
        <button
          type="button"
          onClick={cycleSpeechRate}
          disabled={!enabled || speaking || loadingFallback}
          suppressHydrationWarning
          aria-label={`Speech speed ${speechRate}x`}
          title="Change voice speed (0.75x calm, 0.85x balanced, 1x normal)"
          className="inline-flex items-center rounded-r-lg border border-stone-200 bg-stone-50 px-1.5 py-1 text-[10px] font-semibold text-slate-600 transition hover:bg-amber-50 hover:text-amber-900 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {speechRate}x
        </button>
      )}
    </div>
  );
}
