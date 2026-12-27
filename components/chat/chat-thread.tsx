"use client";

import { Fragment, useEffect, useRef, useState } from "react";

import { TEAM } from "@/lib/sova/broker";
import { type Assessment, FACT_LABELS, type Handoff, type LeadFact, type LeadFacts, formatFact, money } from "@/lib/sova/lead";
import type { ToolName, ToolOutputs } from "@/lib/sova/protocol";

import { AiFace } from "../ai-face";
import { ContactCard } from "../contact-card";
import { StateIcon } from "../state-icon";

/*
 * Sova's answers arrive as parts, in the order the agent produced them: streamed text, and tool
 * calls that render as live activity ("Running the numbers…") and then as cards (generative UI).
 */

export type ToolPart = { [K in ToolName]: { kind: "tool"; id: string; name: K; status: "running" | "done"; output?: ToolOutputs[K] } }[ToolName];
export type MessagePart = { kind: "text"; text: string } | ToolPart;

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  // The user's words; for Sova, the text parts joined (for copy, search and the transcript).
  text: string;
  parts?: MessagePart[];
  suggestions?: string[];
  status?: "thinking" | "streaming" | "done" | "stopped" | "error";
  error?: string;
  feedback?: "up" | "down";
  at: number;
};

export function textOf(parts: MessagePart[]) {
  return parts
    .filter((part) => part.kind === "text")
    .map((part) => part.text.trim())
    .filter(Boolean)
    .join("\n\n");
}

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

  // Chats saved before parts existed carry only text.
  const parts: MessagePart[] = message.parts ?? (message.text ? [{ kind: "text", text: message.text }] : []);
  const streaming = message.status === "streaming";
  const settled = message.status === "done" || message.status === "stopped" || message.status === "error";
  const last = parts[parts.length - 1];
  // One contact card at most, after the text that points to it, however often the model asked.
  const contactFound = parts.some((part) => part.kind === "tool" && part.name === "show_contact" && part.status === "done");
  const showContact = (contactFound && !streaming) || message.status === "error" || message.feedback === "down";
  // Waiting on the model: before anything arrives, and between a finished tool and the next words.
  const waiting = message.status === "thinking" || (streaming && (!last || (last.kind === "tool" && last.status === "done")));
  const working = waiting || (streaming && last?.kind === "tool");
  const mood = working ? "thinking" : streaming ? "talking" : cheer ? "happy" : "idle";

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
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {parts.map((part, index) =>
          part.kind === "text" ? (
            part.text.trim() ? <RichText key={index} text={part.text.trim()} caret={streaming && index === parts.length - 1} /> : null
          ) : (
            <ToolView key={part.id} part={part} />
          ),
        )}
        {waiting && (
          <p className="thinking-text h-7 text-[15px] leading-7" role="status">
            Thinking
          </p>
        )}

        {message.status === "stopped" && (
          <p className="text-[13px] text-[var(--color-faint)]">{message.text ? "Stopped." : "Stopped before answering."}</p>
        )}
        {message.status === "error" && (
          <div className="sova-error" role="alert">
            <span className="min-w-0 flex-1">{message.error ?? "Something went wrong."}</span>
            {latest && (
              <button type="button" onClick={onRegenerate} className="btn btn-secondary h-7 px-3 text-[13px]">
                Try again
              </button>
            )}
          </div>
        )}

        {showContact && <ContactPanel />}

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
          <div className="stagger mt-1 flex flex-wrap gap-2" aria-label="Quick replies">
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

// ---------- Tool calls, as the borrower sees them ----------

const WORKING_LABEL: Record<ToolName, string> = {
  save_lead_details: "Noting that down",
  show_contact: "Finding someone who can help",
  request_email_change: "Sending your request",
};

