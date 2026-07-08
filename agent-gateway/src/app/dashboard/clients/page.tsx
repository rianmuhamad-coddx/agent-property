import Link from "next/link";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card } from "@/components/ui/card";
import { NewClientButton } from "@/app/dashboard/clients/_components/new-client-button";
import { ClientSearchFilters } from "@/app/dashboard/clients/_components/client-search-filters";
import { requireSession } from "@/lib/auth-guards";
import { clientFacets, clientList } from "@/lib/dashboard-queries";

/**
 * Clients list (`/dashboard/clients`) — Phase 9 T9.3.
 *
 * Filters via URL search params (server-rendered, no client-side
 * fetch). `searchQuery` is shared with the Client detail page's
 * "back-to-list" link.
 */
export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireSession();

  const params = await searchParams;
  const search = typeof params.search === "string" ? params.search : undefined;
  const industry =
    typeof params.industry === "string" ? params.industry : undefined;
  const tierParam = typeof params.tier === "string" ? params.tier : undefined;
  const tier =
    tierParam === "basic" || tierParam === "pro" || tierParam === "enterprise"
      ? tierParam
      : undefined;

  const [rows, facets] = await Promise.all([
    clientList({ search, industry, tier }),
    clientFacets(),
  ]);

  const visible = rows.slice(0, 50);
  const hasMore = rows.length > 50;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Clients
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Tenants using the platform. Click a row to view its instance,
            skills, and recent conversations.
          </p>
        </div>
        <NewClientButton />
      </header>

      <Card className="overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50/60 px-5 py-3">
          <ClientSearchFilters
            initialSearch={search ?? ""}
            industries={facets.industries}
            tier={tier ?? ""}
          />
        </div>
        {visible.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            {search || industry || tier
              ? "No clients match the current filters."
              : "No clients yet. Create one to provision a Hermes instance."}
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Client</TableHead>
                <TableHead>Industry</TableHead>
                <TableHead>Tier</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Instance</TableHead>
                <TableHead className="text-right">Counts</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((client) => (
                <TableRow key={client.id}>
                  <TableCell>
                    <Link
                      href={`/dashboard/clients/${client.id}`}
                      className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-300"
                    >
                      <span className="block text-sm font-medium text-slate-900">
                        {client.name}
                      </span>
                      <span className="block text-xs text-slate-500">
                        <code className="font-mono text-[10px]">
                          {client.slug}
                        </code>
                        {client.contactEmail ? (
                          <>
                            {" · "}
                            <span>{client.contactEmail}</span>
                          </>
                        ) : null}
                      </span>
                    </Link>
                  </TableCell>
                  <TableCell className="text-sm text-slate-700">
                    {client.industry ?? (
                      <span className="text-slate-400">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <TierPill tier={client.tier} />
                  </TableCell>
                  <TableCell>
                    <StatusPill status={client.status} />
                  </TableCell>
                  <TableCell>
                    <span className="text-xs text-slate-500">
                      container health
                    </span>
                  </TableCell>
                  <TableCell className="text-right text-xs text-slate-500">
                    <span title="conversations">{client._count.conversations} conv</span>
                    <span className="ml-2" title="skill assignments">
                      {client._count.clientSkills} skills
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {hasMore ? (
          <div className="border-t border-slate-200 bg-slate-50/60 px-5 py-2 text-center text-xs text-slate-500">
            Showing top {visible.length} — refine filters to narrow the list.
          </div>
        ) : null}
      </Card>
    </div>
  );
}

function TierPill({ tier }: { tier: string }) {
  const color =
    tier === "enterprise"
      ? "bg-indigo-50 text-indigo-700"
      : tier === "pro"
        ? "bg-emerald-50 text-emerald-700"
        : "bg-slate-100 text-slate-700";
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
      ? "bg-slate-100 text-slate-500"
      : status === "suspended"
        ? "bg-amber-50 text-amber-700"
        : "bg-emerald-50 text-emerald-700";
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${color}`}
    >
      {status}
    </span>
  );
}
