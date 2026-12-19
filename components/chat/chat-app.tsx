"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { type MockUser, firstName, useSession } from "@/lib/mock-auth";
import { BROKER, type Reply, STARTERS, replyTo, thinkingTime, tokenize } from "@/lib/mock-ai";

import { AccountMenu } from "../account-menu";
import { AiFace, type FaceMood, type Gaze } from "../ai-face";
import { DocArt } from "../landing-art";
import { Reveal } from "../motion";
import { useToast } from "../toast-provider";
import { Composer } from "./chat-composer";
import { ChatSidebar, ComposeIcon, MOD_KEY } from "./chat-sidebar";
import { type ChatMessage, Thread } from "./chat-thread";

/*
 * The borrower's home: a chat with Sova. Everything is mocked in the browser (lib/mock-ai.ts):
 * replies are canned, "thinking" is a timer, and chats are kept per user in localStorage.
 */

type Chat = { id: string; title: string; createdAt: number; updatedAt: number; messages: ChatMessage[] };

type Stream = { chatId: string; messageId: string; full: string; tokens: string[]; index: number; timer: number };

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const RAIL_KEY = "os.mock.sidebar";

function uid() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
}

// The current time, read only in event handlers and state initializers, never while rendering.
function clock() {
  return Date.now();
}

function titleFrom(text: string) {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 42 ? line.slice(0, 40).trimEnd() + "…" : line;
}

// A reload mid-answer finishes the answer rather than leaving it half typed.
function loadChats(key: string): Chat[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.map((chat: Chat) => ({
      ...chat,
      messages: chat.messages.map((message) =>
        message.status === "thinking" || message.status === "streaming" ? { ...message, text: message.full ?? message.text, status: "done" as const } : message,
      ),
    }));
  } catch {
    return [];
  }
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 5) return "Up late";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export function ChatApp() {
  const user = useSession();
  // RequireRole only renders this for a signed-in borrower; keyed so switching accounts starts fresh.
  if (!user) return null;
  return <ChatWorkspace key={user.id} user={user} />;
}

