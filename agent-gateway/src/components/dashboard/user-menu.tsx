"use client";

import { signOutAction } from "@/lib/dashboard-actions";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// =============================================================
// User menu (Phase 9) — top-right dropdown in the header.
// Server action invocation: `signOutAction()` is the action from
// `src/lib/dashboard-actions.ts`. shadcn's DropdownMenu handles
// the open/close state — no useState needed.
// =============================================================

export type UserMenuProps = {
  name: string;
  email: string;
  role: string;
};

export function UserMenu({ name, email, role }: UserMenuProps) {
  const initials = (name || email)
    .split(/\s+/)
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Open user menu"
        className="flex h-9 items-center gap-2 rounded-full border border-slate-200 bg-white pl-1 pr-3 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
      >
        <span className="grid h-7 w-7 place-items-center rounded-full bg-slate-900 text-xs font-semibold text-white">
          {initials || "•"}
        </span>
        <span className="hidden sm:inline">{name || email}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>
          <div className="font-medium text-slate-900">
            {name || "Signed in"}
          </div>
          <div className="truncate text-xs font-normal text-slate-500">
            {email}
          </div>
        </DropdownMenuLabel>
        <DropdownMenuLabel className="text-xs text-slate-500">
          Role:{" "}
          <code className="font-mono text-[11px] text-slate-700">{role}</code>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <form action={signOutAction}>
          <DropdownMenuItem asChild>
            <button
              type="submit"
              className="w-full cursor-pointer text-left text-red-600"
            >
              Sign out
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
