"use client";

import { useEffect, useId, useRef, useState } from "react";

import { ContactCard, PhoneIcon } from "./contact-card";

/*
 * "Contact broker" in the top bars: a popover with the contact card, signed in or not. On small
 * screens the popover is placed against the header (which must be positioned), so it stays on
 * screen wherever the button sits.
 */
export function ContactButton() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialogId = useId();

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

  return (
    <div ref={root} className="sm:relative">
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={dialogId}
        aria-label="Contact broker"
        className="btn btn-ghost gap-1.5 text-[13px]"
      >
        <PhoneIcon />
        <span className="hidden sm:inline">Contact broker</span>
      </button>
      <div
        id={dialogId}
        role="dialog"
        aria-label="Contact broker"
        data-open={open}
        inert={!open}
        className="menu-pop absolute top-[calc(100%-6px)] right-3 z-50 w-[min(20rem,calc(100vw-1.5rem))] rounded-xl shadow-[var(--shadow-float)] sm:top-[calc(100%+8px)] sm:right-0"
      >
        <ContactCard />
      </div>
    </div>
  );
}
