import { type ReactNode } from "react";
import Link from "next/link";

import { ThemeToggle } from "@/components/dashboard/theme-toggle";
import { UserMenu } from "@/components/dashboard/user-menu";

// =============================================================
// Header strip for `/dashboard/*` (Phase 9 + Phase 10 polish).
//
// Phase 10 changes: optional `mobileTrigger` slot for the
// hamburger that opens a `MobileNav` Sheet on `<md`; ThemeToggle
// mounted between Docs link and UserMenu; dark-mode color
// variants on every surface.
// =============================================================

const SECTION_LABELS: Record<string, string> = {
  "/dashboard/clients": "Clients",
  "/dashboard/skills": "Skills",
  "/dashboard/conversations": "Conversations",
};

function titleFromPath(pathname: string): string {
  if (pathname === "/dashboard") return "Overview";
  const match = Object.entries(SECTION_LABELS).find(([prefix]) =>
    pathname.startsWith(prefix),
  );
  return match ? match[1] : "Dashboard";
}

export type HeaderProps = {
  userName: string;
  userEmail: string;
  userRole: string;
  /** Optional slot used by `MobileNavTrigger` on `<md` viewports. */
  mobileTrigger?: ReactNode;
};

export function Header({
  userName,
  userEmail,
  userRole,
  mobileTrigger,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/80 px-6 backdrop-blur dark:border-slate-800 dark:bg-slate-900/80">
      <div className="flex items-center gap-3">
        {mobileTrigger}
        <Link
          href="/dashboard"
          className="text-xs font-medium uppercase tracking-wide text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
        >
          Dashboard
        </Link>
        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
          /
        </span>
        <h1 className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-50">
          {titleFromPath("/dashboard")}
        </h1>
      </div>
      <div className="flex items-center gap-2">
        <Link
          href="https://github.com/nousresearch/hermes-agent"
          target="_blank"
          rel="noopener noreferrer"
          className="hidden text-xs font-medium text-slate-500 hover:text-slate-700 sm:inline dark:text-slate-400 dark:hover:text-slate-200"
        >
          Docs ↗
        </Link>
        <ThemeToggle />
        <UserMenu name={userName} email={userEmail} role={userRole} />
      </div>
    </header>
  );
}
