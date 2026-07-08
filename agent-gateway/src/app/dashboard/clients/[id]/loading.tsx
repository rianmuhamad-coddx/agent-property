import { Skeleton } from "@/components/ui/skeleton";
import { Card } from "@/components/ui/card";

// =============================================================
// Loading state for `/dashboard/clients/[id]` (Phase 10 T10.1).
// =============================================================

export default function ClientDetailLoading() {
  return (
    <div className="space-y-6">
      <header className="flex items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-4 w-32" />
        </div>
        <Skeleton className="h-6 w-24" />
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
              <Skeleton className="h-4 w-32" />
            </div>
            <div className="grid grid-cols-2 gap-4 px-5 py-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="space-y-2">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-4 w-32" />
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
              <Skeleton className="h-4 w-32" />
            </div>
            <div className="space-y-3 px-5 py-4">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-4 w-32" />
            </div>
          </Card>

          <Card>
            <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
              <Skeleton className="h-4 w-32" />
            </div>
            <div className="space-y-3 px-5 py-4">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-4 w-32" />
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
              <Skeleton className="h-4 w-32" />
            </div>
            <div className="grid grid-cols-2 gap-4 px-5 py-4">
              <Skeleton className="h-8 w-16" />
              <Skeleton className="h-8 w-16" />
            </div>
          </Card>
          <Card>
            <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
              <Skeleton className="h-4 w-32" />
            </div>
            <div className="space-y-3 px-5 py-4">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="space-y-2">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-24" />
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
