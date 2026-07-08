"use client";

// Phase 10 T10.5 — destructive-action ConfirmButton for the
// "Archive" action on the client detail page. Wraps the
// `archiveClientAction` server action with an AlertDialog so
// the operator acknowledges the soft-archive (status = archived)
// + stopped-instance fallback before pulling the trigger.

import { ConfirmButton } from "@/components/dashboard/confirm-button";
import { archiveClientAction } from "@/lib/dashboard-actions";

export type ArchiveClientButtonProps = {
  clientId: string;
  clientName: string;
};

export function ArchiveClientButton({
  clientId,
  clientName,
}: ArchiveClientButtonProps) {
  return (
    <ConfirmButton
      label="Archive"
      title={`Archive "${clientName}"?`}
      description="The client will be marked archived and hidden from the default Clients list. Active instances are stopped first; skill assignments remain intact for audit. You can restore the client from the archived tab."
      confirmLabel="Archive client"
      cancelLabel="Keep client"
      intent="destructive"
      variant="outline"
      action={() => archiveClientAction(clientId)}
      successMessage={`Client "${clientName}" archived`}
    />
  );
}
