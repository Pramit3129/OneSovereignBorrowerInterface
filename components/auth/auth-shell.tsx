"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";

import { useSession } from "@/lib/mock-auth";

import { AuthScene } from "./auth-scene";

/*
 * The sign-in and register pages share this shell (it lives in the (auth) layout, so it stays put
 * while the form swaps): one card in the middle of a white page, standing on a faint horizon between
 * two illustrations (auth-scene.tsx).
 *
 * The forms report their status and the page answers it: the card shakes "no" at an error, the way a
 * Mac login does, and the lights come on in the houses when you get in.
 */

export type FormStatus = "idle" | "busy" | "error" | "success";

type AuthApi = {
  report: (status: FormStatus) => void;
};

const AuthContext = createContext<AuthApi | null>(null);

export function useAuthShell() {
  const api = useContext(AuthContext);
  if (!api) throw new Error("useAuthShell must be used inside <AuthShell>.");
  return api;
}

export function AuthShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const session = useSession();
  const [status, setStatus] = useState<FormStatus>("idle");
  // Moving between sign in and register starts the page afresh (state adjusted during render).
  const page = usePathname();
  const [seenPage, setSeenPage] = useState(page);
  if (seenPage !== page) {
    setSeenPage(page);
    setStatus("idle");
  }

  // The layout is kept alive (hidden) after you leave; come back to the lights off.
  useEffect(() => () => setStatus("idle"), []);

  // Already signed in: straight to your home.
  useEffect(() => {
    if (session) router.replace("/");
  }, [session, router]);

  useEffect(() => {
    router.prefetch("/");
  }, [router]);

  return (
    <AuthContext value={{ report: setStatus }}>
      <div className="auth-page relative flex min-h-dvh flex-1 flex-col overflow-x-clip bg-white" data-status={status}>
        <header className="flex h-16 shrink-0 items-center px-5 sm:px-8">
          <Link href="/login" className="group flex items-center gap-2.5 rounded-[10px] text-[15px] font-semibold tracking-[-0.01em]">
            <span className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-black text-[13px] font-semibold text-white transition-transform duration-300 ease-[var(--ease-spring)] group-active:scale-90">
              O
            </span>
            OneSovereign
          </Link>
        </header>

        <main className="flex flex-1 flex-col items-center justify-center px-4 pt-2 pb-8 sm:px-6">
          <div className="auth-stage relative w-full max-w-[420px]">
            <AuthScene />
            <div className="auth-card-shake" data-status={status}>
              <div className="auth-card materialize">{children}</div>
            </div>
          </div>
          <p className="rise-in mt-5 max-w-[420px] px-4 text-center text-xs leading-5 text-[var(--color-faint)]" style={{ animationDelay: "700ms" }}>
            Preview build: accounts are stored in this browser only, and nothing is sent to a server.
          </p>
        </main>
      </div>
    </AuthContext>
  );
}
