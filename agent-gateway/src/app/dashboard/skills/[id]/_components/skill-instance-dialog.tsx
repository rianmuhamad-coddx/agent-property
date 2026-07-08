"use client";

import { useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { SkillEditorForm } from "@/app/dashboard/skills/_components/skill-editor-form";

// =============================================================
// Edit-skill dialog wrapper (Phase 9 T9.5). Reuses the same
// `SkillEditorForm` as the library page (create mode), but in
// `update` mode with pre-filled values.
// =============================================================

export type SkillInstanceDialogProps = {
  skill: {
    id: string;
    name: string;
    version: string;
    displayName: string;
    description: string;
    category: string;
    industry: string | null;
    license: string | null;
    compatibility: string | null;
    changelog: string | null;
    skillMd: string;
    isPublished: boolean;
  };
};

export function SkillInstanceDialog({ skill }: SkillInstanceDialogProps) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">Edit</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit skill</DialogTitle>
          <DialogDescription>
            Version is mandatory on update per SKILLS_SPEC. Sending the same
            version is allowed; bumping is encouraged for new content.
          </DialogDescription>
        </DialogHeader>
        <SkillEditorForm
          mode="update"
          skill={skill}
          onSuccess={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
