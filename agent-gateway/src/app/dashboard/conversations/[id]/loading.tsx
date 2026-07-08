import { Skeleton } from "@/components/ui/skeleton";
import { Card } from "@/components/ui/card";

// =============================================================
// Loading state for `/dashboard/conversations/[id]`. Renders a
// few chat-style bubbles (mirrors the right-side alternating
// alignment of the page) so the layout doesn't jump when the
// server component renders.
// =============================================================

export default function ConversationDetailLoading() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-3 w-32" />
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-72" />
      </div>
      <Card className="overflow-hidden">
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className={`flex px-5 py-4 ${
              i % 2 === 0 ? "justify-start" : "justify-end"
            }`}
          >
            <div className="w-full max-w-2xl space-y-2">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
            </div>
          </div>
        ))}
      </Card>
    </div>
  );
}
