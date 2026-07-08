"use client";

import { useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Login form — client component.
 *
 * Calls `signIn("credentials", …)` from `next-auth/react` with
 * `redirect: false` so we can show an inline error instead of a redirect
 * loop on bad credentials. On success, push the user to /dashboard and
 * refresh the server tree so the new cookie is picked up immediately.
 *
 * The `?error=CredentialsSignin` URL param lets the server-rendered page
 * prefill the error state if NextAuth redirects back here itself (e.g.
 * expired JWT after cookie refresh).
 */
export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialError =
    searchParams.get("error") === "CredentialsSignin"
      ? "Invalid email or password."
      : null;
  const [error, setError] = useState<string | null>(initialError);
  const [isPending, startTransition] = useTransition();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");
    startTransition(async () => {
      const res = await signIn("credentials", {
        email,
        password,
        redirect: false,
      });
      if (!res || res.error) {
        setError("Invalid email or password.");
        return;
      }

      // Honor the `?from=…` query param set by middleware when bouncing an
      // unauthenticated user from a protected URL. Reject anything that is
      // not a same-origin path (`/` and not `//`) so a hostile querystring
      // cannot turn this into an open redirect.
      const rawFrom = searchParams.get("from");
      const safeFrom =
        rawFrom && rawFrom.startsWith("/") && !rawFrom.startsWith("//")
          ? rawFrom
          : null;
      router.replace(safeFrom ?? "/dashboard");
      router.refresh();
    });
  }

  return (
    <form
      onSubmit={onSubmit}
      className="mt-6 space-y-4"
      aria-label="Login form"
      noValidate
    >
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="email"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          required
          autoComplete="current-password"
        />
      </div>
      {error ? (
        <p role="alert" className="text-sm text-rose-700">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={isPending} className="w-full">
        {isPending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
