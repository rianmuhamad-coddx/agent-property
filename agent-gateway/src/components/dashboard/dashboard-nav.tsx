"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

// =============================================================
// Sidebar nav for `/dashboard/*` (Phase 9 + T10.7 dark variants).
//
// `usePathname` for active-state; renders the same NAV list as
// the mobile-nav.tsx Sheet so the operator gets a consistent
// navigation surface at any viewport.
// =============================================================

type NavItem = {
  href: string;
  label: string;
  description: string;
  icon: string;
  exact?: boolean;
};

const NAV: NavItem[] = [
  {
    href: "/dashboard",
    label: "Overview",
    description: "Stats, container health, recent activity",
    icon: "📊",
    exact: true,
  },
  {
    href: "/dashboard/clients",
    label: "Clients",
    description: "Client accounts, instances, skills",
    icon: "👥",
  },
  {
    href: "/dashboard/skills",
    label: "Skills",
    description: "SKILL.md library and assignments",
    icon: "🧠",
  },
  {
    href: "/dashboard/conversations",
    label: "Conversations",
    description: "Search and browse conversation logs",
    icon: "💬",
  },
];

export function DashboardNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Dashboard navigation"
      className="flex h-full flex-col gap-1 px-3 py-5"
    >
      <div className="px-3 pb-4">
        <Link
          href="/dashboard"
          className="flex items-center gap-2 text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-50"
        >
          <span
            aria-hidden="true"
            className="grid h-7 w-7 place-items-center rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
          >
            A
          </span>
          <span>Agent Gateway</span>
        </Link>
      </div>

      <ul role="list" className="flex flex-1 flex-col gap-1">
        {NAV.map((item) => {
          const active = item.exact
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group flex flex-col gap-0.5 rounded-lg px-3 py-2 text-sm transition-colors",
                  active
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                    : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800",
                )}
              >
                <span className="flex items-center gap-2 font-medium">
                  <span aria-hidden="true">{item.icon}</span>
                  <span>{item.label}</span>
                </span>
                <span
                  className={cn(
                    "text-xs leading-tight",
                    active
                      ? "text-slate-300 dark:text-slate-600"
                      : "text-slate-500 dark:text-slate-400",
                  )}
                >
                  {item.description}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>

      <SystemHealthFooter />
    </nav>
  );
}

function SystemHealthFooter() {
  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs dark:border-emerald-900/60 dark:bg-emerald-950/60">
      <div className="flex items-center gap-2">
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
        </span>
        <span className="font-medium text-emerald-900 dark:text-emerald-300">
          All systems operational
        </span>
      </div>
      <p className="mt-1 text-emerald-700/80 dark:text-emerald-400/80">
        Structured logging + metrics land in Phase 13.
      </p>
    </div>
  );
}
