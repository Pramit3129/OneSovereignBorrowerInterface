"use client";

import { Fragment, useEffect, useRef, useState } from "react";

import { formatCadWhole } from "@/lib/format";
import { BROKER, FILE_STATUS, type ReplyCard } from "@/lib/mock-ai";

import { AiFace } from "../ai-face";
import { StateIcon } from "../state-icon";
import { DocArt } from "../landing-art";
import { CountUp } from "../motion";

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  // Assistant only: the whole reply, while `text` streams up to it.
  full?: string;
  card?: ReplyCard;
  suggestions?: string[];
  status?: "thinking" | "streaming" | "done" | "stopped";
  feedback?: "up" | "down";
  at: number;
};

// ---------- The conversation ----------

export function Thread({
  messages,
  onSuggestion,
  onRegenerate,
  onFeedback,
}: {
  messages: ChatMessage[];
  onSuggestion: (text: string) => void;
  onRegenerate: (id: string) => void;
  onFeedback: (id: string, value: "up" | "down" | undefined) => void;
}) {
  const lastAssistant = [...messages].reverse().find((message) => message.role === "assistant")?.id;
  return (
    <div className="mx-auto flex w-full max-w-[46rem] flex-col gap-7 px-5 pt-20 pb-52 sm:px-8">
      {messages.map((message) =>
        message.role === "user" ? (
          <UserMessage key={message.id} message={message} />
        ) : (
          <AssistantMessage
            key={message.id}
            message={message}
            latest={message.id === lastAssistant}
            onSuggestion={onSuggestion}
            onRegenerate={() => onRegenerate(message.id)}
            onFeedback={(value) => onFeedback(message.id, value)}
          />
        ),
      )}
    </div>
  );
}

function UserMessage({ message }: { message: ChatMessage }) {
  return (
    <div className="msg-user flex justify-end">
      <p className="max-w-[85%] rounded-[20px] rounded-br-md bg-[var(--color-warm)] px-4 py-2.5 text-[15px] leading-6 break-words whitespace-pre-wrap text-[var(--color-ink)]">
        {message.text}
      </p>
    </div>
  );
}

