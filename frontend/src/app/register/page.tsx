"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { CustomSelect } from "@/components/ui/CustomSelect";
import { useAuth } from "@/features/auth/AuthContext";
import { ApiClientError } from "@/lib/api";
import { LANGUAGE_OPTIONS, TIMEZONE_OPTIONS } from "@/lib/constants";
import type { PreferredLanguage } from "@/types/api";

export default function RegisterPage() {
  const router = useRouter();
  const { register } = useAuth();
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [preferredLanguage, setPreferredLanguage] =
    useState<PreferredLanguage>("en");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await register({
        username,
        display_name: displayName,
        email: email.trim() || null,
        password,
        preferred_language: preferredLanguage,
        timezone,
      });
      router.push("/settings");
    } catch (err) {
      setError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : "Unable to create account. Please check your details.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-stone-200 bg-white p-8 shadow-sm">
      <h1 className="font-serif text-2xl font-semibold text-slate-900">
        Create account
      </h1>
      <p className="mt-1 text-sm text-slate-600">
        Choose a username and your preferred reflection language.
      </p>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <div>
          <label
            htmlFor="username"
            className="block text-sm font-medium text-slate-700"
          >
            Username
          </label>
          <input
            id="username"
            type="text"
            required
            suppressHydrationWarning
            minLength={3}
            maxLength={64}
            pattern="^[a-zA-Z0-9_.-]+$"
            placeholder="e.g. arjuna_01"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20"
          />
          <p className="mt-1 text-xs text-slate-500">
            3–64 characters (letters, numbers, _, ., -).
          </p>
        </div>

        <div>
          <label
            htmlFor="display_name"
            className="block text-sm font-medium text-slate-700"
          >
            Display name
          </label>
          <input
            id="display_name"
            type="text"
            required
            suppressHydrationWarning
            maxLength={120}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20"
          />
        </div>

        <div>
          <label
            htmlFor="email"
            className="block text-sm font-medium text-slate-700"
          >
            Email <span className="text-xs text-slate-400">(optional)</span>
          </label>
          <input
            id="email"
            type="email"
            suppressHydrationWarning
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20"
          />
        </div>

        <div>
          <label
            htmlFor="password"
            className="block text-sm font-medium text-slate-700"
          >
            Password <span className="text-xs text-slate-400">(min 8 chars)</span>
          </label>
          <input
            id="password"
            type="password"
            required
            suppressHydrationWarning
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="preferred_language"
              className="mb-1 block text-sm font-medium text-slate-700"
            >
              Language
            </label>
            <CustomSelect<PreferredLanguage>
              id="preferred_language"
              value={preferredLanguage}
              options={LANGUAGE_OPTIONS}
              onChange={setPreferredLanguage}
            />
          </div>

          <div>
            <label
              htmlFor="timezone"
              className="mb-1 block text-sm font-medium text-slate-700"
            >
              Timezone
            </label>
            <CustomSelect
              id="timezone"
              value={timezone}
              options={TIMEZONE_OPTIONS}
              searchable
              allowCustomValue
              searchPlaceholder="Search or type IANA zone…"
              onChange={setTimezone}
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          suppressHydrationWarning
          className="w-full rounded-xl bg-amber-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
        >
          {submitting ? "Creating account…" : "Create account"}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-slate-600">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-amber-800 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
