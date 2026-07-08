import Link from "next/link";

import { InstanceStatusBadge } from "@/components/dashboard/instance-status-badge";
import { Card } from "@/components/ui/card";

// =============================================================
// Container-health list for the Overview (Phase 9 T9.2). Server
// component — consumes the projection from `containerHealthFeed`
// and renders each instance with a clickable link to the owning
// client detail page.
// =============================================================

type InstanceRow = {
  id: string;
  clientId: string | null;
  status: string;
  port: number | null;
  containerName: string | null;
  updatedAt: Date;
  client: { slug: string; name: string } | null;
};

export type ContainerHealthFeedProps = {
  instances: InstanceRow[];
};

export function ContainerHealthFeed({ instances }: ContainerHealthFeedProps) {
  if (instances.length === 0) {
    return (
      <Card className="p-6 text-sm text-slate-500">
        No Hermes instances yet. Provision one from a{" "}
        <Link
          href="/dashboard/clients"
          className="font-medium text-slate-700 underline-offset-2 hover:underline"
        >
          client detail page
        </Link>
        .
      </Card>
    );
  }

  return (
    <Card>
      <ul role="list" className="divide-y divide-slate-200">
        {instances.map((inst) => (
          <li
            key={inst.id}
            className="flex items-center justify-between gap-4 px-5 py-3"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <InstanceStatusBadge status={inst.status} />
                <span className="text-sm font-medium text-slate-900">
                  {inst.client?.name ?? inst.clientId ?? "—"}
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-500">
                {inst.containerName ? (
                  <>
                    <code className="font-mono text-[11px] text-slate-600">
                      {inst.containerName}
                    </code>
                    {inst.port ? (
                      <>
                        {" · port "}
                        <code className="font-mono text-[11px] text-slate-600">
                          {inst.port}
                        </code>
                      </>
                    ) : null}
                  </>
                ) : (
                  <em className="text-slate-400">No container</em>
                )}
              </p>
            </div>
            <div className="text-right text-xs text-slate-500">
              <p>{formatAge(inst.updatedAt)}</p>
              {inst.clientId ? (
                <Link
                  href={`/dashboard/clients/${inst.clientId}`}
                  className="font-medium text-slate-700 underline-offset-2 hover:underline"
                >
                  View
                </Link>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function formatAge(date: Date): string {
  const ms = Date.now() - date.getTime();
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  return `${day}d ago`;
}
