import { Skeleton } from "@/components/ui/skeleton";
import { Card } from "@/components/ui/card";

// =============================================================
// Loading state for `/dashboard/skills` (Phase 10 T10.1).
// =============================================================

export default function SkillsLoading() {
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-4 w-80" />
        </div>
        <Skeleton className="h-9 w-32" />
      </header>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap gap-3 border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <Skeleton className="h-9 w-48" />
          <Skeleton className="h-9 w-32" />
          <Skeleton className="h-9 w-32" />
          <Skeleton className="h-9 w-20" />
        </div>
        <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-40 w-full" />
          ))}
        </div>
      </Card>
    </div>
  );
}
