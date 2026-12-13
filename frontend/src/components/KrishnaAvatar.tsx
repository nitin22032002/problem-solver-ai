"use client";

interface KrishnaAvatarProps {
  size?: "sm" | "md";
}

export function KrishnaAvatar({ size = "sm" }: KrishnaAvatarProps) {
  const dim = size === "sm" ? "h-7 w-7" : "h-9 w-9";
  return (
    <span
      aria-label="Krishna AI"
      title="Krishna AI"
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-900 via-amber-800 to-amber-500 p-1 shadow-xs ring-1 ring-amber-300/70 ${dim}`}
    >
      <svg
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-full w-full"
        aria-hidden="true"
      >
        {/* Stylized Peacock Feather (Mor Pankh) */}
        <path
          d="M16 4C11.5 6.2 9 10.2 9 14.5C9 18.8 12.1 22 16 22C19.9 22 23 18.8 23 14.5C23 10.2 20.5 6.2 16 4Z"
          fill="#0F766E"
          stroke="#FDE68A"
          strokeWidth="1.4"
        />
        <ellipse cx="16" cy="14" rx="4.2" ry="5.4" fill="#1E3A8A" stroke="#FBBF24" strokeWidth="1.2" />
        <circle cx="16" cy="14.2" r="2" fill="#FDE68A" />
        {/* Stylized Flute */}
        <path
          d="M6.5 25.5L25.5 22.5"
          stroke="#FEF3C7"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
        <circle cx="13" cy="24.5" r="0.8" fill="#78350F" />
        <circle cx="16.5" cy="23.9" r="0.8" fill="#78350F" />
        <circle cx="20" cy="23.3" r="0.8" fill="#78350F" />
      </svg>
    </span>
  );
}
