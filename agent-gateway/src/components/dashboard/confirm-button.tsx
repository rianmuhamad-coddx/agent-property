"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// =============================================================
// Phase 10 T10.5 — ConfirmButton wraps destructive actions in
// an AlertDialog. The button text and the dialog copy are both
// configurable so the same component is reused for Stop, Archive,
// Remove (skill assignment), and any future destructive call.
//
// Server action is invoked with `useTransition` so the cancel
// button stays disabled while the action is in flight.
// =============================================================

export type ConfirmIntent = "primary" | "destructive" | "secondary";

export type ConfirmButtonProps = {
  /** Visible label on the trigger button (e.g. "Stop"). */
  label: string;
  /** Confirmation dialog title (e.g. "Stop instance?"). */
  title: string;
  /** Body copy explaining the consequences of the action. */
  description: string;
  /** Action label inside the dialog ("Stop instance", etc). */
  confirmLabel: string;
  /** Optional cancel label. Defaults to "Cancel". */
  cancelLabel?: string;
  /** Server action invoked on confirm. Resolves on success. */
  action: () => Promise<unknown>;
  /** Toast text on success. */
  successMessage: string;
  /** Visual intent — `destructive` styles the action button red. */
  intent?: ConfirmIntent;
  /** Optional Tailwind className on the trigger button. */
  className?: string;
  /** Render a normal `<Button>` variant on the trigger when styled. */
  variant?: "default" | "outline" | "ghost";
  /** Optional size. */
  size?: "default" | "sm";
};

const intentToVariant: Record<ConfirmIntent, "default" | "destructive" | "outline" | "secondary"> = {
  primary: "default",
  destructive: "destructive",
  secondary: "outline",
};

export function ConfirmButton({
  label,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  action,
  successMessage,
  intent = "secondary",
  className,
  variant,
  size,
}: ConfirmButtonProps) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function runConfirmed() {
    setError(null);
    startTransition(async () => {
      try {
        await action();
        toast.success(successMessage);
        setOpen(false);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Unknown error.";
        setError(msg);
        toast.error(msg);
      }
    });
  }

  const triggerVariant = variant ?? intentToVariant[intent];

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <AlertDialogTrigger asChild>
        <Button
          variant={triggerVariant}
          size={size}
          className={cn("font-medium", className)}
        >
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
          {error ? (
            <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
              {error}
            </p>
          ) : null}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>
            {cancelLabel}
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault();
              runConfirmed();
            }}
            disabled={pending}
            // Use the destructive variant from buttonVariants for
            // the "real" action button. Internally still driven by
            // cn(buttonVariants({ variant: destructive })).
            className={buttonVariants({
              variant: intent === "destructive" ? "destructive" : "default",
            })}
          >
            {pending ? "Working…" : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
