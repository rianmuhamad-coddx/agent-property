"use client";

import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

// =============================================================
// Phase 10 T10.7 — light/dark/system toggle.
//
// Rendered in the header next to the user menu. We mount a small
// inline-SVG toggle (no extra deps) to keep the bundle small and
// avoid pulling in another icon library. Hydration mismatch is
// avoided by deferring the rendered value until `mounted === true`.
// =============================================================

export function ThemeToggle() {
  const { theme, setTheme, resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);

  const cyclic = ["light", "dark", "system"] as const;
  const label = !mounted ? "Theme" : theme ?? "system";
  const next = cyclic[(cyclic.indexOf((theme ?? "system") as (typeof cyclic)[number]) + 1) % cyclic.length];

  function handleClick() {
    setTheme(next);
  }

  const currentlyDark = mounted ? resolvedTheme === "dark" : false;

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={`Theme: ${label}. Click to switch to ${next}.`}
      title={`Theme: ${label} → ${next}`}
      className="grid h-9 w-9 place-items-center rounded-md border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
    >
      <span aria-hidden="true" className="text-base">
        {currentlyDark ? "🌙" : "☀"}
      </span>
    </button>
  );
}
