"use client";

import { useEffect, useRef, useState } from "react";

import type { Borrower } from "@/lib/auth";

import { RegisterForm, SignInForm } from "./auth-forms";

/*
 * Sign in or create an account without leaving the chat. The card looks like the auth page's, in
 * place over the chat; the form switches between sign in and register inside the same dialog.
 * The chat renders it only while it is open, so it starts fresh each time.
 */
export function AuthModal({ onClose, onDone }: { onClose: () => void; onDone: (borrower: Borrower) => void }) {
  const [mode, setMode] = useState<"signin" | "register">("signin");
  const dialog = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  // Escape closes it, and the page behind does not scroll.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") closeRef.current();
    }
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, []);

  // Focus the first field when the dialog opens and when its mode changes.
  useEffect(() => {
    const first = dialog.current?.querySelector<HTMLInputElement>("input");
    first?.focus();
  }, [mode]);

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto px-4 py-8">
      <div className="fixed inset-0 bg-[rgba(15,15,14,0.28)]" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={mode === "signin" ? "Sign in" : "Create account"}
        className="auth-card relative z-10 w-full max-w-[420px]"
      >
        <button type="button" onClick={onClose} aria-label="Close" className="icon-btn absolute top-4 right-4">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
        {mode === "signin" ? (
          <SignInForm key="signin" onDone={onDone} onSwitch={() => setMode("register")} />
        ) : (
          <RegisterForm key="register" onDone={onDone} onSwitch={() => setMode("signin")} />
        )}
      </div>
    </div>
  );
}
