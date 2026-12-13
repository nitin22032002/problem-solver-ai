"use client";

export interface SegmentOption<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
}

interface SegmentedControlProps<T extends string> {
  ariaLabel: string;
  value: T;
  options: SegmentOption<T>[];
  onChange: (value: T) => void;
  size?: "sm" | "md";
  className?: string;
}

export function SegmentedControl<T extends string>({
  ariaLabel,
  value,
  options,
  onChange,
  size = "sm",
  className = "",
}: SegmentedControlProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`inline-flex flex-wrap items-center gap-1 rounded-xl border border-stone-200 bg-stone-100/90 p-1 ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            suppressHydrationWarning
            onClick={() => onChange(opt.value)}
            className={`rounded-lg font-semibold transition-all ${
              size === "sm" ? "px-3 py-1.5 text-xs" : "px-3.5 py-2 text-sm"
            } ${
              active
                ? "bg-white text-amber-950 shadow-xs ring-1 ring-amber-200"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <span>{opt.label}</span>
            {opt.hint && (
              <span className="ml-1 text-[11px] font-normal text-slate-500">
                {opt.hint}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
