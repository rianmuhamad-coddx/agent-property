"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";
import type { ReactNode } from "react";

// =============================================================
// Phase 10 T10.7 — wires `next-themes` into the dashboard tree.
//
// `attribute="class"` matches the `@custom-variant dark` rule in
// `globals.css` — `next-themes` adds/removes `.dark` on `<html>`
// whenever the operator toggles the theme.
//
// `defaultTheme="system"` lets `prefers-color-scheme` flow
// through initially; the operator's manual pick overrides it via
// localStorage on subsequent visits.
//
// `enableSystem` is on so a brand-new operator sees their OS
// dark mode without doing anything.
// =============================================================

export type ThemeProviderProps = {
  children: ReactNode;
};

export function ThemeProvider({ children }: ThemeProviderProps) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      {children}
    </NextThemesProvider>
  );
}
