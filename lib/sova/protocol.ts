/*
 * What travels between the chat and /api/chat.
 *
 * Request: the conversation as plain text turns, the lead state for this chat (the server is
 * stateless; the browser keeps each chat), and what Sova remembers about the client across chats.
 *
 * Response: newline-delimited JSON (one StreamEvent per line), so the chat can draw text as it
 * streams, render each tool call as it happens (generative UI), and keep the lead state current.
 */

import type { Assessment, ClientMemory, Handoff, LeadFact, LeadFacts, LeadState } from "./lead";

export type TranscriptMessage = { role: "user" | "assistant"; content: string };

export type ChatRequest = {
  messages: TranscriptMessage[];
  lead: LeadState;
  memory: ClientMemory;
  conversationId: string;
};

export const TOOL_NAMES = ["save_lead_details", "show_contact", "request_email_change"] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

// What each tool returns, which is also what its card renders.
export type ToolOutputs = {
  save_lead_details: {
    saved: Partial<Record<LeadFact, unknown>>;
    declined: LeadFact[];
    // Set when this save completed the interview (or changed a fact the decision uses).
    assessment: Assessment | null;
    // Set when this save completed the contact details of a routed file.
    handoff: Handoff | null;
    // With a handoff: the facts it carries, for its card.
    facts: LeadFacts | null;
  };
  // The card reads CONTACT itself, so the model never sees the details.
  show_contact: { shown: true };
  // newEmail is null when there was no address to send (need_address).
  request_email_change: { status: "sent" | "already_pending" | "unchanged" | "need_address" | "failed"; newEmail: string | null };
};

export type StreamEvent =
  | { type: "text"; delta: string }
  | { type: "tool_start"; id: string; name: ToolName }
  | { [K in ToolName]: { type: "tool_result"; id: string; name: K; output: ToolOutputs[K] } }[ToolName]
  | { type: "state"; lead: LeadState }
  | { type: "suggestions"; options: string[] }
  // The reply's text since the last tool call, corrected by the server.
  | { type: "replace_text"; text: string }
  // Development only: how the run went, for comparing models.
  | { type: "meta"; model: string; ms: number; usage: { requests: number; inputTokens: number; cachedTokens: number; outputTokens: number; costUsd: number | null }; patched: number; scrubbed: number; prefilled: string[]; next: string }
  | { type: "error"; message: string }
  | { type: "done" };

// Reads a fetch body as StreamEvents, one per line.
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline !== -1) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line) yield JSON.parse(line) as StreamEvent;
        newline = buffer.indexOf("\n");
      }
    }
    if (buffer.trim()) yield JSON.parse(buffer) as StreamEvent;
  } finally {
    reader.releaseLock();
  }
}
