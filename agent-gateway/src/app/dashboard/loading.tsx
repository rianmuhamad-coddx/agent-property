import { Skeleton } from "@/components/ui/skeleton";
import { Card } from "@/components/ui/card";

// =============================================================
// Loading state for `/dashboard` (Overview) — Phase 10 T10.1.
// Matches the structure of OverviewPage so the layout doesn't
// shift when the server-rendered content replaces the skeleton.
// =============================================================

export default function OverviewLoading() {
  return (
    <div className="space-y-6">
      <header className="flex items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-4 w-72" />
        </div>
        <Skeleton className="hidden h-4 w-32 md:block" />
      </header>
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i} className="p-5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-2 h-8 w-20" />
          </Card>
        ))}
      </section>
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <Skeleton className="h-4 w-32" />
          <Card>
            {Array.from({ length: 3 }).map((_, i) => (
              <div
                key={i}
                className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-3 last:border-b-0 dark:border-slate-800"
              >
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-48" />
                </div>
                <Skeleton className="h-3 w-16" />
              </div>
            ))}
          </Card>
        </div>
        <div className="space-y-3">
          <Skeleton className="h-4 w-24" />
          <Card>
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 last:border-b-0 dark:border-slate-800"
              >
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-3 w-8" />
              </div>
            ))}
          </Card>
        </div>
      </section>
    </div>
  );
}
