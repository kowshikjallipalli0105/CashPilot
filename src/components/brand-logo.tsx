import * as React from "react";
import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width="40"
      height="40"
      fill="none"
      className={cn("h-9 w-9 shrink-0", className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="cpAeroGreenBg" x1="4" y1="4" x2="60" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0f766e" />
          <stop offset="100%" stopColor="#10b981" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#cpAeroGreenBg)" />
      <path
        d="M44 19C40.5 15.5 35.5 14 30 14C19.5 14 13 21.5 13 32C13 42.5 19.5 50 30 50C36 50 41 48 44.5 44"
        stroke="#ffffff"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      <path
        d="M29 32H49M49 32L40 23M49 32L40 41"
        stroke="#a7f3d0"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="29" cy="32" r="4.5" fill="#ffffff" />
    </svg>
  );
}

export function BrandLogo({
  subtitle,
  compact = false,
}: {
  subtitle?: string;
  compact?: boolean;
}) {
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <BrandMark className={compact ? "h-8 w-8" : "h-10 w-10"} />
      <div className="min-w-0">
        <div className="flex items-baseline gap-0.5 leading-none">
          <span className="font-extrabold tracking-tight text-foreground text-lg">
            Cash
          </span>
          <span className="font-extrabold tracking-tight text-emerald-600 dark:text-emerald-400 text-lg">
            Pilot
          </span>
        </div>
        {subtitle && (
          <p className="text-[11px] font-medium text-muted-foreground truncate mt-0.5">
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
}