function ToolView({ part }: { part: ToolPart }) {
  // Chats saved by an earlier version of Sova can hold tools it no longer has.
  if (!(part.name in WORKING_LABEL)) return null;
  if (part.status === "running" || !part.output) {
    return (
      <p className="tool-working" role="status">
        <StateIcon state="busy" small />
        <span className="thinking-text">{WORKING_LABEL[part.name]}</span>
      </p>
    );
  }
  // The card is drawn once, at the end of the message.
  if (part.name === "show_contact") return null;
  if (part.name === "request_email_change") {
    const { status, newEmail } = part.output;
    // Sova's reply explains the other outcomes: nothing was requested.
    if (status !== "sent" && status !== "already_pending") return null;
    return (
      <p className="noted rise-in">
        <StateIcon state="done" small />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">Email change requested: {newEmail}, waiting for your broker</span>
      </p>
    );
  }
  const output = part.output;
  return (
    <>
      <NotedRow saved={output.saved ?? {}} declined={output.declined ?? []} />
      {output.assessment && (
        <div className="panel-in">
          <EligibilityCard assessment={output.assessment} />
        </div>
      )}
      {output.handoff && output.facts && (
        <div className="panel-in">
          <HandoffCard handoff={output.handoff} facts={output.facts} />
        </div>
      )}
    </>
  );
}

function ContactPanel() {
  return (
    <div className="panel-in max-w-sm">
      <ContactCard />
    </div>
  );
}

type Shown = Exclude<LeadFact, "notes" | "situation">;

// What Sova just wrote down, so the client can see it heard them right.
function NotedRow({ saved, declined }: { saved: Partial<Record<LeadFact, unknown>>; declined: LeadFact[] }) {
  const facts = (Object.keys(FACT_LABELS) as Shown[]).filter((fact) => fact in saved && fact !== ("situation" as LeadFact));
  const skipped = declined.filter((fact) => fact !== "notes") as Shown[];
  if (facts.length === 0 && skipped.length === 0) return null;
  return (
    <p className="noted rise-in">
      <StateIcon state="done" small />
      <span className="sr-only">Noted:</span>
      {facts.map((fact) => (
        <span key={fact} className="noted-chip" title={FACT_LABELS[fact]}>
          <span className="text-[var(--color-faint)]">{FACT_LABELS[fact]}</span> {formatFact(fact, saved[fact])}
        </span>
      ))}
      {skipped.map((fact) => (
        <span key={fact} className="noted-chip text-[var(--color-faint)]">
          {FACT_LABELS[fact]}: skipped
        </span>
      ))}
    </p>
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

type Block =
  | { type: "p"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: { n: string; text: string }[] }
  | { type: "callout"; text: string };

// Line by line, so a paragraph followed directly by a list (no blank line) still renders as both.
// Headings, which Sova is asked not to write, degrade to a bold line.
function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const top = blocks[blocks.length - 1];
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    const step = line.match(/^\s*(\d+)[.)]\s+(.*)$/);
    if (!line.trim()) {
      blocks.push({ type: "p", text: "" });
    } else if (bullet) {
      if (top?.type === "ul") top.items.push(bullet[1]);
      else blocks.push({ type: "ul", items: [bullet[1]] });
    } else if (step) {
      if (top?.type === "ol") top.items.push({ n: step[1], text: step[2] });
      else blocks.push({ type: "ol", items: [{ n: step[1], text: step[2] }] });
    } else if (line.startsWith(">")) {
      const body = line.replace(/^>\s?/, "");
      if (top?.type === "callout") top.text += "\n" + body;
      else blocks.push({ type: "callout", text: body });
    } else {
      const heading = line.match(/^#{1,6}\s+(.*)$/);
      const body = heading ? `**${heading[1].replace(/\*\*/g, "")}**` : line;
      if (top?.type === "p" && top.text) top.text += "\n" + body;
      else blocks.push({ type: "p", text: body });
    }
  }
  return blocks.filter((block) => block.type !== "p" || block.text);
}

