import { Card } from "@/components/ui/card";

// =============================================================
// Read-only client metadata card (Phase 9 T9.4). Server
// component. Surfaces the row's identifying fields in a 2-column
// layout so the operator has the contact details next to the
// tier + status pills.
// =============================================================

export type ClientInfoCardProps = {
  client: {
    id: string;
    slug: string;
    name: string;
    industry: string;
    tier: string;
    status: string;
    contactEmail: string | null;
    contactPhone: string | null;
    timezone: string | null;
    createdAt: Date;
    updatedAt: Date;
  };
};

export function ClientInfoCard({ client }: ClientInfoCardProps) {
  return (
    <Card>
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
        <h2 className="text-sm font-semibold text-slate-700">Client info</h2>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-500">
          {client.status}
        </span>
      </div>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-4 px-5 py-4 sm:grid-cols-2">
        <Row label="Display name" value={client.name} />
        <Row label="Industry" value={client.industry} />
        <Row label="Tier" value={client.tier} mono />
        <Row label="Timezone" value={client.timezone ?? "UTC"} mono />
        <Row
          label="Contact email"
          value={client.contactEmail ?? "—"}
          mono={Boolean(client.contactEmail)}
        />
        <Row
          label="Contact phone"
          value={client.contactPhone ?? "—"}
          mono={Boolean(client.contactPhone)}
        />
      </dl>
    </Card>
  );
}

function Row({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </dt>
      <dd
        className={`mt-0.5 text-sm text-slate-900 ${mono ? "font-mono" : ""}`}
      >
        {value}
      </dd>
    </div>
  );
}
