"use client";

// =============================================================
// Phase 12 T12.3 (soft) — Revoke API key via ConfirmButton.
//
// Soft-revoke = PATCH { isActive: false }. The api_keys row stays;
// `lastUsedAt` and `createdAt` remain queryable for support
// diagnostics. To actually remove the row, use DeleteApiKeyButton
// instead (hard delete).
// =============================================================

import { ConfirmButton } from "@/components/dashboard/confirm-button";
import { revokeApiKeyAction } from "@/lib/dashboard-actions";

export type RevokeApiKeyButtonProps = {
  clientId: string;
  keyId: string;
  keyName: string;
  keyPrefix: string;
};

export function RevokeApiKeyButton({
  clientId,
  keyId,
  keyName,
  keyPrefix,
}: RevokeApiKeyButtonProps) {
  return (
    <ConfirmButton
      label="Revoke"
      title={`Revoke "${keyName}"?`}
      description={`Calls to this key will start failing immediately (Bearer auth will reject it). The row stays in the audit log so you can still see when it was last used. Use "Delete" below for a hard removal. (Prefix ${keyPrefix}…)`}
      confirmLabel="Revoke key"
      cancelLabel="Keep active"
      intent="destructive"
      variant="outline"
      size="sm"
      action={() => revokeApiKeyAction(clientId, keyId)}
      successMessage={`API key "${keyName}" revoked`}
    />
  );
}
