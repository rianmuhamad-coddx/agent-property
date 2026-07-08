"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { SkillEditorForm } from "@/app/dashboard/skills/_components/skill-editor-form";

// =============================================================
// Create-skill dialog trigger (Phase 9 T9.5). Edit is wired in
// the Skill detail page (separate trigger there). Both call the
// same `SkillEditorForm` and route through the same server
// actions — only the action signature differs (with vs without
// skillId).
// =============================================================

export function CreateSkillButton() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>+ New Skill</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Create skill</DialogTitle>
          <DialogDescription>
            Author a SKILL.md from scratch. The YAML frontmatter is part of
            the raw markdown body — you can paste a templated file here.
          </DialogDescription>
        </DialogHeader>
        <SkillEditorForm mode="create" onSuccess={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
