"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import {
  Sheet,
  SheetContent,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

// =============================================================
// Mobile sidebar nav (Phase 10 T10.8).
//
// Wraps the same nav surface the desktop sidebar ships — but
// inside a `<Sheet side="left">` for `<md` viewports. The
// dashboard-nav.tsx links are duplicated here intentionally so
// each context can use its preferred layout density without
// fighting Tailwind breakpoints.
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

export type MobileNavProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function MobileNav({ open, onOpenChange }: MobileNavProps) {
  const pathname = usePathname();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="w-72 max-w-[90vw] p-0">
        <SheetTitle className="sr-only">Dashboard navigation</SheetTitle>
        <nav
          aria-label="Dashboard navigation"
          className="flex h-full flex-col gap-1 px-3 py-5"
        >
          <div className="px-3 pb-4">
            <Link
              href="/dashboard"
              onClick={() => onOpenChange(false)}
              className="flex items-center gap-2 text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-50"
            >
              <span
                aria-hidden="true"
                className="grid h-7 w-7 place-items-center rounded-md bg-slate-900 text-white"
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
                : pathname === item.href ||
                  pathname.startsWith(`${item.href}/`);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={() => onOpenChange(false)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex flex-col gap-0.5 rounded-lg px-3 py-2 text-sm transition-colors",
                      active
                        ? "bg-slate-900 text-white"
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
                          ? "text-slate-300"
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
        </nav>
      </SheetContent>
    </Sheet>
  );
}

// =============================================================
// MobileNavTrigger — hamburger button (visible only on `<md`)
// mounted inside the header to open the mobile sidebar. Client
// component because it owns the open/close state via the
// MobileNav sibling.
// =============================================================

export function MobileNavTrigger() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label="Open dashboard navigation"
        onClick={() => setOpen(true)}
        className="grid h-9 w-9 place-items-center rounded-md border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 md:hidden dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
      >
        <span aria-hidden="true">☰</span>
      </button>
      <MobileNav open={open} onOpenChange={setOpen} />
    </>
  );
}
