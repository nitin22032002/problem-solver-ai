import type { SegmentOption } from "@/components/ui/SegmentedControl";
import type { SelectOption } from "@/components/ui/CustomSelect";
import type { PreferredLanguage } from "@/types/api";

export const LANGUAGE_OPTIONS: SelectOption<PreferredLanguage>[] = [
  { value: "en", label: "English", badge: "EN" },
  { value: "hi", label: "हिन्दी (Hindi)", badge: "HI" },
  { value: "hinglish", label: "Hinglish", badge: "HI-EN" },
  { value: "sa", label: "संस्कृतम् (Sanskrit)", badge: "SA" },
];

export const LANGUAGE_SEGMENTS: SegmentOption<PreferredLanguage>[] = [
  { value: "en", label: "English" },
  { value: "hi", label: "हिन्दी" },
  { value: "hinglish", label: "Hinglish" },
  { value: "sa", label: "संस्कृतम्" },
];

export const TIMEZONE_OPTIONS: SelectOption<string>[] = [
  { value: "Asia/Kolkata", label: "Asia/Kolkata", sublabel: "India Standard Time (IST)" },
  { value: "America/New_York", label: "America/New_York", sublabel: "US Eastern Time" },
  { value: "America/Los_Angeles", label: "America/Los_Angeles", sublabel: "US Pacific Time" },
  { value: "Europe/London", label: "Europe/London", sublabel: "United Kingdom" },
  { value: "Europe/Berlin", label: "Europe/Berlin", sublabel: "Central European Time" },
  { value: "Asia/Dubai", label: "Asia/Dubai", sublabel: "Gulf Standard Time" },
  { value: "Asia/Singapore", label: "Asia/Singapore", sublabel: "Singapore Time" },
  { value: "Australia/Sydney", label: "Australia/Sydney", sublabel: "Australian Eastern Time" },
  { value: "UTC", label: "UTC", sublabel: "Coordinated Universal Time" },
];

export interface ReflectionCategory {
  slug: string;
  label: string;
  prompts: {
    en: string;
    hi: string;
    hinglish: string;
  };
}

export const REFLECTION_CATEGORIES: ReflectionCategory[] = [
  {
    slug: "career",
    label: "Career & Purpose",
    prompts: {
      en: "I feel uncertain about my career and life purpose. What does the Bhagavad Gita teach about finding direction and staying steady in my duty?",
      hi: "मैं अपने करियर और जीवन के उद्देश्य को लेकर असमंजस में हूँ। कर्तव्य और दिशा के बारे में भगवद्गीता क्या सिखाती है?",
      hinglish:
        "Main apne career aur life purpose ko lekar confused hoon. Bhagavad Gita apne kartavya aur direction ke baare mein kya sikhati hai?",
    },
  },
  {
    slug: "fear",
    label: "Fear & Uncertainty",
    prompts: {
      en: "I am struggling with fear and anxiety about uncertain outcomes. How does the Bhagavad Gita help steady a worried mind?",
      hi: "भविष्य की अनिश्चितता और डर से मेरा मन अशांत रहता है। गीता मन को स्थिर करने का क्या उपाय बताती है?",
      hinglish:
        "Future ki uncertainty aur fear ki wajah se mera mann ashant rehta hai. Gita mann ko shaant aur steady rakhne ka kya upay batati hai?",
    },
  },
  {
    slug: "relationships",
    label: "Relationships",
    prompts: {
      en: "How should I deal with hurt or misunderstanding in relationships while maintaining inner peace, kindness, and self-respect?",
      hi: "रिश्तों में चोट या गलतफहमी होने पर शांत, दयालु और संतुलित कैसे रहें? गीता का दृष्टिकोण क्या है?",
      hinglish:
        "Relationships mein hurt ya misunderstanding hone par shaant, kind aur balanced kaise rahein? Bhagavad Gita kya guide karti hai?",
    },
  },
  {
    slug: "anger",
    label: "Anger & Self-Control",
    prompts: {
      en: "I lose my temper or react impulsively when stressed. What practical guidance does the Bhagavad Gita offer for overcoming anger and mastering the mind?",
      hi: "तनाव में मुझे जल्दी क्रोध आ जाता है। क्रोध पर नियंत्रण और आत्म-संयम के लिए गीता क्या व्यावहारिक मार्गदर्शन देती है?",
      hinglish:
        "Stress mein mujhe jaldi gussa aa jaata hai. Anger control aur self-mastery ke liye Bhagavad Gita kya practical guidance deti hai?",
    },
  },
  {
    slug: "duty",
    label: "Duty & Discipline",
    prompts: {
      en: "How do I build consistent discipline and do my daily work sincerely without burning out or obsessing over results?",
      hi: "बिना थके या परिणाम की चिंता में उलझे, निरंतर अनुशासन और निष्ठा से अपना कर्म कैसे करें?",
      hinglish:
        "Bina burnout ya result ki chinta mein uljhe, consistent discipline aur sincerity ke saath apna duty kaise nibhaayein?",
    },
  },
  {
    slug: "decision",
    label: "Decision-Making",
    prompts: {
      en: "I am facing a difficult dilemma and feel torn between choices. How does the Bhagavad Gita guide clear, ethical decision-making?",
      hi: "मैं एक कठिन दुविधा में हूँ और सही निर्णय नहीं ले पा रहा हूँ। स्पष्ट और धर्मसम्मत निर्णय लेने में गीता कैसे मदद करती है?",
      hinglish:
        "Main ek mushkil dilemma mein hoon aur sahi decision nahi le paa raha. Clear aur right decision lene mein Bhagavad Gita kaise help karti hai?",
    },
  },
];

export function getReflectionCategory(slug?: string | null): ReflectionCategory | null {
  if (!slug) return null;
  const normalized = slug.trim().toLowerCase();
  return REFLECTION_CATEGORIES.find((cat) => cat.slug === normalized) ?? null;
}

export function getReflectionPrompt(
  category: ReflectionCategory,
  language?: PreferredLanguage | string | null,
): string {
  if (language === "hi") return category.prompts.hi;
  if (language === "hinglish") return category.prompts.hinglish;
  return category.prompts.en;
}