function ChatWorkspace({ user }: { user: MockUser }) {
  const toast = useToast();
  const storageKey = "os.mock.chats." + user.id;
  const [chats, setChats] = useState<Chat[]>(() => loadChats(storageKey));
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [composerFocused, setComposerFocused] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Desktop: the sidebar can be tucked away (⌘\), and stays that way across visits.
  const [railOpen, setRailOpen] = useState(() => localStorage.getItem(RAIL_KEY) !== "closed");
  // Overflow is clipped only while the rail resizes, so the sidebar's tooltips aren't cut off.
  const [railSettled, setRailSettled] = useState(true);
  const [away, setAway] = useState(false);
  const [hello] = useState(greeting);

  const stream = useRef<Stream | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const smoothNext = useRef(false);
  const heroForm = useRef<HTMLFormElement>(null);
  const dockForm = useRef<HTMLFormElement>(null);
  const heroInput = useRef<HTMLTextAreaElement>(null);
  const dockInput = useRef<HTMLTextAreaElement>(null);
  const flipFrom = useRef<DOMRect | null>(null);

  const active = chats.find((chat) => chat.id === activeId) ?? null;
  const busy = Boolean(active?.messages.some((message) => message.status === "thinking" || message.status === "streaming"));
  const name = firstName(user.name);

  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(chats));
  }, [chats, storageKey]);

  useEffect(() => () => clearTimeout(stream.current?.timer), []);

  const updateMessage = useCallback((chatId: string, messageId: string, patch: Partial<ChatMessage>) => {
    setChats((current) =>
      current.map((chat) =>
        chat.id !== chatId
          ? chat
          : { ...chat, updatedAt: clock(), messages: chat.messages.map((message) => (message.id === messageId ? { ...message, ...patch } : message)) },
      ),
    );
  }, []);

  // ---------- The mock answer: think, then stream one to three words at a time ----------

  function finishNow() {
    const current = stream.current;
    if (!current) return;
    clearTimeout(current.timer);
    stream.current = null;
    updateMessage(current.chatId, current.messageId, { text: current.full, status: "done" });
  }

  function answer(chatId: string, messageId: string, reply: Reply) {
    const run: Stream = { chatId, messageId, full: reply.text, tokens: tokenize(reply.text), index: 0, timer: 0 };
    stream.current = run;
    function step() {
      if (stream.current !== run) return;
      run.index = Math.min(run.tokens.length, run.index + 1 + Math.floor(Math.random() * 3));
      const finished = run.index >= run.tokens.length;
      updateMessage(chatId, messageId, { text: run.tokens.slice(0, run.index).join(""), status: finished ? "done" : "streaming" });
      if (finished) stream.current = null;
      else run.timer = window.setTimeout(step, 18 + Math.random() * 34);
    }
    run.timer = window.setTimeout(step, thinkingTime(reply));
  }

  function send(raw: string) {
    const text = raw.trim();
    if (!text) return;
    finishNow();
    const reply = replyTo(text, { firstName: name });
    const now = clock();
    const question: ChatMessage = { id: uid(), role: "user", text, at: now };
    const response: ChatMessage = {
      id: uid(),
      role: "assistant",
      text: "",
      full: reply.text,
      card: reply.card,
      suggestions: reply.suggestions,
      status: "thinking",
      at: now,
    };

    let chatId = active?.id;
    if (!chatId) {
      chatId = uid();
      const chat: Chat = { id: chatId, title: titleFrom(text), createdAt: now, updatedAt: now, messages: [question, response] };
      flipFrom.current = heroForm.current?.getBoundingClientRect() ?? null;
      setChats((current) => [chat, ...current]);
      setActiveId(chatId);
    } else {
      const id = chatId;
      setChats((current) => current.map((chat) => (chat.id === id ? { ...chat, updatedAt: now, messages: [...chat.messages, question, response] } : chat)));
    }
    setDraft("");
    pinned.current = true;
    smoothNext.current = true;
    answer(chatId, response.id, reply);
  }

  function stop() {
    const current = stream.current;
    if (!current) return;
    clearTimeout(current.timer);
    stream.current = null;
    updateMessage(current.chatId, current.messageId, { status: "stopped" });
  }

  function regenerate(messageId: string) {
    if (!active) return;
    const index = active.messages.findIndex((message) => message.id === messageId);
    const question = active.messages.slice(0, index).reverse().find((message) => message.role === "user");
    if (!question) return;
    finishNow();
    const reply = replyTo(question.text, { firstName: name });
    updateMessage(active.id, messageId, { text: "", full: reply.text, card: reply.card, suggestions: reply.suggestions, status: "thinking", feedback: undefined });
    pinned.current = true;
    answer(active.id, messageId, reply);
  }

  function openChat(id: string | null) {
    setActiveId(id);
    setDrawerOpen(false);
    setDraft("");
    pinned.current = true;
    if (id === null) requestAnimationFrame(() => heroInput.current?.focus());
  }

  function deleteChat(id: string) {
    if (stream.current?.chatId === id) stop();
    setChats((current) => current.filter((chat) => chat.id !== id));
    if (activeId === id) setActiveId(null);
    toast.showSuccess("Chat deleted.");
  }

  // ---------- Scrolling: follow the answer while the reader is at the bottom ----------

  function onScroll() {
    const element = scroller.current;
    if (!element) return;
    const gap = element.scrollHeight - element.scrollTop - element.clientHeight;
    pinned.current = gap < 120;
    setAway(gap > 260);
  }

  useLayoutEffect(() => {
    const element = scroller.current;
    // Only a conversation follows its end; the welcome screen stays at the top.
    if (!element || !pinned.current || !activeId) return;
    const smooth = smoothNext.current && !window.matchMedia(REDUCED_MOTION).matches;
    smoothNext.current = false;
    element.scrollTo({ top: element.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, [active?.messages, activeId]);

  function jumpToLatest() {
    pinned.current = true;
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: window.matchMedia(REDUCED_MOTION).matches ? "auto" : "smooth" });
  }

  // The first message: the composer glides from the welcome screen down to its dock (FLIP),
  // so it reads as one box moving, not one vanishing and another appearing.
  useLayoutEffect(() => {
    const from = flipFrom.current;
    const element = dockForm.current;
    flipFrom.current = null;
    if (!element) return;
    // Keep typing after the first message; on touch screens, don't pop the keyboard just for opening a chat.
    if (from || window.matchMedia("(pointer: fine)").matches) dockInput.current?.focus({ preventScroll: true });
    if (!from || window.matchMedia(REDUCED_MOTION).matches) return;
    const to = element.getBoundingClientRect();
    element.animate(
      [{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: "none" }],
      { duration: 620, easing: "cubic-bezier(0.2, 0.9, 0.3, 1)" },
    );
  }, [activeId]);

  const toggleRail = useCallback((open: boolean) => {
    setRailOpen(open);
    setRailSettled(window.matchMedia(REDUCED_MOTION).matches && open);
    localStorage.setItem(RAIL_KEY, open ? "open" : "closed");
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key === "\\" && window.matchMedia("(min-width: 768px)").matches) {
        event.preventDefault();
        toggleRail(!railOpen);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [railOpen, toggleRail]);

  useEffect(() => {
    if (!drawerOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setDrawerOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  // ---------- Sova on the welcome screen watches you type ----------

  let heroMood: FaceMood = "idle";
  let heroGaze: Gaze | null = null;
  if (composerFocused) {
    heroMood = "listening";
    heroGaze = { x: draft ? -0.75 + Math.min(draft.length / 48, 1) * 1.5 : 0, y: 1 };
  }

  const latest = [...(active?.messages ?? [])].reverse().find((message) => message.role === "assistant");
  const headerMood: FaceMood = latest?.status === "thinking" ? "thinking" : latest?.status === "streaming" ? "talking" : "idle";

  const sidebar = (
    <ChatSidebar
      chats={chats}
      activeId={activeId}
      onSelect={openChat}
      onDelete={deleteChat}
      onClose={() => setDrawerOpen(false)}
      onCollapse={() => toggleRail(false)}
    />
  );

  return (
    <div className="flex h-dvh overflow-hidden bg-white">
      <div
        className="chat-rail hidden md:flex"
        data-open={railOpen}
        data-settled={railSettled}
        inert={!railOpen}
        onTransitionEnd={(event) => {
          if (event.target === event.currentTarget && event.propertyName === "width") setRailSettled(railOpen);
        }}
      >
        {sidebar}
      </div>

      {/* Small screens: the sidebar slides in from the left, and back out the same way. */}
      <div className="chat-drawer md:hidden" data-open={drawerOpen} inert={!drawerOpen}>
        <div className="chat-scrim" onClick={() => setDrawerOpen(false)} />
        <div className="chat-drawer-panel">{sidebar}</div>
      </div>

      <div className="relative flex min-w-0 flex-1 flex-col">
        <header className="chat-topbar absolute inset-x-0 top-0 z-20 flex h-14 items-center gap-2 px-3 sm:px-4">
          <button type="button" onClick={() => setDrawerOpen(true)} aria-label="Open chats" className="icon-btn md:hidden">
            <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
              <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
          {!railOpen && (
            <button type="button" onClick={() => toggleRail(true)} aria-label="Show sidebar" data-tip={`Show sidebar  ${MOD_KEY}\\`} className="icon-btn rail-open hidden md:inline-flex">
              <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
                <path d="M7.5 4.5 11 8l-3.5 3.5M3.5 4.5 7 8l-3.5 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
          {active && (
            <div key={active.id} className="rise-in flex min-w-0 items-center gap-2">
              <AiFace size={20} mood={headerMood} live={false} />
              <h1 className="truncate text-sm font-medium text-[var(--color-ink-2)]">{active.title}</h1>
            </div>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {active && (
              <button type="button" onClick={() => openChat(null)} className="btn btn-ghost gap-1.5 text-[13px]">
                <ComposeIcon />
                <span className="hidden sm:inline">New chat</span>
              </button>
            )}
            <AccountMenu />
          </div>
        </header>

        <div ref={scroller} onScroll={onScroll} className="chat-scroll min-h-0 flex-1 overflow-y-auto">
          {active ? (
            <Thread messages={active.messages} onSuggestion={send} onRegenerate={regenerate} onFeedback={(id, value) => updateMessage(active.id, id, { feedback: value })} />
          ) : (
            <div className="mx-auto flex min-h-full w-full max-w-[46rem] flex-col justify-center px-5 pt-20 pb-12 sm:px-8">
              <div className="flex flex-col items-center text-center">
                <span className="rise-in">
                  <AiFace size={84} mood={heroMood} gaze={heroGaze} track={!composerFocused} interactive label="Sova, your mortgage assistant" />
                </span>
                <h1 className="chat-hello mt-6">
                  {`${hello}, ${name}`.split(" ").map((word, index, words) => (
                    <Fragment key={index}>
                      <span className="word-in" style={{ "--i": index + 1 } as React.CSSProperties}>
                        {word}
                      </span>
                      {index < words.length - 1 && " "}
                    </Fragment>
                  ))}
                </h1>
                <p className="lede rise-in mt-3 max-w-md" style={{ animationDelay: "260ms" }}>
                  I&apos;m Sova, your mortgage assistant. Ask about your budget, documents, rates, or where your application stands.
                </p>
              </div>

              <div className="rise-in mt-9" style={{ animationDelay: "340ms" }}>
                <Composer
                  formRef={heroForm}
                  inputRef={heroInput}
                  value={draft}
                  onChange={setDraft}
                  onSend={() => send(draft)}
                  onStop={stop}
                  busy={false}
                  hero
                  onFocusChange={setComposerFocused}
                />
              </div>

              <Reveal className="mt-4" index={4}>
                <div className="grid grid-cols-2 gap-2.5">
                  {STARTERS.map((starter) => (
                    <button key={starter.title} type="button" onClick={() => send(starter.prompt)} className="starter card case-card">
                      <span className="starter-art flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--color-warm)]">
                        <DocArt kind={starter.art} size={30} weight={2} />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-[var(--color-ink)]">{starter.title}</span>
                        <span className="mt-0.5 hidden text-[13px] leading-5 text-[var(--color-muted)] sm:block">{starter.detail}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </Reveal>

              <p className="mt-8 text-center text-xs text-[var(--color-faint)]">Sova is a preview with sample answers. Check important decisions with your broker.</p>
            </div>
          )}
        </div>

        {active && (
          <div className="composer-dock pointer-events-none absolute inset-x-0 bottom-0 z-10 px-4 pt-10 pb-3 sm:px-8">
            <div className="pointer-events-auto relative mx-auto w-full max-w-[46rem]">
              <button type="button" onClick={jumpToLatest} data-show={away} aria-label="Jump to latest message" tabIndex={away ? 0 : -1} className="jump-btn">
                <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true">
                  <path d="M8 3v9.5M3.8 8.6 8 12.8l4.2-4.2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <Composer
                formRef={dockForm}
                inputRef={dockInput}
                value={draft}
                onChange={setDraft}
                onSend={() => send(draft)}
                onStop={stop}
                busy={busy}
              />
              <p className="mt-2 text-center text-[11.5px] text-[var(--color-faint)]">
                Sample answers in this preview. Check important decisions with {BROKER.firstName}.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Sidebar ----------