function AssistantMessage({
  message,
  latest,
  onSuggestion,
  onRegenerate,
  onFeedback,
}: {
  message: ChatMessage;
  latest: boolean;
  onSuggestion: (text: string) => void;
  onRegenerate: () => void;
  onFeedback: (value: "up" | "down" | undefined) => void;
}) {
  const [cheer, setCheer] = useState(false);
  const cheerTimer = useRef(0);
  useEffect(() => () => clearTimeout(cheerTimer.current), []);

  const thinking = message.status === "thinking";
  const streaming = message.status === "streaming";
  const settled = message.status === "done" || message.status === "stopped";
  const mood = thinking ? "thinking" : streaming ? "talking" : cheer ? "happy" : "idle";

  function feedback(value: "up" | "down") {
    const next = message.feedback === value ? undefined : value;
    onFeedback(next);
    if (next === "up") {
      setCheer(true);
      clearTimeout(cheerTimer.current);
      cheerTimer.current = window.setTimeout(() => setCheer(false), 1100);
    }
  }

  return (
    <div className="msg-ai group/msg flex gap-3.5" aria-busy={!settled}>
      <div className="pt-px">
        <AiFace size={28} mood={mood} live={latest} interactive={latest} />
      </div>
      <div className="min-w-0 flex-1">
        {thinking ? (
          <p className="thinking-text h-7 text-[15px] leading-7" role="status">
            Thinking
          </p>
        ) : (
          <RichText text={message.text} caret={streaming} />
        )}
        {message.status === "stopped" && (
          <p className="mt-2 text-[13px] text-[var(--color-faint)]">{message.text ? "Stopped." : "Stopped before answering."}</p>
        )}

        {message.card && message.status === "done" && (
          <div className="panel-in mt-4">{message.card.kind === "status" ? <FileStatusCard /> : <AffordCard card={message.card} />}</div>
        )}

        {settled && message.text && (
          <MessageActions
            text={message.text}
            latest={latest}
            feedback={message.feedback}
            onFeedback={feedback}
            onRegenerate={onRegenerate}
          />
        )}

        {latest && message.status === "done" && message.suggestions && message.suggestions.length > 0 && (
          <div className="stagger mt-4 flex flex-wrap gap-2" aria-label="Suggested follow-ups">
            {message.suggestions.map((suggestion, index) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => onSuggestion(suggestion)}
                className="follow-up group/chip"
                style={{ "--i": index + 2 } as React.CSSProperties}
              >
                {suggestion}
                <svg viewBox="0 0 12 12" width="10" height="10" fill="none" aria-hidden="true" className="follow-up-arrow">
                  <path d="M3 9 9 3M4.5 3H9v4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Actions under an answer ----------

function MessageActions({
  text,
  latest,
  feedback,
  onFeedback,
  onRegenerate,
}: {
  text: string;
  latest: boolean;
  feedback?: "up" | "down";
  onFeedback: (value: "up" | "down") => void;
  onRegenerate: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text.replace(/\*\*/g, ""));
    } catch {
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1600);
  }

  return (
    <div className={"msg-actions mt-2 -ml-1.5 flex items-center gap-0.5 " + (latest ? "" : "msg-actions-hover")}>
      <ActionButton label={copied ? "Copied" : "Copy"} onClick={copy}>
        <span className="icon-swap">
          <svg data-show={!copied} viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true">
            <rect x="5.2" y="5.2" width="8.3" height="8.3" rx="1.8" stroke="currentColor" strokeWidth="1.35" />
            <path d="M10.8 5.2V3.9a1.4 1.4 0 0 0-1.4-1.4H3.9a1.4 1.4 0 0 0-1.4 1.4v5.5a1.4 1.4 0 0 0 1.4 1.4h1.3" stroke="currentColor" strokeWidth="1.35" />
          </svg>
          <svg data-show={copied} viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true">
            <path d="M3.5 8.5l3 3 6-7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </ActionButton>
      <ActionButton label="Good answer" pressed={feedback === "up"} onClick={() => onFeedback("up")}>
        <ThumbIcon filled={feedback === "up"} />
      </ActionButton>
      <ActionButton label="Bad answer" pressed={feedback === "down"} onClick={() => onFeedback("down")}>
        <ThumbIcon filled={feedback === "down"} down />
      </ActionButton>
      {latest && (
        <ActionButton label="Regenerate" onClick={onRegenerate} className="regen">
          <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true" className="regen-icon">
            <path d="M13.2 8a5.2 5.2 0 1 1-1.6-3.75" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
            <path d="M12.2 1.8v2.8H9.4" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </ActionButton>
      )}
    </div>
  );
}

function ActionButton({
  label,
  onClick,
  pressed,
  className = "",
  children,
}: {
  label: string;
  onClick: () => void;
  pressed?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      data-tip={label}
      className={"msg-action " + className}
    >
      {children}
    </button>
  );
}

function ThumbIcon({ filled, down = false }: { filled: boolean; down?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true" className="thumb" data-on={filled} style={down ? { transform: "scaleY(-1)" } : undefined}>
      <path
        d="M5.2 7.1 7.7 2.4c.9 0 1.6.8 1.4 1.7l-.4 2.2h3.6c.9 0 1.5.8 1.3 1.7l-.9 4.2a1.5 1.5 0 0 1-1.5 1.2H5.2ZM2.4 7.1h2.8v6.3H2.4z"
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// ---------- A small Markdown subset ----------

// Paragraphs, **bold**, "- " bullets, "1. " steps and "> " callouts. While streaming, a half-typed
// "**" is hidden until its pair arrives, and the caret sits after the last word.
function RichText({ text, caret }: { text: string; caret: boolean }) {
  const blocks = text.split(/\n{2,}/).filter((block, index, all) => block.trim() || index === all.length - 1);
  const tip = caret ? <span className="stream-caret" aria-hidden="true" /> : null;

  return (
    <div className="rich flex flex-col gap-3 text-[15px] leading-[1.65] text-[var(--color-ink)]">
      {blocks.map((block, index) => {
        const last = index === blocks.length - 1;
        const end = last ? tip : null;
        const lines = block.split("\n").filter(Boolean);
        if (lines.length > 0 && lines.every((line) => line.startsWith("- "))) {
          return (
            <ul key={index} className="flex flex-col gap-1.5 pl-1">
              {lines.map((line, row) => (
                <li key={row} className="flex gap-2.5">
                  <span aria-hidden="true" className="mt-[0.7em] h-[5px] w-[5px] shrink-0 rounded-full bg-[var(--color-ink-2)]" />
                  <span className="min-w-0">
                    <Inline text={line.slice(2)} />
                    {row === lines.length - 1 && end}
                  </span>
                </li>
              ))}
            </ul>
          );
        }
        if (lines.length > 0 && lines.every((line) => /^\d+\. /.test(line))) {
          return (
            <ol key={index} className="flex flex-col gap-1.5">
              {lines.map((line, row) => (
                <li key={row} className="flex gap-2.5">
                  <span className="mt-[0.2em] flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--color-warm)] text-[11px] font-semibold text-[var(--color-ink-2)] tabular-nums">
                    {line.match(/^(\d+)\./)?.[1]}
                  </span>
                  <span className="min-w-0">
                    <Inline text={line.replace(/^\d+\. /, "")} />
                    {row === lines.length - 1 && end}
                  </span>
                </li>
              ))}
            </ol>
          );
        }
        if (block.startsWith("> ")) {
          return (
            <div key={index} className="callout">
              <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true" className="mt-[0.2em] shrink-0">
                <path d="M8 1.8a4.6 4.6 0 0 0-2.7 8.3c.5.4.8.9.8 1.5v.4h3.8v-.4c0-.6.3-1.1.8-1.5A4.6 4.6 0 0 0 8 1.8Z" fill="#F6C445" stroke="#1f1e1d" strokeWidth="1.2" strokeLinejoin="round" />
                <path d="M6.3 14.2h3.4" stroke="#1f1e1d" strokeWidth="1.2" strokeLinecap="round" />
              </svg>
              <p className="min-w-0">
                <Inline text={block.slice(2)} />
                {end}
              </p>
            </div>
          );
        }
        return (
          <p key={index} className="whitespace-pre-line">
            <Inline text={block} />
            {end}
          </p>
        );
      })}
    </div>
  );
}

function Inline({ text }: { text: string }) {
  // An odd number of ** means the closing pair hasn't streamed in yet.
  const pairs = text.split("**").length - 1;
  const shown = pairs % 2 === 1 ? text.slice(0, text.lastIndexOf("**")) + text.slice(text.lastIndexOf("**") + 2) : text;
  return (
    <>
      {shown.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
        part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
          <strong key={index} className="font-semibold">
            {part.slice(2, -2)}
          </strong>
        ) : (
          <Fragment key={index}>{part}</Fragment>
        ),
      )}
    </>
  );
}

// ---------- Cards ----------

function FileStatusCard() {
  const required = FILE_STATUS.filter((row) => row.note !== "Optional");
  const done = required.filter((row) => row.state === "done").length;
  return (
    <div className="results">
      <div className="flex items-center justify-between gap-4 border-b border-[var(--color-frame)] bg-[var(--color-warm-2)] px-4 py-3">
        <div className="min-w-0">
          <p className="text-[13.5px] font-medium">Your mortgage file</p>
          <p className="text-xs text-[var(--color-muted)]">{BROKER.firm}</p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <div className="h-1.5 w-24 overflow-hidden rounded-full bg-[var(--color-sand)]">
            <div className="meter meter-in h-full rounded-full bg-[#1f1e1d]" style={{ transform: `scaleX(${done / required.length})` }} />
          </div>
          <span className="text-xs text-[var(--color-muted)] tabular-nums">
            {done} of {required.length}
          </span>
        </div>
      </div>
      <ul className="stagger">
        {FILE_STATUS.map((row, index) => (
          <li
            key={row.kind}
            className="row flex items-center gap-3 border-b border-[var(--color-frame)] px-4 py-2.5 last:border-b-0"
            style={{ "--i": index + 1 } as React.CSSProperties}
          >
            <span className="status-art flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--color-warm)]">
              <DocArt kind={row.kind} size={24} weight={2.2} />
            </span>
            <span className="min-w-0 flex-1 truncate text-[13.5px]">{row.label}</span>
            <span className={"shrink-0 text-xs " + (row.state === "todo" ? "font-medium text-[var(--color-ink)]" : "text-[var(--color-muted)]")}>{row.note}</span>
            <StateIcon state={row.state} />
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2.5 border-t border-[var(--color-frame)] px-4 py-2.5 text-xs text-[var(--color-muted)]">
        <span className="avatar h-5 w-5 text-[9px]">DO</span>
        <span className="min-w-0 truncate">
          <span className="font-medium text-[var(--color-ink-2)]">{BROKER.name}</span> is reviewing your file
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          <span className="online-dot" aria-hidden="true" />
          Active today
        </span>
      </div>
    </div>
  );
}

function AffordCard({ card }: { card: Extract<ReplyCard, { kind: "afford" }> }) {
  return (
    <div className="results">
      <div className="grid grid-cols-1 sm:grid-cols-3">
        <div className="px-4 py-3.5">
          <p className="text-xs text-[var(--color-muted)]">Estimated mortgage</p>
          <p className="mt-1 text-[22px] font-semibold tracking-[-0.02em] tabular-nums">
            <CountUp to={card.mortgage} active delay={150} />
          </p>
        </div>
        <div className="border-t border-[var(--color-frame)] px-4 py-3.5 sm:border-t-0 sm:border-l">
          <p className="text-xs text-[var(--color-muted)]">Monthly payment, at most</p>
          <p className="mt-1 text-[22px] font-semibold tracking-[-0.02em] tabular-nums">
            <CountUp to={Math.round(card.payment)} active delay={250} />
          </p>
        </div>
        <div className="border-t border-[var(--color-frame)] px-4 py-3.5 sm:border-t-0 sm:border-l">
          <p className="text-xs text-[var(--color-muted)]">Qualifying rate</p>
          <p className="mt-1 text-[22px] font-semibold tracking-[-0.02em] tabular-nums">{card.rate.toFixed(2)}%</p>
        </div>
      </div>
      <p className="border-t border-[var(--color-frame)] bg-[var(--color-warm-2)] px-4 py-2.5 text-xs text-[var(--color-muted)]">
        {formatCadWhole(card.income)} a year · 25-year amortization · 39% of income to housing · sample figures
      </p>
    </div>
  );
}
