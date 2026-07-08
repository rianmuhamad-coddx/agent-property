import { Suspense } from "react";
import { redirect } from "next/navigation";

import { auth } from "@/lib/auth";
import { LoginForm } from "@/components/auth/login-form";

/**
 * Login page (server component).
 *
 * If the visitor is already authenticated (cookie + JWT still valid), we
 * bounce straight to /dashboard so they don't see the form again.
 *
 * LoginForm is a client component that calls `signIn("credentials", …)`
 * from `next-auth/react`. We wrap it in <Suspense> because the form uses
 * `useSearchParams()` to surface "CredentialsSignin" error from the URL.
 */
export default async function LoginPage() {
  const session = await auth();
  if (session?.user) {
    redirect("/dashboard");
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 shadow-card">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Sign in to Agent Gateway
        </h1>
        <p className="mt-1 text-sm text-slate-500">Agency staff only.</p>
        <Suspense fallback={null}>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