// While streaming, a half-typed "**" is hidden until its pair arrives, and the caret sits after
// the last word.
function RichText({ text, caret }: { text: string; caret: boolean }) {
  const blocks = parseBlocks(text);
  const tip = caret ? <span className="stream-caret" aria-hidden="true" /> : null;

  return (
    <div className="rich flex flex-col gap-3 text-[15px] leading-[1.65] text-[var(--color-ink)]">
      {blocks.map((block, index) => {
        const end = index === blocks.length - 1 ? tip : null;
        if (block.type === "ul") {
          return (
            <ul key={index} className="flex flex-col gap-1.5 pl-1">
              {block.items.map((item, row) => (
                <li key={row} className="flex gap-2.5">
                  <span aria-hidden="true" className="mt-[0.7em] h-[5px] w-[5px] shrink-0 rounded-full bg-[var(--color-ink-2)]" />
                  <span className="min-w-0">
                    <Inline text={item} />
                    {row === block.items.length - 1 && end}
                  </span>
                </li>
              ))}
            </ul>
          );
        }
        if (block.type === "ol") {
          return (
            <ol key={index} className="flex flex-col gap-1.5">
              {block.items.map((item, row) => (
                <li key={row} className="flex gap-2.5">
                  <span className="mt-[0.2em] flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--color-warm)] text-[11px] font-semibold text-[var(--color-ink-2)] tabular-nums">
                    {item.n}
                  </span>
                  <span className="min-w-0">
                    <Inline text={item.text} />
                    {row === block.items.length - 1 && end}
                  </span>
                </li>
              ))}
            </ol>
          );
        }
        if (block.type === "callout") {
          return (
            <div key={index} className="callout">
              <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true" className="mt-[0.2em] shrink-0">
                <path d="M8 1.8a4.6 4.6 0 0 0-2.7 8.3c.5.4.8.9.8 1.5v.4h3.8v-.4c0-.6.3-1.1.8-1.5A4.6 4.6 0 0 0 8 1.8Z" fill="#F6C445" stroke="#1f1e1d" strokeWidth="1.2" strokeLinejoin="round" />
                <path d="M6.3 14.2h3.4" stroke="#1f1e1d" strokeWidth="1.2" strokeLinecap="round" />
              </svg>
              <p className="min-w-0 whitespace-pre-line">
                <Inline text={block.text} />
                {end}
              </p>
            </div>
          );
        }
        return (
          <p key={index} className="whitespace-pre-line">
            <Inline text={block.text} />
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

const pct = (ratio: number) => Math.round(ratio * 100) + "%";

// The equity check the script's routing rests on, worked out by code (lib/sova/script.ts).
function EligibilityCard({ assessment: a }: { assessment: Assessment }) {
  const purchase = a.transactionType === "purchase";
  const required = purchase && !a.inLendingArea ? "25% to 50%" : pct(a.requiredRatio);
  const meets = a.stakeRatio >= a.requiredRatio;
  const figures = [
    { label: purchase ? "Purchase price" : "Property value", value: money(a.propertyValue) },
    { label: purchase ? "Down payment" : "Equity", value: `${money(a.stake)} · ${pct(a.stakeRatio)}` },
    { label: "Our lenders' minimum", value: required },
  ];
  return (
    <div className="results">
      <div className="grid grid-cols-1 sm:grid-cols-3">
        {figures.map((figure, index) => (
          <div key={figure.label} className={"px-4 py-3.5 " + (index > 0 ? "border-t border-[var(--color-frame)] sm:border-t-0 sm:border-l" : "")}>
            <p className="text-xs text-[var(--color-muted)]">{figure.label}</p>
            <p className="mt-1 text-[19px] font-semibold tracking-[-0.02em] tabular-nums">{figure.value}</p>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3 border-t border-[var(--color-frame)] px-4 py-2.5">
        <div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--color-sand)]" aria-hidden="true">
          <div className="meter h-full rounded-full" style={{ transform: `scaleX(${Math.min(1, Math.max(0, a.stakeRatio))})`, transformOrigin: "left", background: meets ? "#1f1e1d" : "var(--color-art-orange)" }} />
          <div className="absolute inset-y-0 w-px bg-[var(--color-ink)]" style={{ left: pct(Math.min(1, a.requiredRatio)) }} />
        </div>
        <span className="shrink-0 text-xs text-[var(--color-muted)] tabular-nums">
          {pct(a.stakeRatio)} · minimum {required}
        </span>
      </div>
      <p className="flex items-center gap-2 border-t border-[var(--color-frame)] bg-[var(--color-warm-2)] px-4 py-2.5 text-xs text-[var(--color-muted)]">
        <StateIcon state={a.inLendingArea ? "done" : "todo"} small />
        {a.inLendingArea ? `In our lending area · ${a.areaLabel}` : "Outside our lending areas"}
      </p>
    </div>
  );
}

const HANDOFF_FACTS: Shown[] = ["transactionType", "propertyCity", "propertyProvince", "propertyType", "propertyValue", "downPayment", "mortgages", "fullName", "phone", "email"];

// Every fact with a label (the handoff card shows the situation too, unlike the noted chips).
type Field = keyof typeof FACT_LABELS;

// Free-text answers: shown across the card's width, wrapped rather than cut off.
const LONG_FACTS: Field[] = ["situation", "bankFeedback", "refinanceReason", "otherProperties", "additionalFundsSource"];

function FactRow({ fact, value }: { fact: Field; value: unknown }) {
  const text = formatFact(fact, value);
  if (LONG_FACTS.includes(fact)) {
    return (
      <div className="sm:col-span-2">
        <dt className="text-[var(--color-muted)]">{FACT_LABELS[fact]}</dt>
        <dd className="mt-0.5 font-medium [overflow-wrap:anywhere]">{text}</dd>
      </div>
    );
  }
  return (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-[var(--color-muted)]">{FACT_LABELS[fact]}</dt>
      <dd className="min-w-0 truncate text-right font-medium" title={text}>
        {text}
      </dd>
    </div>
  );
}

// The file, ready for whoever the script routes it to: the key facts, and the rest on request.
function HandoffCard({ handoff, facts }: { handoff: Handoff; facts: LeadFacts }) {
  const [open, setOpen] = useState(false);
  const role = TEAM[handoff.route].role;
  const rows = HANDOFF_FACTS.filter((fact) => facts[fact] !== null);
  const more = (Object.keys(FACT_LABELS) as Field[]).filter((fact) => !(HANDOFF_FACTS as Field[]).includes(fact) && facts[fact] !== null);
  const count = more.length + (facts.notes ? 1 : 0);
  return (
    <div className="results">
      <div className="border-b border-[var(--color-frame)] bg-[var(--color-warm-2)] px-4 py-3">
        <p className="flex items-center gap-2 text-[13.5px] font-medium">
          <StateIcon state="done" small />
          Ready for review by our {role}
        </p>
      </div>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 px-4 py-3 text-[13px] sm:grid-cols-2">
        {rows.map((fact) => (
          <FactRow key={fact} fact={fact} value={facts[fact]} />
        ))}
      </dl>
      {count > 0 && (
        <>
          {open && (
            <dl id={`file-${handoff.at}`} className="rise-in grid grid-cols-1 gap-x-6 gap-y-1.5 border-t border-dashed border-[var(--color-frame)] px-4 py-3 text-[13px] sm:grid-cols-2">
              {more.map((fact) => (
                <FactRow key={fact} fact={fact} value={facts[fact]} />
              ))}
              {facts.notes && (
                <div className="sm:col-span-2">
                  <dt className="text-[var(--color-muted)]">Notes</dt>
                  <dd className="mt-0.5 font-medium [overflow-wrap:anywhere]">{facts.notes}</dd>
                </div>
              )}
            </dl>
          )}
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-controls={`file-${handoff.at}`}
            className="flex w-full items-center justify-center gap-1.5 border-t border-[var(--color-frame)] px-4 py-2 text-[12.5px] font-medium text-[var(--color-muted)] transition-colors hover:bg-[var(--color-warm-2)] hover:text-[var(--color-ink)]"
          >
            {open ? "Hide details" : `Show all details (${count} more)`}
            <svg viewBox="0 0 16 16" aria-hidden="true" className={`h-3 w-3 transition-transform duration-200 ${open ? "rotate-180" : ""}`}>
              <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </>
      )}
      <p className="border-t border-[var(--color-frame)] px-4 py-2.5 text-xs text-[var(--color-muted)]">
        Preview: nothing is sent yet. Live, this goes to {handoff.assignee}.
      </p>
    </div>
  );
}
