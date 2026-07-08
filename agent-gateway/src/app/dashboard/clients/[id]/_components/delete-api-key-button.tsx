"use client";

// =============================================================
// Phase 12 T12.4 — Delete API key via ConfirmButton.
//
// Hard delete = removes the api_keys row entirely. The keyPrefix
// and name are NOT recoverable after this. Operators should
// usually prefer RevokeApiKeyButton (soft) so the audit row
// stays — Delete is the last-resort path for fully-leaked
// keys that you want scrubbed from the DB.
// =============================================================

import { ConfirmButton } from "@/components/dashboard/confirm-button";
import { deleteApiKeyAction } from "@/lib/dashboard-actions";

export type DeleteApiKeyButtonProps = {
  clientId: string;
  keyId: string;
  keyName: string;
  keyPrefix: string;
};

export function DeleteApiKeyButton({
  clientId,
  keyId,
  keyName,
  keyPrefix,
}: DeleteApiKeyButtonProps) {
  return (
    <ConfirmButton
      label="Delete"
      title={`Delete "${keyName}"?`}
      description={`This is a HARD delete — the row will be removed from the database and the name + prefix ${keyPrefix}… will no longer appear anywhere. For most situations, "Revoke" is the safer choice (preserves the audit row + lastUsedAt).`}
      confirmLabel="Delete key"
      cancelLabel="Keep"
      intent="destructive"
      variant="outline"
      size="sm"
      action={() => deleteApiKeyAction(clientId, keyId)}
      successMessage={`API key "${keyName}" deleted`}
    />
  );
}
