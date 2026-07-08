import type { ReactNode } from "react";

import { DashboardNav } from "@/components/dashboard/dashboard-nav";
import { Header } from "@/components/dashboard/header";
import { ThemeProvider } from "@/components/dashboard/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { MobileNavTrigger } from "@/components/dashboard/mobile-nav";
import { requireSession } from "@/lib/auth-guards";
import { cn } from "@/lib/utils";

/**
 * Layout for all `/dashboard/*` routes (Phase 9 / T9.1, polished
 * Phase 10 for theming + toasts + responsive shell).
 *
 * - Two-line auth defense (edge middleware + `requireSession()`).
 * - Sidebar is hidden on `<md`; the header renders a hamburger
 *   trigger that opens a Sheet — see `MobileNav`.
 * - Dark mode wired via `next-themes` `class="dark"` on `<html>`.
 * - Sonner `<Toaster>` mounted once at the layout root so all
 *   client islands can `toast.success / toast.error`.
 */
export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  const session = await requireSession();
  const userName = session.user.name ?? "";
  const userEmail = session.user.email ?? "";
  const userRole = session.user.role;

  return (
    <ThemeProvider>
      <InnerShell
        userName={userName}
        userEmail={userEmail}
        userRole={userRole}
      >
        {children}
      </InnerShell>
    </ThemeProvider>
  );
}

function InnerShell({
  children,
  userName,
  userEmail,
  userRole,
}: {
  children: ReactNode;
  userName: string;
  userEmail: string;
  userRole: string;
}) {
  return (
    <>
      <div
        className={cn(
          "min-h-screen bg-slate-50 text-slate-900 antialiased",
          "dark:bg-slate-950 dark:text-slate-50",
        )}
      >
        {/* Desktop grid: persistent 250px sidebar + flexible content */}
        <div className="hidden min-h-screen md:grid md:grid-cols-[250px_1fr]">
          <aside className="border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <DashboardNav />
          </aside>
          <div className="flex min-h-screen flex-col">
            <Header
              userName={userName}
              userEmail={userEmail}
              userRole={userRole}
            />
            <main className="flex-1 px-6 py-6">{children}</main>
          </div>
        </div>

        {/* Mobile (<md): no sidebar, hamburger Sheet trigger */}
        <div className="min-h-screen md:hidden">
          <div className="flex min-h-screen flex-col">
            <Header
              userName={userName}
              userEmail={userEmail}
              userRole={userRole}
              mobileTrigger={<MobileNavTrigger />}
            />
            <main className="flex-1 px-4 py-4">{children}</main>
          </div>
        </div>
      </div>
      <Toaster richColors closeButton position="top-right" />
    </>
  );
}
