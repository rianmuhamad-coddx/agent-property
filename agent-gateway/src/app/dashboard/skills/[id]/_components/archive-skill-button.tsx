"use client";

// Phase 10 T10.5 — destructive-action ConfirmButton for the
// "Archive" action on the skill detail page. Wraps the
// `archiveSkillAction` server action with an AlertDialog so the
// operator acknowledges the on-delete Restrict fallback (we
// soft-archive, NOT hard-delete, but the dashboard copy should
// still match WIREFRAMES' "are you sure?" pattern).

import { ConfirmButton } from "@/components/dashboard/confirm-button";
import { archiveSkillAction } from "@/lib/dashboard-actions";

export type ArchiveSkillButtonProps = {
  skillId: string;
  skillName: string;
};

export function ArchiveSkillButton({
  skillId,
  skillName,
}: ArchiveSkillButtonProps) {
  return (
    <ConfirmButton
      label="Archive"
      title={`Archive "${skillName}"?`}
      description="The Skill will be soft-archived (isPublished = false) and stop appearing in client assignment dropdowns. Existing assignments stay intact; you can re-publish later from the edit dialog."
      confirmLabel="Archive skill"
      cancelLabel="Keep skill"
      intent="destructive"
      variant="outline"
      action={() => archiveSkillAction(skillId)}
      successMessage={`Skill "${skillName}" archived`}
    />
  );
}
