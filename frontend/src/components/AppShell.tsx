"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { useAuth } from "@/features/auth/AuthContext";

const NAV_ITEMS = [
  { href: "/", label: "Home" },
  { href: "/talk", label: "Talk" },
  { href: "/lessons", label: "Daily Lessons" },
  { href: "/gita", label: "Bhagavad Gita" },
  { href: "/journey", label: "My Journey" },
  { href: "/settings", label: "Settings" },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, loading, logout } = useAuth();

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF7F2] text-slate-900">
      <div className="bg-amber-50 border-b border-amber-200/80 px-4 py-2 text-center text-xs text-amber-950">
        An AI guide inspired by the teachings of the Bhagavad Gita — not Lord
        Krishna or a divine authority.
      </div>

      <header className="sticky top-0 z-20 border-b border-stone-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link
            href="/"
            className="flex items-center gap-2 font-serif text-lg font-semibold tracking-tight text-slate-900"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-amber-700 text-sm font-bold text-white">
              ॐ
            </span>
            <span>Problem Solver by Krishna</span>
          </Link>

          <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-1 sm:gap-2">
            {NAV_ITEMS.map((item) => {
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    active
                      ? "bg-amber-100 text-amber-950"
                      : "text-slate-600 hover:bg-stone-100 hover:text-slate-900"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
            {user?.role === "admin" && (
              <Link
                href="/admin"
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  pathname.startsWith("/admin")
                    ? "bg-amber-100 text-amber-950"
                    : "text-slate-600 hover:bg-stone-100 hover:text-slate-900"
                }`}
              >
                Admin
              </Link>
            )}
          </nav>

          <div className="flex items-center gap-2 text-sm">
            {loading ? (
              <span className="text-xs text-slate-400">Checking session…</span>
            ) : user ? (
              <>
                <span className="hidden rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-slate-700 sm:inline">
                  {user.display_name} (@{user.username})
                </span>
                <button
                  type="button"
                  suppressHydrationWarning
                  onClick={() => void logout()}
                  className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-stone-100"
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  className="rounded-lg px-3 py-1.5 font-medium text-slate-700 hover:bg-stone-100"
                >
                  Sign in
                </Link>
                <Link
                  href="/register"
                  className="rounded-lg bg-amber-700 px-3 py-1.5 font-medium text-white hover:bg-amber-800"
                >
                  Create account
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        {children}
      </main>

      <footer className="border-t border-stone-200 bg-white/60 px-4 py-4 text-center text-xs text-slate-500">
        Spiritual reflection is not a substitute for medical, legal, financial, or
        mental-health professionals or emergency services.
      </footer>
    </div>
  );
}
