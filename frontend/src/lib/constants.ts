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
