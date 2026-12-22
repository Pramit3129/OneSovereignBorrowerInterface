"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { type Borrower, setSignedOut, useSession } from "@/lib/auth";
import { COMPANY, STARTERS } from "@/lib/sova/broker";
import { type ClientMemory, EMPTY_LEAD, EMPTY_MEMORY, type LeadState } from "@/lib/sova/lead";
import { type ChatRequest, type TranscriptMessage, readEvents } from "@/lib/sova/protocol";
import { LINES, progress } from "@/lib/sova/script";

import { AccountMenu } from "../account-menu";
import { AiFace, type FaceMood, type Gaze } from "../ai-face";
import { AuthModal } from "../auth/auth-modal";
import { ContactButton } from "../contact-button";
import { DocArt } from "../landing-art";
import { Reveal } from "../motion";
import { useToast } from "../toast-provider";
import { Composer } from "./chat-composer";
import { ChatSidebar, ComposeIcon, MOD_KEY } from "./chat-sidebar";
import { type ChatMessage, type MessagePart, Thread, textOf } from "./chat-thread";

/*
 * The client's home: a chat with Sova, Freedom Capital's inquiry assistant (an AI agent behind
 * /api/chat, following the inquiry script in lib/sova/script.ts). Each answer streams in as text and
 * tool calls. Chats and their lead state live in the backend, one conversation each; Sova's memory
 * of the client across chats stays in this browser per account (lib/sova/lead.ts ClientMemory).
 */

type Chat = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
  lead: LeadState;
  // False until the conversation's messages and lead have been fetched from the backend.
  loaded: boolean;
};

// The answer being streamed. stop() keeps what has arrived so far.
type Run = { chatId: string; messageId: string; abort: AbortController; stop: () => void };

// Text kept while signed out (or after a 401), sent once the modal signs the visitor in.
let pendingPrompt: string | null = null;

function rememberPrompt(text: string | null) {
  pendingPrompt = text;
}

function peekPrompt() {
  return pendingPrompt;
}

function takePrompt() {
  const text = pendingPrompt;
  pendingPrompt = null;
  return text;
}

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

function loadMemory(key: string): ClientMemory {
  try {
    return { ...EMPTY_MEMORY, ...JSON.parse(localStorage.getItem(key) ?? "{}") };
  } catch {
    return EMPTY_MEMORY;
  }
}

// What Sova keeps about the client once a chat moves on: the latest contact details, how they
// heard about us, and a line for each inquiry.
function remember(memory: ClientMemory, chatId: string, at: number, lead: LeadState): ClientMemory {
  const { facts } = lead;
  const inquiries = memory.inquiries.filter((inquiry) => inquiry.chatId !== chatId);
  if (facts.transactionType || facts.situation) {
    inquiries.push({
      chatId,
      at,
      transactionType: facts.transactionType,
      location: [facts.propertyCity, facts.propertyProvince].filter(Boolean).join(", ") || null,
      outcome: lead.assessment?.outcome ?? null,
      handedOff: Boolean(lead.handoff),
    });
  }
  return {
    fullName: facts.fullName ?? memory.fullName,
    phone: facts.phone ?? memory.phone,
    email: facts.email ?? memory.email,
    referralSource: facts.referralSource ?? memory.referralSource,
    inquiries: inquiries.slice(-20),
  };
}

// The conversation as the agent reads it. The lead state travels alongside as the record of facts.
function transcript(messages: ChatMessage[]): TranscriptMessage[] {
  return messages
    .filter((message) => message.role === "user" || (message.status !== "error" && message.text))
    .map((message) => ({ role: message.role, content: message.text }));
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
  // The session is checked in the browser; until then show the quiet placeholder.
  if (user === undefined) {
    return (
      <div className="flex min-h-dvh flex-1 items-center justify-center" aria-busy="true" aria-label="Loading">
        <span className="auth-pending">
          <AiFace size={36} live={false} />
        </span>
      </div>
    );
  }
  // Keyed so signing in or out starts fresh for the new borrower (or the signed-out visitor).
  return <ChatWorkspace key={user ? user.borrowerId : "guest"} user={user} />;
}

