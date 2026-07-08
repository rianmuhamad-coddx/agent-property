import Link from "next/link";

import { Card } from "@/components/ui/card";

// =============================================================
// Mobile (<md) card variant of the clients list (Phase 10 T10.8).
// Each card stacks the same fields the table shows horizontally on
// the desktop grid. Visibility is toggled by the parent page, not
// by CSS alone, so operators on small screens see one card per row.
// =============================================================

export type ClientsCardListProps = {
  rows: Array<{
    id: string;
    name: string;
    slug: string;
    industry: string | null;
    tier: string;
    status: string;
    contactEmail: string | null;
    counts: { conversations: number; clientSkills: number };
  }>;
};

export function ClientsCardList({ rows }: ClientsCardListProps) {
  if (rows.length === 0) return null;
  return (
    <ul role="list" className="space-y-3 md:hidden">
      {rows.map((client) => (
        <li key={client.id}>
          <Link
            href={`/dashboard/clients/${client.id}`}
            className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-300"
          >
            <Card className="space-y-2 p-4 transition-shadow hover:shadow-md">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-50">
                    {client.name}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                    <code className="font-mono text-[10px]">{client.slug}</code>
                    {client.contactEmail ? (
                      <>
                        {" · "}
                        <span>{client.contactEmail}</span>
                      </>
                    ) : null}
                  </p>
                </div>
                <StatusPill status={client.status} />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>{client.industry ?? "—"}</span>
                <TierPill tier={client.tier} />
                <span className="ml-auto">
                  {client.counts.conversations} conv · {client.counts.clientSkills} skills
                </span>
              </div>
            </Card>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function TierPill({ tier }: { tier: string }) {
  const color =
    tier === "enterprise"
      ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
      : tier === "pro"
        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
        : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300";
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${color}`}
    >
      {tier}
    </span>
  );
}

function StatusPill({ status }: { status: string }) {
  const color =
    status === "archived"
      ? "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
      : status === "suspended"
        ? "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
        : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300";
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${color}`}
    >
      {status}
    </span>
  );
}
