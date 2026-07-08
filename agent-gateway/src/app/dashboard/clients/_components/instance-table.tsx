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
import { ClientsCardList } from "@/app/dashboard/clients/_components/clients-card-list";
import { requireSession } from "@/lib/auth-guards";
import { clientFacets, clientList } from "@/lib/dashboard-queries";

/**
 * Clients list (`/dashboard/clients`) — Phase 9 T9.3, polished
 * Phase 10 T10.8 to render BOTH a `<Table>` (md+) AND a
 * `<ClientsCardList>` (`<md`) so the same data is reachable on
 * phone-sized viewports.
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
  const cardData = visible.map((client) => ({
    id: client.id,
    name: client.name,
    slug: client.slug,
    industry: client.industry,
    tier: client.tier,
    status: client.status,
    contactEmail: client.contactEmail,
    counts: {
      conversations: client._count.conversations,
      clientSkills: client._count.clientSkills,
    },
  }));

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            Clients
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Tenants using the platform. Click a row to view its instance,
            skills, and recent conversations.
          </p>
        </div>
        <NewClientButton />
      </header>

      <Card className="overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <ClientSearchFilters
            initialSearch={search ?? ""}
            industries={facets.industries}
            tier={tier ?? ""}
          />
        </div>
        {visible.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            {search || industry || tier
              ? "No clients match the current filters."
              : "No clients yet. Create one to provision a Hermes instance."}
          </div>
        ) : (
          <>
            <Table className="hidden md:table">
              <TableHeader>
                <TableRow>
                  <TableHead>Client</TableHead>
                  <TableHead>Industry</TableHead>
                  <TableHead>Tier</TableHead>
                  <TableHead>Status</TableHead>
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
                        <span className="block text-sm font-medium text-slate-900 dark:text-slate-50">
                          {client.name}
                        </span>
                        <span className="block text-xs text-slate-500 dark:text-slate-400">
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
                    <TableCell className="text-sm text-slate-700 dark:text-slate-200">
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
                    <TableCell className="text-right text-xs text-slate-500 dark:text-slate-400">
                      <span title="conversations">{client._count.conversations} conv</span>
                      <span className="ml-2" title="skill assignments">
                        {client._count.clientSkills} skills
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            <ClientsCardList rows={cardData} />
          </>
        )}
        {hasMore ? (
          <div className="border-t border-slate-200 bg-slate-50/60 px-5 py-2 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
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
