"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { useSession } from "@/lib/mock-auth";

import { AiFace } from "./ai-face";

/*
 * Shows its children only to a signed-in user (mock auth, see lib/mock-auth.ts). Signed out goes to
 * /login. The session lives in the browser, so the server and the first client render show a quiet placeholder instead of the page.
 */
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const session = useSession();
  const router = useRouter();

  useEffect(() => {
    if (session === undefined) return;
    if (session === null) router.replace("/login");
  }, [session, router]);

  if (!session) {
    return (
      <div className="flex min-h-dvh flex-1 items-center justify-center" aria-busy="true" aria-label="Loading">
        <span className="auth-pending">
          <AiFace size={36} live={false} />
        </span>
      </div>
    );
  }
  return <>{children}</>;
}
