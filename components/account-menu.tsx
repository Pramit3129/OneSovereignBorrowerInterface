"use client";

import { useEffect, useId, useRef, useState } from "react";

import { fullName, initials, signOut, useSession } from "@/lib/auth";

import { useToast } from "./toast-provider";

/*
 * The signed-in user and a way out. `avatar` is a round button for the top header (the menu drops
 * from its top right); `row` is a full-width sidebar row (the menu rises from its bottom left).
 * Signed out, it's a plain "Sign in" button that opens the auth dialog.
 */
export function AccountMenu({ variant = "avatar", onSignIn }: { variant?: "avatar" | "row"; onSignIn?: () => void }) {
  const user = useSession();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!user) {
    return (
      <button type="button" onClick={onSignIn} className="btn btn-secondary">
        Sign in
      </button>
    );
  }

  const name = fullName(user);

  async function handleSignOut() {
    setOpen(false);
    await signOut();
    toast.showSuccess("Signed out.");
  }

  const side = variant === "row" ? "top" : "bottom";
  const place = side === "top" ? "bottom-[calc(100%+6px)] left-0" : "top-[calc(100%+8px)] right-0";

  return (
    <div ref={root} className={"relative " + (variant === "row" ? "w-full" : "")}>
      {variant === "avatar" ? (
        <button
          ref={trigger}
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={menuId}
          aria-label={"Account: " + name}
          className="avatar h-8 w-8 text-[12px] transition-[transform,box-shadow] duration-150 ease-[var(--ease-out-soft)] hover:shadow-[0_0_0_4px_rgba(0,0,0,0.05)] active:scale-90"
        >
          {initials(name)}
        </button>
      ) : (
        <button
          ref={trigger}
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={menuId}
          className="account-row"
        >
          <span className="avatar h-7 w-7 text-[11px]">{initials(name)}</span>
          <span className="min-w-0 flex-1 truncate text-left text-[13px] font-medium text-[var(--color-ink)]">{name}</span>
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true" className="shrink-0 text-[var(--color-faint)]">
            <path d="M5 6.5 8 3.5l3 3M5 9.5l3 3 3-3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}

      <div
        id={menuId}
        role="menu"
        data-open={open}
        data-side={side}
        className={
          "menu-pop absolute z-50 w-64 rounded-xl border border-[var(--color-frame)] bg-white p-1.5 shadow-[var(--shadow-float)] " + place
        }
      >
        <div className="flex items-center gap-3 px-2.5 pt-2 pb-3">
          <span className="avatar h-9 w-9 text-[13px]">{initials(name)}</span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-medium">{name}</span>
            <span className="truncate text-xs text-[var(--color-muted)]">{user.email}</span>
          </span>
        </div>
        <div className="my-1 h-px bg-[var(--color-frame)]" />
        <button type="button" role="menuitem" tabIndex={open ? 0 : -1} onClick={handleSignOut} className="menu-item">
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true" className="text-[var(--color-muted)]">
            <path d="M6.5 2.5h-3a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h3M10.5 11l3-3-3-3M13.5 8H6.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Sign out
        </button>
      </div>
    </div>
  );
}
