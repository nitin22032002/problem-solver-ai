"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { KrishnaAvatar } from "@/components/KrishnaAvatar";
import { useAuth } from "@/features/auth/AuthContext";

const NAV_ITEMS = [
  { href: "/", label: "Home", shortLabel: "Home" },
  { href: "/talk", label: "Talk", shortLabel: "Talk" },
  { href: "/lessons", label: "Daily Lessons", shortLabel: "Lessons" },
  { href: "/gita", label: "Bhagavad Gita", shortLabel: "Gita" },
  { href: "/journey", label: "My Journey", shortLabel: "Journey" },
  { href: "/feedback", label: "Reviews", shortLabel: "Reviews" },
];

const MOBILE_TABS = [
  { href: "/", label: "Home", shortLabel: "Home" },
  { href: "/talk", label: "Talk", shortLabel: "Talk" },
  { href: "/lessons", label: "Lessons", shortLabel: "Lessons" },
  { href: "/gita", label: "Gita", shortLabel: "Gita" },
  { href: "/journey", label: "Journey", shortLabel: "Journey" },
  { href: "/feedback", label: "Reviews", shortLabel: "Reviews" },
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
    case "/feedback":
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path
            d="M12 3.5l2.6 5.26 5.8.84-4.2 4.1.99 5.78L12 16.75l-5.19 2.73.99-5.78-4.2-4.1 5.8-.84L12 3.5z"
            stroke={stroke}
            strokeWidth="1.8"
            strokeLinejoin="round"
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
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAccountMenuOpen(false);
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    function handlePointerDown(event: PointerEvent) {
      if (
        accountMenuRef.current &&
        !accountMenuRef.current.contains(event.target as Node)
      ) {
        setAccountMenuOpen(false);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF7F2] text-slate-900">
      <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2 sm:px-6 sm:py-2.5">
          <Link
            href="/"
            className="flex shrink-0 items-center gap-2.5 whitespace-nowrap"
          >
            <KrishnaAvatar size="sm" />
            <span className="flex flex-col leading-tight">
              <span className="font-serif text-sm font-semibold tracking-tight text-slate-900 sm:text-base">
                Problem Solver
              </span>
              <span className="text-[10px] font-medium tracking-wide text-amber-800">
                by Krishna
              </span>
            </span>
          </Link>

          {/* Desktop Single-Row Navigation */}
          <nav
            aria-label="Main navigation"
            className="hidden md:flex md:items-center md:gap-1"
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
                  className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors lg:px-3 lg:text-sm ${
                    active
                      ? "bg-amber-100 text-amber-950 font-semibold"
                      : "text-slate-600 hover:bg-stone-100 hover:text-slate-900"
                  }`}
                >
                  <span className="hidden xl:inline">{item.label}</span>
                  <span className="xl:hidden">{item.shortLabel}</span>
                </Link>
              );
            })}
          </nav>

          {/* Desktop Auth/Settings + Mobile Menu Toggle */}
          <div className="flex shrink-0 items-center gap-2 text-sm">
            <div className="hidden md:flex md:items-center md:gap-2">
              <Link
                href="/settings"
                aria-label="Settings and security"
                title="Settings & Security"
                className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                  pathname.startsWith("/settings")
                    ? "border-amber-300 bg-amber-100 text-amber-950"
                    : "border-stone-200 bg-white text-slate-600 hover:bg-stone-100 hover:text-slate-900"
                }`}
              >
                <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4" aria-hidden="true">
                  <path
                    d="M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  />
                  <path
                    d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                  />
                </svg>
              </Link>

              {loading ? (
                <span className="whitespace-nowrap text-xs text-slate-400">
                  Checking…
                </span>
              ) : user ? (
                <div ref={accountMenuRef} className="relative">
                  <button
                    type="button"
                    suppressHydrationWarning
                    aria-expanded={accountMenuOpen}
                    aria-haspopup="menu"
                    onClick={() => setAccountMenuOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 transition hover:border-amber-300 hover:bg-amber-50"
                  >
                    <span className="max-w-[110px] truncate">@{user.username}</span>
                    <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5 text-slate-500" aria-hidden="true">
                      <path
                        fillRule="evenodd"
                        d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </button>

                  {accountMenuOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 mt-2 w-56 rounded-2xl border border-stone-200 bg-white p-2 shadow-lg"
                    >
                      <div className="border-b border-stone-100 px-3 py-2">
                        <p className="truncate text-xs font-semibold text-slate-900">
                          {user.display_name}
                        </p>
                        <p className="truncate text-[11px] text-slate-500">
                          @{user.username}
                        </p>
                      </div>
                      <div className="mt-1 space-y-0.5 text-xs">
                        <Link
                          href="/settings"
                          role="menuitem"
                          onClick={() => setAccountMenuOpen(false)}
                          className="block rounded-lg px-3 py-2 font-medium text-slate-700 hover:bg-stone-100"
                        >
                          Settings &amp; Security
                        </Link>
                        {user.role === "admin" && (
                          <Link
                            href="/admin"
                            role="menuitem"
                            onClick={() => setAccountMenuOpen(false)}
                            className="block rounded-lg px-3 py-2 font-medium text-amber-900 hover:bg-amber-50"
                          >
                            Admin Console
                          </Link>
                        )}
                        <button
                          type="button"
                          role="menuitem"
                          suppressHydrationWarning
                          onClick={() => {
                            setAccountMenuOpen(false);
                            void logout();
                          }}
                          className="block w-full rounded-lg px-3 py-2 text-left font-medium text-rose-700 hover:bg-rose-50"
                        >
                          Sign out
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <Link
                    href="/login"
                    className="whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-stone-100 lg:text-sm"
                  >
                    Sign in
                  </Link>
                  <Link
                    href="/register"
                    className="whitespace-nowrap rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 lg:text-sm"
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
        <div className="mx-auto grid max-w-lg grid-cols-6 px-1 py-1.5">
          {MOBILE_TABS.map((tab) => {
            const active =
              tab.href === "/"
                ? pathname === "/"
                : pathname.startsWith(tab.href);
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-semibold transition-colors ${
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
