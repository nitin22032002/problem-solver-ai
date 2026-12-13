"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";

import { CustomSelect } from "@/components/ui/CustomSelect";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { useAuth } from "@/features/auth/AuthContext";
import { ApiClientError, apiClient } from "@/lib/api";
import { LANGUAGE_OPTIONS, TIMEZONE_OPTIONS } from "@/lib/constants";
import type { PreferredLanguage } from "@/types/api";

export default function SettingsPage() {
  const { user, preferences, loading, setUser, setPreferences } = useAuth();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [preferredLanguage, setPreferredLanguage] =
    useState<PreferredLanguage>("en");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [voiceInput, setVoiceInput] = useState(true);
  const [voiceOutput, setVoiceOutput] = useState(true);
  const [memoryEnabled, setMemoryEnabled] = useState(true);

  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setDisplayName(user.display_name);
      setEmail(user.email || "");
    }
    if (preferences) {
      setPreferredLanguage(preferences.preferred_language);
      setTimezone(preferences.timezone);
      setVoiceInput(preferences.voice_input_enabled);
      setVoiceOutput(preferences.voice_output_enabled);
      setMemoryEnabled(preferences.memory_enabled);
    }
  }, [user, preferences]);

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-stone-200 bg-white p-8 text-sm text-slate-500">
        Loading your settings…
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-stone-200 bg-white p-8 shadow-sm">
        <h1 className="font-serif text-2xl font-semibold text-slate-900">
          Settings
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Please sign in to view and manage your profile, language, voice, and
          memory preferences.
        </p>
        <div className="mt-6 flex gap-3">
          <Link
            href="/login"
            className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800"
          >
            Sign in
          </Link>
          <Link
            href="/register"
            className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-stone-100"
          >
            Create account
          </Link>
        </div>
      </div>
    );
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);

    try {
      const [updatedUser, updatedPrefs] = await Promise.all([
        apiClient.updateMe({
          display_name: displayName,
          email: email.trim() || null,
        }),
        apiClient.updatePreferences({
          preferred_language: preferredLanguage,
          timezone,
          voice_input_enabled: voiceInput,
          voice_output_enabled: voiceOutput,
          memory_enabled: memoryEnabled,
        }),
      ]);
      setUser(updatedUser);
      setPreferences(updatedPrefs);
      setStatusMessage("Profile and preferences saved.");
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Could not save settings. Please try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-stone-200 bg-white p-8 shadow-sm">
      <div className="flex items-center justify-between gap-4 border-b border-stone-200 pb-4">
        <div>
          <h1 className="font-serif text-2xl font-semibold text-slate-900">
            Account & Preferences
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Signed in as <span className="font-medium text-slate-700">@{user.username}</span>
          </p>
        </div>
      </div>

      {statusMessage && (
        <div
          role="status"
          className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          {statusMessage}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {errorMessage}
        </div>
      )}

      <form onSubmit={handleSave} className="mt-6 space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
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
              className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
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
              className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="preferred_language"
              className="mb-1 block text-sm font-medium text-slate-700"
            >
              Preferred language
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
              IANA Timezone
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

        <fieldset className="space-y-3 rounded-2xl border border-stone-200 bg-stone-50/70 p-4">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
            Voice & Privacy Controls
          </legend>

          <ToggleSwitch
            id="voice_input_toggle"
            checked={voiceInput}
            onChange={setVoiceInput}
            label="Enable voice input"
            description="Allow microphone speech-to-text in the Talk screen (Phase 5)."
          />

          <ToggleSwitch
            id="voice_output_toggle"
            checked={voiceOutput}
            onChange={setVoiceOutput}
            label="Enable AI voice playback"
            description="Play synthesized audio for assistant responses alongside text."
          />

          <ToggleSwitch
            id="memory_enabled_toggle"
            checked={memoryEnabled}
            onChange={setMemoryEnabled}
            label="Enable personal memory"
            description="When disabled, no saved personal memories are injected into AI prompts."
          />

          <div className="pt-1 text-xs">
            <Link
              href="/journey"
              className="font-semibold text-amber-800 hover:underline"
            >
              Inspect, edit, approve, or delete saved memories in My Journey →
            </Link>
          </div>
        </fieldset>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            suppressHydrationWarning
            className="rounded-xl bg-amber-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </form>

      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm space-y-5 sm:p-8">
        <div>
          <h2 className="font-serif text-xl font-semibold text-slate-900">
            Security, Encryption &amp; Password
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            How your account credentials, chat reflections, memories, and tracking logs are protected.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-3 text-xs">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
            <p className="font-semibold text-emerald-950">Passwords</p>
            <p className="mt-0.5 text-emerald-800">
              Argon2id + server pepper + session revocation on change.
            </p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
            <p className="font-semibold text-emerald-950">Chats &amp; Notes at Rest</p>
            <p className="mt-0.5 text-emerald-800">
              Per-user AES-256-GCM (enc:v1) before database storage.
            </p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
            <p className="font-semibold text-emerald-950">Tracking &amp; Audit Logs</p>
            <p className="mt-0.5 text-emerald-800">
              HMAC-hashed rate-limit IPs &amp; encrypted audit metadata.
            </p>
          </div>
        </div>

        <p className="rounded-xl bg-amber-50/70 px-3.5 py-2.5 text-[11px] text-amber-950">
          Note: Active AI chat questions are decrypted transiently on the server to query Gemini and verified scriptures. For notes you never want the server or AI to read, use the optional browser-only Zero-Knowledge Vault lock in{" "}
          <Link href="/journey" className="font-semibold underline">
            My Journey
          </Link>
          .
        </p>

        {pwError && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
            {pwError}
          </div>
        )}
        {pwSuccess && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
            {pwSuccess}
          </div>
        )}

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setPwError(null);
            setPwSuccess(null);
            if (newPassword !== confirmPassword) {
              setPwError("New password and confirmation do not match.");
              return;
            }
            setPwBusy(true);
            try {
              await apiClient.changePassword({
                current_password: currentPassword,
                new_password: newPassword,
              });
              setCurrentPassword("");
              setNewPassword("");
              setConfirmPassword("");
              setPwSuccess("Password updated and all previous sessions revoked.");
            } catch (err) {
              setPwError(
                err instanceof ApiClientError ? err.message : "Could not change password.",
              );
            } finally {
              setPwBusy(false);
            }
          }}
          className="grid grid-cols-1 gap-3 md:grid-cols-3"
        >
          <input
            type="password"
            required
            suppressHydrationWarning
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            className="rounded-xl border border-stone-300 px-3 py-2 text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
          />
          <input
            type="password"
            required
            minLength={8}
            suppressHydrationWarning
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (min 8 chars)"
            className="rounded-xl border border-stone-300 px-3 py-2 text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
          />
          <div className="flex gap-2">
            <input
              type="password"
              required
              minLength={8}
              suppressHydrationWarning
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new"
              className="min-w-0 flex-1 rounded-xl border border-stone-300 px-3 py-2 text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
            />
            <button
              type="submit"
              suppressHydrationWarning
              disabled={pwBusy}
              className="shrink-0 rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-stone-100 disabled:opacity-50"
            >
              {pwBusy ? "Updating…" : "Update"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
