"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

import { KrishnaAvatar } from "@/components/KrishnaAvatar";
import { useAuth } from "@/features/auth/AuthContext";

const NAV_ITEMS = [
  { href: "/", label: "Home" },
  { href: "/talk", label: "Talk" },
  { href: "/lessons", label: "Daily Lessons" },
  { href: "/gita", label: "Bhagavad Gita" },
  { href: "/journey", label: "My Journey" },
  { href: "/settings", label: "Settings" },
];

const MOBILE_TABS = [
  { href: "/", label: "Home", shortLabel: "Home" },
  { href: "/talk", label: "Talk", shortLabel: "Talk" },
  { href: "/lessons", label: "Lessons", shortLabel: "Lessons" },
  { href: "/gita", label: "Gita", shortLabel: "Gita" },
  { href: "/journey", label: "Journey", shortLabel: "Journey" },
];

function MobileTabIcon({ href, active }: { href: string; active: boolean }) {
  const stroke = active ? "currentColor" : "currentColor";
  const cls = "h-5 w-5";
  switch (href) {
    case "/":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path
            d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6h-5v6H4a1 1 0 0 1-1-1v-9.5z"
            stroke={stroke}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "/talk":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path
            d="M4 6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H9l-5 4V6z"
            stroke={stroke}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "/lessons":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path
            d="M12 6v14M4 5.5A2.5 2.5 0 0 1 6.5 3H12v17H6.5A2.5 2.5 0 0 0 4 22V5.5zM20 5.5A2.5 2.5 0 0 0 17.5 3H12v17h5.5a2.5 2.5 0 0 1 2.5 2V5.5z"
            stroke={stroke}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "/gita":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" stroke={stroke} strokeWidth="1.8" />
          <path
            d="M8.5 12h7M12 8.5v7"
            stroke={stroke}
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path
            d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"
            stroke={stroke}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, loading, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF7F2] text-slate-900">
      <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6 sm:py-3">
          <Link
            href="/"
            className="flex min-w-0 items-center gap-2.5 font-serif text-base font-semibold tracking-tight text-slate-900 sm:text-lg"
          >
            <KrishnaAvatar size="sm" />
            <span className="truncate">Problem Solver by Krishna</span>
          </Link>

          {/* Desktop Navigation */}
          <nav
            aria-label="Main navigation"
            className="hidden md:flex md:flex-wrap md:items-center md:gap-1.5"
          >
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

          {/* Desktop Auth + Mobile Menu Toggle */}
          <div className="flex shrink-0 items-center gap-2 text-sm">
            <div className="hidden md:flex md:items-center md:gap-2">
              {loading ? (
                <span className="text-xs text-slate-400">Checking session…</span>
              ) : user ? (
                <>
                  <span className="hidden rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-slate-700 lg:inline">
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

            {/* Mobile account/settings toggle */}
            <button
              type="button"
              suppressHydrationWarning
              aria-label="Toggle account and settings menu"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-stone-50 md:hidden"
            >
              <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4" aria-hidden="true">
                <path
                  d={mobileMenuOpen ? "M6 6l12 12M18 6L6 18" : "M4 7h16M4 12h16M4 17h16"}
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
              <span>{user ? `@${user.username}` : "Menu"}</span>
            </button>
          </div>
        </div>

        {/* Mobile Drawer Menu */}
        {mobileMenuOpen && (
          <div className="border-t border-stone-200 bg-white px-4 py-3 md:hidden">
            <div className="flex flex-col gap-2 text-sm">
              <Link
                href="/settings"
                onClick={() => setMobileMenuOpen(false)}
                className={`rounded-lg px-3 py-2 font-medium ${
                  pathname.startsWith("/settings")
                    ? "bg-amber-100 text-amber-950"
                    : "text-slate-700 hover:bg-stone-100"
                }`}
              >
                Settings &amp; Security
              </Link>
              {user?.role === "admin" && (
                <Link
                  href="/admin"
                  onClick={() => setMobileMenuOpen(false)}
                  className={`rounded-lg px-3 py-2 font-medium ${
                    pathname.startsWith("/admin")
                      ? "bg-amber-100 text-amber-950"
                      : "text-slate-700 hover:bg-stone-100"
                  }`}
                >
                  Admin Console
                </Link>
              )}
              <div className="border-t border-stone-100 pt-2">
                {user ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs text-slate-600">
                      Signed in as <strong>{user.display_name}</strong>
                    </span>
                    <button
                      type="button"
                      suppressHydrationWarning
                      onClick={() => {
                        setMobileMenuOpen(false);
                        void logout();
                      }}
                      className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      Sign out
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <Link
                      href="/login"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex-1 rounded-lg border border-stone-300 px-3 py-2 text-center text-xs font-semibold text-slate-800"
                    >
                      Sign in
                    </Link>
                    <Link
                      href="/register"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex-1 rounded-lg bg-amber-700 px-3 py-2 text-center text-xs font-semibold text-white"
                    >
                      Create account
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-3.5 py-5 pb-24 sm:px-6 sm:py-8 md:pb-10">
        {children}
      </main>

      <footer className="hidden border-t border-stone-200 bg-white/60 px-4 py-4 text-center text-xs text-slate-500 md:block">
        Spiritual reflection is not a substitute for medical, legal, financial, or
        mental-health professionals or emergency services.
      </footer>

      {/* Fixed Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white/95 backdrop-blur-md md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-5 px-1 py-1.5">
          {MOBILE_TABS.map((tab) => {
            const active =
              tab.href === "/"
                ? pathname === "/"
                : pathname.startsWith(tab.href);
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[11px] font-semibold transition-colors ${
                  active
                    ? "bg-amber-50 text-amber-900"
                    : "text-slate-500 hover:text-slate-900"
                }`}
              >
                <MobileTabIcon href={tab.href} active={active} />
                <span>{tab.shortLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
