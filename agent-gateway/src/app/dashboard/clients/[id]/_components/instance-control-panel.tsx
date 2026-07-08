"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmButton } from "@/components/dashboard/confirm-button";
import {
  provisionInstanceAction,
  restartInstanceAction,
  startInstanceAction,
  stopInstanceAction,
  DashboardActionError,
} from "@/lib/dashboard-actions";
import { InstanceStatusBadge } from "@/components/dashboard/instance-status-badge";

// =============================================================
// Instance control panel (Phase 9 T9.4 + Phase 10 T10.5).
//
// Provision / Start fire direct (no confirmation needed —
// they're recoverable). Stop + Restart wrap in `ConfirmButton`
// so the operator acknowledges state loss for running containers.
// =============================================================

type InstanceSummary = {
  id: string;
  status: string;
  port: number | null;
  internalIp: string | null;
  containerName: string | null;
  updatedAt: Date;
} | null;

export type InstanceControlPanelProps = {
  clientId: string;
  clientSlug: string;
  instance: InstanceSummary;
};

export function InstanceControlPanel({
  clientId,
  clientSlug,
  instance,
}: InstanceControlPanelProps) {
  return (
    <Card>
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
        <div>
          <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            Hermes instance
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Docker container lifecycle for{" "}
            <code className="font-mono text-[11px]">{clientSlug}</code>.
          </p>
        </div>
        <InstanceStatusBadge status={instance?.status ?? "stopped"} size="md" />
      </div>

      {instance ? (
        <div className="space-y-3 px-5 py-4">
          <div className="grid grid-cols-1 gap-x-6 gap-y-2 text-xs sm:grid-cols-2">
            <DetailRow label="Container" value={instance.containerName ?? "—"} mono />
            <DetailRow label="Port" value={String(instance.port ?? "—")} mono />
            <DetailRow label="Internal IP" value={instance.internalIp ?? "—"} mono />
            <DetailRow
              label="Last update"
              value={instance.updatedAt.toLocaleString("en-US", {
                dateStyle: "short",
                timeStyle: "short",
              })}
            />
          </div>
        </div>
      ) : (
        <p className="px-5 py-4 text-sm text-slate-500 dark:text-slate-400">
          No Hermes container provisioned yet for this client.
        </p>
      )}

      <div className="flex flex-wrap gap-2 border-t border-slate-200 bg-slate-50/60 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/60">
        {!instance ? (
          <RunButton
            label="Provision"
            action={() => provisionInstanceAction(clientId)}
            successMessage="Provisioning started"
            intent="primary"
          />
        ) : null}
        {instance?.status === "stopped" ? (
          <RunButton
            label="Start"
            action={() => startInstanceAction(clientId)}
            successMessage="Instance start requested"
            intent="primary"
          />
        ) : null}
        {instance?.status === "running" ? (
          <ConfirmButton
            label="Stop"
            title="Stop instance?"
            description="The running Hermes container will be terminated. Any in-flight chat completions will fail. The container can be restarted from this page."
            confirmLabel="Stop instance"
            intent="destructive"
            variant="outline"
            action={() => stopInstanceAction(clientId)}
            successMessage="Instance stop requested"
          />
        ) : null}
        {instance &&
        (instance.status === "running" ||
          instance.status === "stopped" ||
          instance.status === "error" ||
          instance.status === "provisioning") ? (
          <ConfirmButton
            label="Restart"
            title="Restart instance?"
            description="Running completions will be dropped while the container cycles. Hermes will pick up the new config.yaml on the next start."
            confirmLabel="Restart instance"
            intent="secondary"
            variant="outline"
            action={() => restartInstanceAction(clientId)}
            successMessage="Instance restart requested"
          />
        ) : null}
      </div>
    </Card>
  );
}

function DetailRow({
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
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {label}
      </p>
      <p
        className={`mt-0.5 text-sm text-slate-900 dark:text-slate-50 ${mono ? "font-mono" : ""}`}
      >
        {value}
      </p>
    </div>
  );
}

function RunButton({
  label,
  action,
  successMessage,
  intent,
}: {
  label: string;
  action: () => Promise<unknown>;
  successMessage: string;
  intent: "primary" | "secondary";
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleClick() {
    setError(null);
    startTransition(async () => {
      try {
        await action();
        toast.success(successMessage);
      } catch (err) {
        const message =
          err instanceof DashboardActionError
            ? err.message
            : err instanceof Error
              ? err.message
              : "Action failed";
        setError(message);
        toast.error(message);
      }
    });
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        onClick={handleClick}
        disabled={pending}
        variant={intent === "primary" ? "default" : "outline"}
      >
        {pending ? `${label}…` : label}
      </Button>
      {error ? <p className="text-[11px] text-rose-600">{error}</p> : null}
    </div>
  );
}
