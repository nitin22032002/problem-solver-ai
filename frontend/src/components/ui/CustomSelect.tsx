"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  sublabel?: string;
  badge?: string;
}

interface CustomSelectProps<T extends string> {
  id?: string;
  label?: string;
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  searchable?: boolean;
  searchPlaceholder?: string;
  allowCustomValue?: boolean;
  className?: string;
}

export function CustomSelect<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
  searchable = false,
  searchPlaceholder = "Filter options…",
  allowCustomValue = false,
  className = "",
}: CustomSelectProps<T>) {
  const generatedId = useId();
  const triggerId = id || generatedId;
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const selected = options.find((opt) => opt.value === value);

  useEffect(() => {
    function onPointerDown(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useEffect(() => {
    if (open && searchable) {
      setTimeout(() => searchInputRef.current?.focus(), 0);
    } else if (!open) {
      setSearch("");
    }
  }, [open, searchable]);

  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q) ||
        (opt.sublabel && opt.sublabel.toLowerCase().includes(q)),
    );
  }, [options, search]);

  const showCustomUse =
    allowCustomValue &&
    search.trim().length > 0 &&
    !options.some((o) => o.value.toLowerCase() === search.trim().toLowerCase());

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {label && (
        <label
          htmlFor={triggerId}
          className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500"
        >
          {label}
        </label>
      )}

      <button
        id={triggerId}
        type="button"
        suppressHydrationWarning
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-left text-sm text-slate-900 shadow-xs transition-colors hover:border-amber-400 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20"
      >
        <span className="flex min-w-0 items-center gap-2 truncate">
          <span className="truncate font-medium">
            {selected ? selected.label : value}
          </span>
          {selected?.badge && (
            <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
              {selected.badge}
            </span>
          )}
        </span>
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="currentColor"
          className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        >
          <path
            fillRule="evenodd"
            d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z"
            clipRule="evenodd"
          />
        </svg>
      </button>

      {open && (
        <div
          role="listbox"
          aria-labelledby={triggerId}
          className="absolute left-0 right-0 z-30 mt-1.5 min-w-[240px] overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-lg"
        >
          {searchable && (
            <div className="border-b border-stone-100 p-2">
              <input
                ref={searchInputRef}
                type="text"
                suppressHydrationWarning
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none"
              />
            </div>
          )}

          <div className="max-h-72 overflow-y-auto p-1.5">
            {filteredOptions.length === 0 && !showCustomUse ? (
              <p className="px-3 py-2 text-xs text-slate-500">No matches found.</p>
            ) : (
              filteredOptions.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    suppressHydrationWarning
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition-colors ${
                      isSelected
                        ? "bg-amber-100/90 text-amber-950"
                        : "text-slate-700 hover:bg-stone-100"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">
                        {opt.label}
                      </div>
                      {opt.sublabel && (
                        <div className="font-devanagari truncate text-xs text-slate-500">
                          {opt.sublabel}
                        </div>
                      )}
                    </div>
                    {opt.badge && (
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          isSelected
                            ? "bg-amber-700 text-white"
                            : "bg-stone-100 text-slate-600"
                        }`}
                      >
                        {opt.badge}
                      </span>
                    )}
                  </button>
                );
              })
            )}

            {showCustomUse && (
              <button
                type="button"
                suppressHydrationWarning
                onClick={() => {
                  onChange(search.trim() as T);
                  setOpen(false);
                }}
                className="mt-1 w-full rounded-xl bg-amber-50 px-3 py-2 text-left text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                Use custom value: &ldquo;{search.trim()}&rdquo;
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
