import { Skeleton } from "@/components/ui/skeleton";
import { Card } from "@/components/ui/card";

// =============================================================
// Loading state for `/dashboard/clients` (Phase 10 T10.1).
// Mirrors the page chrome: header + filter row + 6-row table.
// =============================================================

export default function ClientsLoading() {
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-8 w-32" />
          <Skeleton className="h-4 w-80" />
        </div>
        <Skeleton className="h-9 w-32" />
      </header>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap gap-3 border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <Skeleton className="h-9 w-48" />
          <Skeleton className="h-9 w-32" />
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-9 w-20" />
        </div>
        <div className="divide-y divide-slate-200 px-5 py-2 dark:divide-slate-800">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="grid grid-cols-6 gap-3 py-3">
              <div className="col-span-2 space-y-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-56" />
              </div>
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-6 w-20" />
              <Skeleton className="h-4 w-16" />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
