"use client";

import { useId, useLayoutEffect } from "react";

import { BROKER } from "@/lib/mock-ai";

const MAX_HEIGHT = 220;

/*
 * The message box. Grows with its text up to MAX_HEIGHT, then scrolls. Enter sends, Shift+Enter
 * adds a line, Escape stops an answer that is streaming. While Sova answers, the send button
 * becomes a stop button in place.
 */
export function Composer({
  formRef,
  inputRef,
  value,
  onChange,
  onSend,
  onStop,
  busy,
  hero = false,
  onFocusChange,
}: {
  formRef?: React.Ref<HTMLFormElement>;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  busy: boolean;
  hero?: boolean;
  onFocusChange?: (focused: boolean) => void;
}) {
  const id = useId();
  const ready = value.trim().length > 0;
  const mode = busy ? "stop" : ready ? "ready" : "idle";

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, MAX_HEIGHT) + "px";
    input.style.overflowY = input.scrollHeight > MAX_HEIGHT ? "auto" : "hidden";
  }, [value, inputRef]);

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape" && busy) {
      event.preventDefault();
      onStop();
      return;
    }
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (!busy && ready) onSend();
  }

  return (
    <form
      ref={formRef}
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) onStop();
        else if (ready) onSend();
      }}
      className="composer"
      data-hero={hero}
    >
      <label htmlFor={id} className="sr-only">
        Message Sova
      </label>
      <textarea
        ref={inputRef}
        id={id}
        rows={1}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        onFocus={() => onFocusChange?.(true)}
        onBlur={() => onFocusChange?.(false)}
        placeholder={hero ? "Ask Sova anything about your mortgage…" : "Reply to Sova…"}
        className="composer-input"
        autoComplete="off"
      />
      <div className="flex items-center justify-between gap-3 px-2.5 pb-2.5">
        {/* What Sova answers from (mock): the borrower's own file with their broker. */}
        <span className="context-chip" title="Sova answers with your mortgage file in mind">
          <svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden="true">
            <path d="M4 1.8h5.5L12.5 5v9.2H4z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
            <path d="M9.5 1.8V5h3" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
          </svg>
          <span className="truncate">Your file · {BROKER.firm}</span>
        </span>
        <button
          type="submit"
          disabled={mode === "idle"}
          data-mode={mode}
          aria-label={busy ? "Stop answering" : "Send message"}
          className="send-btn"
        >
          <span className="icon-swap">
            <svg data-show={!busy} viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
              <path d="M8 13V3.5M3.8 7.4 8 3.2l4.2 4.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <svg data-show={busy} viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
              <rect x="4.5" y="4.5" width="7" height="7" rx="1.6" fill="currentColor" />
            </svg>
          </span>
        </button>
      </div>
    </form>
  );
}
