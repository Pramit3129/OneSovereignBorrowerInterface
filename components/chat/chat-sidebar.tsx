"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { ART, DocArt, type DocKind, INK } from "../landing-art";
import type { ChatMessage } from "./chat-thread";

/*
 * The borrower's sidebar, after Notion's: the workspace (and account) at the top, a couple of
 * actions, then the pages, here chats. Each chat wears the same art as the starter card it most
 * resembles, the way Notion pages wear an icon, so the list can be scanned by topic.
 */

export type SidebarChat = { id: string; title: string; updatedAt: number; messages: ChatMessage[] };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const SPRING = "cubic-bezier(0.2, 0.9, 0.3, 1)";
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

// Only rendered in the browser (RequireRole waits for the session), so reading navigator is safe.
export const MOD_KEY = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘" : "Ctrl ";

function clock() {
  return Date.now();
}

// "now", "5m", "3h", then the weekday for this week and the date before that.
function ago(at: number, now: number) {
  const diff = Math.max(0, now - at);
  if (diff < MINUTE) return "now";
  if (diff < HOUR) return Math.floor(diff / MINUTE) + "m";
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  if (at >= midnight) return Math.floor(diff / HOUR) + "h";
  if (diff < 6 * DAY) return new Date(at).toLocaleDateString(undefined, { weekday: "short" });
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

type ChatArt = DocKind | "talk";

// Same order of precedence as the mock replies: documents before money before rates.
const TOPIC_ART: [RegExp, ChatArt][] = [
  [/document|paper|upload|checklist|\bt4\b|\bnoa\b|pay ?stub/i, "applications"],
  [/afford|budget|income|salary|earn|\$\s?\d|\d+\s?k\b/i, "pnw"],
  [/\brates?\b|fixed|variable|prime|renew/i, "credit"],
  [/status|application|where|approv|apprais|condition/i, "appraisal"],
  [/closing|cost|down ?payment|gift|penalt|fee|insurance|cmhc/i, "income"],
  [/offer|contract|purchase/i, "cps"],
];

function artFor(chat: SidebarChat): ChatArt {
  const text = chat.messages.find((message) => message.role === "user")?.text ?? chat.title;
  return TOPIC_ART.find(([pattern]) => pattern.test(text))?.[1] ?? "talk";
}

function isAnswering(chat: SidebarChat) {
  const last = chat.messages[chat.messages.length - 1];
  return last?.role === "assistant" && (last.status === "thinking" || last.status === "streaming");
}

export function ChatSidebar({
  chats,
  activeId,
  onSelect,
  onDelete,
  onClose,
  onCollapse,
}: {
  chats: SidebarChat[];
  activeId: string | null;
  onSelect: (id: string | null) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
  onCollapse: () => void;
}) {
  const [now, setNow] = useState(clock);
  const [query, setQuery] = useState("");
  const [leaving, setLeaving] = useState<string | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLDivElement>(null);
  const positions = useRef<Map<string, number> | null>(null);
  const leaveTimer = useRef(0);

  // "5m" should become "6m" without a reload.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);

  // ⌘K / Ctrl K: jump to search. Both copies of the sidebar (rail and drawer) listen; only the
  // visible one has an input that can take focus.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      const input = search.current;
      if (!input || input.offsetParent === null || input.closest("[inert]")) return;
      event.preventDefault();
      input.focus();
      input.select();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const needle = query.trim().toLowerCase();
  const sorted = [...chats].sort((a, b) => b.updatedAt - a.updatedAt);
  const rows = needle
    ? sorted.filter((chat) => chat.title.toLowerCase().includes(needle) || chat.messages.some((message) => message.text.toLowerCase().includes(needle)))
    : sorted;

  // Rows that move (a chat jumps to the top when you write in it, one closes the gap left by a
  // delete) glide to their new place, and the selection glides with them (FLIP).
  useLayoutEffect(() => {
    const root = list.current;
    if (!root) return;
    const animate = root.offsetParent !== null && !window.matchMedia(REDUCED_MOTION).matches;
    const before = positions.current;
    const next = new Map<string, number>();
    for (const row of root.querySelectorAll<HTMLElement>("[data-chat-id]")) {
      const id = row.dataset.chatId!;
      next.set(id, row.offsetTop);
      if (!animate || !before) continue;
      const was = before.get(id);
      if (was === undefined) {
        row.animate([{ opacity: 0, transform: "translateY(-6px) scale(0.98)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: SPRING });
      } else if (was !== row.offsetTop) {
        row.animate([{ transform: `translateY(${was - row.offsetTop}px)` }, { transform: "none" }], { duration: 380, easing: SPRING });
      }
    }
    positions.current = next;

    const highlight = pill.current;
    if (!highlight) return;
    const target = activeId && activeId !== leaving ? root.querySelector<HTMLElement>(`[data-chat-id="${CSS.escape(activeId)}"]`) : null;
    if (!target) {
      highlight.dataset.show = "false";
      return;
    }
    const place = () => {
      highlight.style.transform = `translateY(${target.offsetTop}px)`;
      highlight.style.height = target.offsetHeight + "px";
    };
    if (highlight.dataset.show === "true") {
      place();
    } else {
      // Appearing: fade in where the row is, rather than sliding from wherever it was last.
      highlight.style.transition = "none";
      place();
      void highlight.offsetHeight;
      highlight.style.transition = "";
      highlight.dataset.show = "true";
    }
  });

  function remove(id: string) {
    if (window.matchMedia(REDUCED_MOTION).matches) {
      onDelete(id);
      return;
    }
    setLeaving(id);
    window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => {
      setLeaving(null);
      onDelete(id);
    }, 160);
  }

  return (
    <aside className="side flex h-dvh w-[268px] shrink-0 flex-col border-r border-[var(--color-frame)] bg-[var(--color-warm-2)]">
      <div className="flex h-14 shrink-0 items-center gap-1 px-2">
        <span className="flex min-w-0 flex-1 items-center gap-2.5 px-1.5">
          <span className="side-mark">O</span>
          <span className="truncate text-[14px] font-semibold tracking-[-0.01em] text-[var(--color-ink)]">OneSovereign</span>
        </span>
        <button type="button" onClick={onCollapse} aria-label="Hide sidebar" data-tip={`Hide sidebar  ${MOD_KEY}\\`} className="icon-btn side-collapse hidden md:inline-flex">
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
            <path d="M8.5 4.5 5 8l3.5 3.5M12.5 4.5 9 8l3.5 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button type="button" onClick={onClose} aria-label="Close chats" className="icon-btn md:hidden">
          <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <div className="flex flex-col gap-px px-2 pt-1">
        <button type="button" onClick={() => onSelect(null)} aria-current={activeId === null ? "page" : undefined} className="side-row side-new">
          <span className="side-icon">
            <ComposeIcon />
          </span>
          New chat
        </button>
        <label className="side-row side-search">
          <span className="side-icon">
            <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
              <circle cx="7.2" cy="7.2" r="4.4" stroke="currentColor" strokeWidth="1.35" />
              <path d="m10.5 10.5 3 3" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
            </svg>
          </span>
          <input
            ref={search}
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              event.stopPropagation();
              if (query) setQuery("");
              else event.currentTarget.blur();
            }}
            placeholder="Search"
            aria-label="Search chats"
            enterKeyHint="search"
            autoComplete="off"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-[var(--color-muted)]"
          />
          {query ? (
            <button type="button" onClick={() => { setQuery(""); search.current?.focus(); }} aria-label="Clear search" className="side-clear">
              <svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true">
                <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          ) : (
            <kbd className="side-kbd">{MOD_KEY}K</kbd>
          )}
        </label>
      </div>

      <nav aria-label="Chats" className="side-scroll no-scrollbar min-h-0 flex-1 overflow-y-auto px-2 pt-5 pb-6">
        <p className="side-label">{needle ? "Results" : "Chats"}</p>

        {chats.length === 0 && <p className="side-ghost">Your first chat will appear here</p>}
        {chats.length > 0 && rows.length === 0 && (
          <p className="px-2 py-1.5 text-[13px] leading-5 text-[var(--color-faint)]">
            Nothing matches “{query.trim()}”.
          </p>
        )}

        <div ref={list} className="relative">
          <div ref={pill} className="side-pill" data-show="false" aria-hidden="true" />
          <ul className="relative flex flex-col gap-px">
            {rows.map((chat) => {
              const busy = isAnswering(chat);
              return (
                <li key={chat.id} data-chat-id={chat.id} data-leaving={leaving === chat.id || undefined} className="side-item">
                  <button type="button" onClick={() => onSelect(chat.id)} aria-current={chat.id === activeId ? "page" : undefined} className="side-row side-chat">
                    <span className="side-icon side-art">
                      <ChatArtIcon kind={artFor(chat)} />
                    </span>
                    <span className="min-w-0 flex-1 truncate">{chat.title}</span>
                    {busy ? (
                      <span className="side-busy" role="status" aria-label="Sova is answering">
                        <i />
                        <i />
                        <i />
                      </span>
                    ) : (
                      <span className="side-time">{ago(chat.updatedAt, now)}</span>
                    )}
                  </button>
                  <button type="button" onClick={() => remove(chat.id)} aria-label={`Delete "${chat.title}"`} className="side-delete">
                    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
                      <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.3a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-8.3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </nav>
    </aside>
  );
}

function ChatArtIcon({ kind }: { kind: ChatArt }) {
  if (kind !== "talk") return <DocArt kind={kind} size={18} weight={2.9} />;
  // A speech bubble in the same hand: ink line work over an offset colour blob.
  return (
    <svg viewBox="0 0 48 48" width="18" height="18" fill="none" stroke={INK} strokeWidth={2.9} strokeLinecap="round" strokeLinejoin="round" className="shrink-0 overflow-visible" aria-hidden="true">
      <circle cx="31" cy="17" r="12" fill={ART.green} stroke="none" opacity=".9" />
      <path fill="#fff" d="M11 10h24a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4H22l-8 7v-7h-3a4 4 0 0 1-4-4V14a4 4 0 0 1 4-4Z" />
      <path d="M16 21h.01M23 21h.01M30 21h.01" strokeWidth={4.4} />
    </svg>
  );
}

export function ComposeIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true" className="shrink-0">
      <path d="M13 8.6V12a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 12V5a1.5 1.5 0 0 1 1.5-1.5h3.4" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
      <path d="M11.6 2.4a1.3 1.3 0 0 1 1.9 1.9L8.2 9.6 5.8 10.2l.6-2.4Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
    </svg>
  );
}
