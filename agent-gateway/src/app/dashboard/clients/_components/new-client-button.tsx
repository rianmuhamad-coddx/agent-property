"use client";

import { useState } from "react";

import { NewClientForm } from "@/app/dashboard/clients/_components/new-client-form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

// =============================================================
// New-client modal trigger (Phase 9 T9.3). The dialog is rendered
// unconditionally so the form's internal button (cancel) can
// close it. We use Dialog open-controlled state so the modal
// resets after a successful submission.
// =============================================================

export function NewClientButton() {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>+ New Client</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>New client</DialogTitle>
          <DialogDescription>
            Create a tenant record. You can provision its Hermes
            container from the client detail page next.
          </DialogDescription>
        </DialogHeader>
        <NewClientForm onSuccess={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