function ChatWorkspace({ user }: { user: Borrower | null }) {
  const toast = useToast();
  const showError = toast.showError;
  const showSuccess = toast.showSuccess;

  const [chats, setChatsState] = useState<Chat[]>([]);
  const chatsRef = useRef<Chat[]>([]);
  // Every chat update also updates the ref, so saves read the latest state in the same tick.
  const setChats = useCallback((updater: Chat[] | ((current: Chat[]) => Chat[])) => {
    const next = typeof updater === "function" ? updater(chatsRef.current) : updater;
    chatsRef.current = next;
    setChatsState(next);
  }, []);

  const [activeId, setActiveId] = useState<string | null>(null);
  const [draft, setDraft] = useState(() => (user ? "" : (peekPrompt() ?? "")));
  const [authOpen, setAuthOpen] = useState(() => !user && peekPrompt() !== null);
  const [composerFocused, setComposerFocused] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Desktop: the sidebar can be tucked away (⌘\), and stays that way across visits.
  const [railOpen, setRailOpen] = useState(() => localStorage.getItem(RAIL_KEY) !== "closed");
  // Overflow is clipped only while the rail resizes, so the sidebar's tooltips aren't cut off.
  const [railSettled, setRailSettled] = useState(true);
  const [away, setAway] = useState(false);
  const [hello] = useState(greeting);
  const memoryKey = user ? "os.memory." + user.borrowerId : null;
  const [memory, setMemory] = useState<ClientMemory>(() => (memoryKey ? loadMemory(memoryKey) : EMPTY_MEMORY));
  const memoryRef = useRef(memory);

  const running = useRef<Run | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const smoothNext = useRef(false);
  const heroForm = useRef<HTMLFormElement>(null);
  const dockForm = useRef<HTMLFormElement>(null);
  const heroInput = useRef<HTMLTextAreaElement>(null);
  const dockInput = useRef<HTMLTextAreaElement>(null);
  const flipFrom = useRef<DOMRect | null>(null);
  const loadingChats = useRef<Set<string>>(new Set());
  const saveFailed = useRef(false);
  const sendRef = useRef<(text: string) => void>(() => {});

  const active = chats.find((chat) => chat.id === activeId) ?? null;
  const busy = Boolean(active?.messages.some((message) => message.status === "thinking" || message.status === "streaming"));

  useEffect(() => {
    memoryRef.current = memory;
    if (memoryKey) localStorage.setItem(memoryKey, JSON.stringify(memory));
  }, [memory, memoryKey]);

  // Leaving the page stops the answer (and the model) rather than streaming into nothing.
  useEffect(() => () => running.current?.abort.abort(), []);

  const updateMessage = useCallback(
    (chatId: string, messageId: string, patch: Partial<ChatMessage>) => {
      setChats((current) =>
        current.map((chat) =>
          chat.id !== chatId
            ? chat
            : { ...chat, updatedAt: clock(), messages: chat.messages.map((message) => (message.id === messageId ? { ...message, ...patch } : message)) },
        ),
      );
    },
    [setChats],
  );

  const updateLead = useCallback(
    (chatId: string, at: number, lead: LeadState) => {
      setChats((current) => current.map((chat) => (chat.id === chatId ? { ...chat, lead } : chat)));
      setMemory((current) => remember(current, chatId, at, lead));
    },
    [setChats],
  );

  // ---------- Saving and loading conversations in the backend ----------

  async function saveChat(chatId: string) {
    if (!user) return;
    const chat = chatsRef.current.find((item) => item.id === chatId);
    if (!chat || !chat.loaded) return;
    try {
      const response = await fetch("/api/conversations/" + chatId, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: chat.title, messages: chat.messages, lead: chat.lead }),
      });
      if (response.status === 401) {
        setSignedOut();
        return;
      }
      if (!response.ok) throw new Error("save failed");
      saveFailed.current = false;
    } catch {
      if (!saveFailed.current) {
        saveFailed.current = true;
        showError("Couldn't save this chat.");
      }
    }
  }

  async function loadChat(id: string) {
    if (loadingChats.current.has(id)) return;
    loadingChats.current.add(id);
    try {
      const response = await fetch("/api/conversations/" + id);
      if (response.status === 401) {
        setSignedOut();
        return;
      }
      if (!response.ok) {
        showError("Couldn't load this chat.");
        return;
      }
      const data = await response.json().catch(() => null);
      if (!data) {
        showError("Couldn't load this chat.");
        return;
      }
      const scripted = Boolean(data.lead?.facts);
      const lead: LeadState = scripted
        ? { ...EMPTY_LEAD, ...data.lead, facts: { ...EMPTY_LEAD.facts, ...data.lead.facts } }
        : EMPTY_LEAD;
      const messages: ChatMessage[] = Array.isArray(data.messages)
        ? data.messages.map((message: ChatMessage) => ({
            ...message,
            parts: scripted ? message.parts : message.parts?.filter((part) => part.kind === "text"),
            status: message.status === "thinking" || message.status === "streaming" ? ("stopped" as const) : message.status,
          }))
        : [];
      setChats((current) =>
        current.map((chat) =>
          chat.id === id
            ? {
                ...chat,
                title: data.title ?? chat.title,
                messages,
                lead,
                loaded: true,
                createdAt: data.createdAt ? Date.parse(data.createdAt) : chat.createdAt,
                updatedAt: data.updatedAt ? Date.parse(data.updatedAt) : chat.updatedAt,
              }
            : chat,
        ),
      );
    } catch {
      showError("Couldn't load this chat.");
    } finally {
      loadingChats.current.delete(id);
    }
  }

  // ---------- The answer: stream Sova's run from /api/chat ----------

  // Text deltas pile up in `parts` and reach React once a frame; tool events land at once.
  async function answer(chatId: string, messageId: string, history: ChatMessage[], lead: LeadState, startedAt: number, retryText: string) {
    running.current?.stop();
    const parts: MessagePart[] = [];
    let suggestions: string[] | undefined;
    let frame = 0;
    let unauthorized = false;

    function commit(status: ChatMessage["status"], extra: Partial<ChatMessage> = {}) {
      cancelAnimationFrame(frame);
      frame = 0;
      const snapshot = parts.map((part) => ({ ...part }));
      updateMessage(chatId, messageId, { parts: snapshot, text: textOf(snapshot), suggestions, status, ...extra });
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(() => commit("streaming"));
    }

    const run: Run = {
      chatId,
      messageId,
      abort: new AbortController(),
      stop() {
        if (running.current === run) running.current = null;
        run.abort.abort();
        commit("stopped");
      },
    };
    running.current = run;

    // Memory of the other chats: this one travels as its own lead state.
    const known = memoryRef.current;
    const request: ChatRequest = {
      messages: transcript(history),
      lead,
      memory: { ...known, inquiries: known.inquiries.filter((inquiry) => inquiry.chatId !== chatId) },
      conversationId: chatId,
    };
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
        signal: run.abort.signal,
      });
      if (response.status === 401) {
        unauthorized = true;
        rememberPrompt(retryText);
        setSignedOut();
        return;
      }
      if (!response.ok || !response.body) {
        const detail = await response.json().catch(() => null);
        throw new Error(detail?.error ?? "Sova couldn't answer just now. Please try again.");
      }
      for await (const event of readEvents(response.body)) {
        if (running.current !== run) return;
        if (event.type === "text") {
          const last = parts[parts.length - 1];
          if (last?.kind === "text") last.text += event.delta;
          else parts.push({ kind: "text", text: event.delta });
          schedule();
        } else if (event.type === "replace_text") {
          const last = parts[parts.length - 1];
          if (last?.kind === "text") last.text = event.text;
          else parts.push({ kind: "text", text: event.text });
          commit("streaming");
        } else if (event.type === "tool_start") {
          parts.push({ kind: "tool", id: event.id, name: event.name, status: "running" });
          commit("streaming");
        } else if (event.type === "tool_result") {
          const done = { kind: "tool", id: event.id, name: event.name, status: "done", output: event.output } as MessagePart;
          const index = parts.findIndex((part) => part.kind === "tool" && part.id === event.id);
          if (index === -1) parts.push(done);
          else parts[index] = done;
          commit("streaming");
        } else if (event.type === "state") {
          updateLead(chatId, startedAt, event.lead);
        } else if (event.type === "suggestions") {
          suggestions = event.options;
        } else if (event.type === "error") {
          throw new Error(event.message);
        }
      }
      if (running.current === run) commit("done");
    } catch (error) {
      if (run.abort.signal.aborted || running.current !== run) return;
      commit("error", { error: error instanceof Error ? error.message : "Sova couldn't answer just now. Please try again." });
    } finally {
      if (running.current === run) running.current = null;
      if (!unauthorized) void saveChat(chatId);
    }
  }

  function send(raw: string) {
    const text = raw.trim();
    if (!text) return;
    if (!user) {
      rememberPrompt(text);
      setAuthOpen(true);
      return;
    }
    const activeChat = chatsRef.current.find((chat) => chat.id === activeId) ?? null;
    if (activeChat && !activeChat.loaded) return;
    running.current?.stop();
    const now = clock();
    const question: ChatMessage = { id: uid(), role: "user", text, at: now };
    const response: ChatMessage = { id: uid(), role: "assistant", text: "", parts: [], status: "thinking", at: now };

    let chatId = activeChat?.id;
    let history: ChatMessage[];
    let lead: LeadState;
    let startedAt = now;
    if (!activeChat || !chatId) {
      chatId = uid();
      history = [question];
      // Already known from an earlier chat, so the script doesn't ask it again.
      lead = { ...EMPTY_LEAD, facts: { ...EMPTY_LEAD.facts, referralSource: memoryRef.current.referralSource } };
      const chat: Chat = {
        id: chatId,
        title: titleFrom(text),
        createdAt: now,
        updatedAt: now,
        messages: [question, response],
        lead,
        loaded: true,
      };
      flipFrom.current = heroForm.current?.getBoundingClientRect() ?? null;
      setChats((current) => [chat, ...current]);
      setActiveId(chatId);
    } else {
      const id = chatId;
      history = [...activeChat.messages, question];
      lead = activeChat.lead;
      startedAt = activeChat.createdAt;
      setChats((current) => current.map((chat) => (chat.id === id ? { ...chat, updatedAt: now, messages: [...chat.messages, question, response] } : chat)));
    }
    setDraft("");
    pinned.current = true;
    smoothNext.current = true;
    void answer(chatId, response.id, history, lead, startedAt, text);
  }

  // Keep the pending-send hook and the conversation loader next to send, which they call.
  useEffect(() => {
    sendRef.current = send;
  });

  // Signed in: load the borrower's conversations from the backend.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch("/api/conversations");
        if (cancelled) return;
        if (response.status === 401) {
          setSignedOut();
          return;
        }
        if (!response.ok) {
          showError("Couldn't load your chats.");
          return;
        }
        const rows = await response.json().catch(() => null);
        if (cancelled) return;
        if (!Array.isArray(rows)) {
          showError("Couldn't load your chats.");
          return;
        }
        setChats(
          rows.map((row) => ({
            id: row.conversationId,
            title: row.title,
            createdAt: Date.parse(row.createdAt),
            updatedAt: Date.parse(row.updatedAt),
            messages: [],
            lead: EMPTY_LEAD,
            loaded: false,
          })),
        );
        const text = takePrompt();
        if (text) sendRef.current(text);
      } catch {
        if (!cancelled) showError("Couldn't load your chats.");
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [user, setChats, showError]);

  function stop() {
    running.current?.stop();
  }

  function regenerate(messageId: string) {
    if (!active || !active.loaded) return;
    const index = active.messages.findIndex((message) => message.id === messageId);
    if (index < 1 || active.messages[index - 1].role !== "user") return;
    running.current?.stop();
    updateMessage(active.id, messageId, { text: "", parts: [], suggestions: undefined, status: "thinking", error: undefined, feedback: undefined });
    pinned.current = true;
    void answer(active.id, messageId, active.messages.slice(0, index), active.lead, active.createdAt, active.messages[index - 1].text);
  }

  function openChat(id: string | null) {
    setActiveId(id);
    setDrawerOpen(false);
    setDraft("");
    pinned.current = true;
    if (id === null) {
      requestAnimationFrame(() => heroInput.current?.focus());
      return;
    }
    const chat = chatsRef.current.find((item) => item.id === id);
    if (chat && !chat.loaded) void loadChat(id);
  }

  function setFeedback(chatId: string, messageId: string, value: "up" | "down" | undefined) {
    updateMessage(chatId, messageId, { feedback: value });
    if (user) void saveChat(chatId);
  }

  async function deleteChat(id: string) {
    if (running.current?.chatId === id) stop();
    if (user) {
      try {
        const response = await fetch("/api/conversations/" + id, { method: "DELETE" });
        if (response.status === 401) {
          setSignedOut();
          return;
        }
        if (!response.ok && response.status !== 404) {
          showError("Couldn't delete this chat.");
          return;
        }
      } catch {
        showError("Couldn't delete this chat.");
        return;
      }
    }
    setChats((current) => current.filter((chat) => chat.id !== id));
    // Forget the inquiry, but keep the contact details Sova knows.
    setMemory((current) => ({ ...current, inquiries: current.inquiries.filter((inquiry) => inquiry.chatId !== id) }));
    if (activeId === id) setActiveId(null);
    showSuccess("Chat deleted.");
  }

  function closeAuth() {
    setAuthOpen(false);
    rememberPrompt(null);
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
  const lead = active ? progress(active.lead) : null;
  const heroGreeting = user ? `${hello}, ${user.firstName}` : hello;

  const sidebar = (
    <ChatSidebar
      chats={user ? chats : []}
      activeId={activeId}
      onSelect={openChat}
      onDelete={(id) => void deleteChat(id)}
      onClose={() => setDrawerOpen(false)}
      onCollapse={() => toggleRail(false)}
    />
  );

  return (
    <>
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
              {lead && lead.done > 0 && (
                <span className="context-chip hidden sm:inline-flex" title="How far along your inquiry is" role="status">
                  <span className="h-1.5 w-12 overflow-hidden rounded-full bg-[var(--color-sand)]" aria-hidden="true">
                    <span className="meter block h-full rounded-full bg-[#1f1e1d]" style={{ transform: `scaleX(${lead.finished ? 1 : lead.done / lead.total})`, transformOrigin: "left" }} />
                  </span>
                  {lead.finished ? "Inquiry complete" : `${lead.done} of ${lead.total}`}
                </span>
              )}
              {active && (
                <button type="button" onClick={() => openChat(null)} className="btn btn-ghost gap-1.5 text-[13px]">
                  <ComposeIcon />
                  <span className="hidden sm:inline">New chat</span>
                </button>
              )}
              <ContactButton />
              <AccountMenu onSignIn={() => setAuthOpen(true)} />
            </div>
          </header>

          <div ref={scroller} onScroll={onScroll} className="chat-scroll min-h-0 flex-1 overflow-y-auto">
            {active ? (
              active.loaded ? (
                <Thread
                  messages={active.messages}
                  onSuggestion={send}
                  onRegenerate={regenerate}
                  onFeedback={(id, value) => setFeedback(active.id, id, value)}
                />
              ) : (
                <div className="flex min-h-full items-center justify-center" aria-busy="true" aria-label="Loading chat">
                  <span className="auth-pending">
                    <AiFace size={36} live={false} />
                  </span>
                </div>
              )
            ) : (
              <div className="mx-auto flex min-h-full w-full max-w-[46rem] flex-col justify-center px-5 pt-20 pb-12 sm:px-8">
                <div className="flex flex-col items-center text-center">
                  <span className="rise-in">
                    <AiFace size={84} mood={heroMood} gaze={heroGaze} track={!composerFocused} interactive label="Sova, your mortgage assistant" />
                  </span>
                  <h1 className="chat-hello mt-6">
                    {heroGreeting.split(" ").map((word, index, words) => (
                      <Fragment key={index}>
                        <span className="word-in" style={{ "--i": index + 1 } as React.CSSProperties}>
                          {word}
                        </span>
                        {index < words.length - 1 && " "}
                      </Fragment>
                    ))}
                  </h1>
                  <p className="lede rise-in mt-3 max-w-md" style={{ animationDelay: "260ms" }}>
                    {LINES.greeting}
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

                <p className="mt-8 text-center text-xs text-[var(--color-faint)]">Sova is an AI assistant for {COMPANY.name} and can make mistakes.</p>
              </div>
            )}
          </div>

          {active && active.loaded && (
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
                  Sova is an AI assistant for {COMPANY.name}. A specialist reviews every file.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
      {!user && authOpen && <AuthModal onClose={closeAuth} onDone={() => setAuthOpen(false)} />}
    </>
  );
}
