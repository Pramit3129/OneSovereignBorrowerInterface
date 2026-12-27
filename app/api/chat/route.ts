import { type AgentInputItem, assistant, run, user } from "@openai/agents";
import { z } from "zod";

import { type Account, FACT_NAMES, LeadFactsSchema, type SovaContext, sovaOn } from "@/lib/sova/agent";
import { backendFetch } from "@/lib/backend";
import { PRICES, SOVA_MODEL, costOf } from "@/lib/sova/model";
import { type LeadState, money } from "@/lib/sova/lead";
import type { StreamEvent, ToolName } from "@/lib/sova/protocol";
import { TOOL_NAMES } from "@/lib/sova/protocol";
import { EMAIL_CHANGE_LINES, LINES, type Plan, SCRIPTED_QUESTIONS, asksForEmailChange, asksForPerson, emailsIn, isQuestion, madeUpFigure, plainAnswer, plan, settle, without } from "@/lib/sova/script";
import { syncIntake } from "@/lib/sova/intake-sync";
import { readToken } from "@/lib/session-cookie";

/*
 * POST /api/chat: runs Sova (lib/sova/agent.ts) on the conversation and streams the run back as
 * newline-delimited JSON (lib/sova/protocol.ts): text deltas as they're generated, each tool call
 * as it starts and finishes, the lead state after every change, and the quick replies for the
 * question Sova ended on.
 */

export const maxDuration = 60;

const RequestSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(8000) }))
    .min(1)
    .max(120),
  lead: z.object({
    facts: LeadFactsSchema.extend({ notes: z.string().max(1000).nullable() }),
    said: z.array(z.enum(["welcome_back", "intro", "bank_advice", "routing", "shortfall", "decline"])).max(10),
    skipped: z.array(z.enum(FACT_NAMES)).max(30),
    handoff: z
      .object({ route: z.enum(["specialist", "conventional"]), assignee: z.string().max(40), at: z.number(), sent: z.literal(false) })
      .nullable(),
    intakeId: z.string().uuid().nullable().default(null),
  }),
  memory: z.object({
    fullName: z.string().max(120).nullable(),
    phone: z.string().max(40).nullable(),
    email: z.string().max(120).nullable(),
    referralSource: z.string().max(120).nullable(),
    inquiries: z
      .array(
        z.object({
          chatId: z.string().max(64),
          at: z.number(),
          transactionType: z.string().max(20).nullable(),
          location: z.string().max(120).nullable(),
          outcome: z.enum(["specialist", "conventional", "shortfall", "declined"]).nullable(),
          handedOff: z.boolean(),
        }),
      )
      .max(50),
  }),
  conversationId: z.string().min(1).max(100),
});

const SIGN_IN_RESPONSE = { error: "Sign in to chat.", code: "unauthorized" };

// The signed-in borrower, read from the backend with their cookie. Null when not signed in.
async function readAccount(token: string): Promise<Account | null> {
  try {
    const response = await backendFetch("/auth/borrower/me", { token });
    if (!response.ok) return null;
    const me = await response.json();
    return { firstName: me.firstName, fullName: me.firstName + " " + me.lastName, email: me.email, phone: me.phone, username: me.username };
  } catch {
    return null;
  }
}

const isToolName = (name: string): name is ToolName => (TOOL_NAMES as readonly string[]).includes(name);

// For checking the model said a line: case, spacing and curly quotes don't matter.
const loose = (value: string) =>
  value
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, " ")
    .trim();

// Everything a figure in Sova's reply may come from.
function figureSources(clientTexts: string[], lead: LeadState, last: Plan | null) {
  const sources = [...clientTexts, JSON.stringify(lead.facts)];
  const assessment = lead.assessment;
  if (assessment) {
    sources.push(money(assessment.stake), money(assessment.requiredStake), money(assessment.propertyValue));
    sources.push(Math.round(assessment.stakeRatio * 100) + "%", Math.round(assessment.requiredRatio * 100) + "%");
  }
  for (const line of last?.say ?? []) sources.push(line.text);
  if (last?.ask) sources.push(last.ask);
  for (const line of Object.values(LINES)) {
    if (typeof line === "string") sources.push(line);
  }
  return sources;
}

// Drops a JSON object the model sometimes writes at the start of a reply instead of calling the
// tool. Sova's replies never start with "{", so anything that does is held back until it closes.
function jsonScrubber() {
  let dropped = 0;
  let mode: "start" | "json" | "text" = "start";
  let held = "";
  let depth = 0;
  let inString = false;
  let escaped = false;
  return {
    get dropped() {
      return dropped;
    },
    reset() {
      mode = "start";
      held = "";
      depth = 0;
      inString = false;
      escaped = false;
    },
    push(delta: string) {
      let out = "";
      for (const char of delta) {
        if (mode === "text") {
          out += char;
        } else if (mode === "start") {
          if (/\s/.test(char)) held += char;
          else if (char === "{") {
            mode = "json";
            depth = 1;
            held = "";
          } else {
            mode = "text";
            out += held + char;
            held = "";
          }
        } else if (inString) {
          if (escaped) escaped = false;
          else if (char === "\\") escaped = true;
          else if (char === '"') inString = false;
        } else if (char === '"') inString = true;
        else if (char === "{") depth++;
        else if (char === "}" && --depth === 0) {
          mode = "start";
          dropped++;
          console.warn("[sova] dropped JSON the model wrote into its reply");
        }
      }
      return out;
    },
  };
}

export async function POST(request: Request) {
  if (!process.env.OPENAI_API_KEY) {
    return Response.json({ error: "Sova isn't set up yet: OPENAI_API_KEY is missing on the server." }, { status: 500 });
  }

  const token = await readToken();
  if (!token) return Response.json(SIGN_IN_RESPONSE, { status: 401 });
  const borrower = await readAccount(token);
  if (!borrower) return Response.json(SIGN_IN_RESPONSE, { status: 401 });

  const parsed = RequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request." }, { status: 400 });
  const { messages, lead: incoming, memory, conversationId } = parsed.data;
  if (messages[messages.length - 1].role !== "user") return Response.json({ error: "The last message must be the client's." }, { status: 400 });

  // The decision is never taken from the browser: it's made again here from the facts.
  let lead: LeadState = settle({ ...incoming, assessment: null }).state;
  // How the facts stood when this run began, to see later whether it changed anything.
  const leadBefore = lead;
  // A plain answer to the question just asked is recorded by code, before the model runs.
  const latestUserText = messages[messages.length - 1].content;
  // Sova's last message asked for the new email address, and this one gives it.
  const lastReply = messages.findLast((message) => message.role === "assistant")?.content ?? "";
  const answersNeedAddress = loose(lastReply).includes(loose(LINES.emailNeedAddress)) && emailsIn(latestUserText).length > 0;
  const emailChangeMessage = answersNeedAddress || asksForEmailChange(latestUserText);
  // Such a message answers no interview question, and digits in an address aren't an amount.
  const quick = emailChangeMessage ? null : plainAnswer(plan(lead, memory, borrower).step, latestUserText);
  const prefilled = quick ? (Object.keys(quick) as (keyof typeof quick)[]).filter((fact) => lead.facts[fact] === null && !lead.skipped.includes(fact)) : [];
  if (quick && prefilled.length) {
    lead = settle({ ...lead, facts: { ...lead.facts, ...Object.fromEntries(prefilled.map((fact) => [fact, quick[fact]])) } }).state;
  }
  // In development a benchmark can ask for another (priced) model.
  const asked = request.headers.get("x-sova-model");
  const model = process.env.NODE_ENV === "development" && asked && asked in PRICES ? asked : SOVA_MODEL;
  const started = Date.now();
  const input: AgentInputItem[] = messages.filter((message) => message.content.trim()).map((message) => (message.role === "user" ? user(message.content) : assistant(message.content)));
  const context: SovaContext = { lead, memory, account: borrower, lastPlan: null, latestUserText, plainReply: quick !== null && !("situation" in quick), token, emailChangeMessage, answersNeedAddress, emailChange: null };

  // Stop the model as soon as the reader goes away (the client pressed stop, or left).
  const abort = new AbortController();
  request.signal.addEventListener("abort", () => abort.abort(), { once: true });

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: StreamEvent) => {
        if (!abort.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      const scrub = jsonScrubber();
      // Everything streamed in this run, to check the script lines are in it.
      let spoken = "";
      // The text since the latest tool call: the reply's last paragraph group, which can be corrected.
      let segment = "";
      let patched = 0;
      let contactShown = false;
      // A script line counts as said the moment it streams, so a later model call in the same run
      // isn't told to say it again.
      const markSaid = () => {
        const heard = loose(spoken);
        const lines = context.lastPlan?.say.filter((line) => !context.lead.said.includes(line.id) && heard.includes(loose(line.text))) ?? [];
        if (lines.length) context.lead = { ...context.lead, said: [...context.lead.said, ...lines.map((line) => line.id)] };
      };
      try {
        const result = await run(sovaOn(model), input, { stream: true, context, signal: abort.signal, maxTurns: 6 });
        for await (const event of result) {
          if (event.type === "raw_model_stream_event") {
            if (event.data.type === "response_started") scrub.reset();
            if (event.data.type === "output_text_delta" && event.data.delta) {
              const delta = scrub.push(event.data.delta);
              if (delta) {
                spoken += delta;
                segment += delta;
                send({ type: "text", delta });
                markSaid();
              }
            }
            continue;
          }
          if (event.type !== "run_item_stream_event") continue;
          if (event.name === "tool_called" && event.item.type === "tool_call_item") {
            const raw = event.item.rawItem;
            if (raw.type === "function_call" && isToolName(raw.name)) {
              send({ type: "tool_start", id: raw.callId, name: raw.name });
              if (raw.name === "show_contact") contactShown = true;
              segment = "";
            }
          } else if (event.name === "tool_output" && event.item.type === "tool_call_output_item") {
            const raw = event.item.rawItem;
            if (raw.type === "function_call_result" && isToolName(raw.name)) {
              send({ type: "tool_result", id: raw.callId, name: raw.name, output: event.item.output } as StreamEvent);
              send({ type: "state", lead: context.lead });
            }
          }
        }
        await result.completed;

        // Safety net. A scripted question other than the planned one (a model copying its last
        // turn) is taken out, and a script line or the planned question it left out is added, word
        // for word, so the client always hears the right question (and the record stays true).
        const last = context.lastPlan;
        // All the text the client ends up seeing, after the corrections below.
        let finalReply = spoken;
        if (last) {
          const asked = last.ask && isQuestion(last.ask) ? last.ask : null;
          let reply = segment;
          for (const question of SCRIPTED_QUESTIONS) if (question !== asked) reply = without(reply, question);
          const stale = reply !== segment;
          reply = reply.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
          const missing = last.say.filter((line) => !context.lead.said.includes(line.id)).map((line) => line.text);
          const heard = loose(spoken.slice(0, spoken.length - segment.length) + reply);
          if (asked && !heard.includes(loose(asked))) missing.push(asked);
          // What happened to their email request comes first.
          const emailLine = context.emailChange ? EMAIL_CHANGE_LINES[context.emailChange.status] : null;
          if (emailLine && !loose(spoken).includes(loose(emailLine))) missing.unshift(emailLine);
          patched = missing.length + (stale ? 1 : 0);
          finalReply = [spoken.slice(0, spoken.length - segment.length), reply, ...missing].filter(Boolean).join("\n\n");
          if (stale) {
            console.warn("[sova] took out a question that wasn't this turn's:", segment.trim());
            send({ type: "replace_text", text: [reply, ...missing].filter(Boolean).join("\n\n") });
          } else if (missing.length) {
            console.warn("[sova] added script lines the model left out:", missing);
            send({ type: "text", delta: (segment.trim() ? "\n\n" : "") + missing.join("\n\n") });
          }
        }
        // The answer is out, so the script lines it was told to say have been said.
        if (last && last.say.length) {
          const said = [...new Set([...context.lead.said, ...last.say.map((line) => line.id)])];
          context.lead = { ...context.lead, said };
        }
        // Tell the backend what the client confirmed in this run (creates the request the first time).
        context.lead = await syncIntake(token, conversationId, leadBefore, context.lead, borrower);
        send({ type: "state", lead: context.lead });
        // The card the model should have shown: a person was asked for, Sova couldn't answer, or
        // it stated a figure nobody gave it. Not for an email change, which the broker handles.
        if (!contactShown && !context.emailChange && !emailChangeMessage) {
          const heard = loose(finalReply);
          let needed = asksForPerson(latestUserText) || heard.includes(loose(LINES.cantAnswer)) || heard.includes(loose(LINES.ratesAndFees));
          const clientTexts = messages.filter((message) => message.role === "user").map((message) => message.content);
          if (!needed && madeUpFigure(finalReply, figureSources(clientTexts, context.lead, last))) {
            console.warn("[sova] the reply had a figure nobody gave it; showing the contact card");
            needed = true;
          }
          if (needed) {
            const id = "contact-" + crypto.randomUUID();
            send({ type: "tool_start", id, name: "show_contact" });
            send({ type: "tool_result", id, name: "show_contact", output: { shown: true } });
          }
        }
        if (last?.ask && last.options) send({ type: "suggestions", options: last.options });

        const used = result.state.usage;
        const tokens = {
          requests: used.requests,
          inputTokens: used.inputTokens,
          cachedTokens: used.inputTokensDetails.reduce((sum, detail) => sum + (Number(detail.cached_tokens) || 0), 0),
          outputTokens: used.outputTokens,
        };
        const usage = { ...tokens, costUsd: costOf(model, tokens) };
        const ms = Date.now() - started;
        console.info(`[sova] ${model} ${ms}ms ${usage.requests} calls, ${usage.inputTokens} in (${usage.cachedTokens} cached), ${usage.outputTokens} out, $${usage.costUsd?.toFixed(5) ?? "?"}`);
        if (process.env.NODE_ENV === "development") {
          send({ type: "meta", model, ms, usage, patched, scrubbed: scrub.dropped, prefilled, next: plan(context.lead, memory, borrower).step });
        }
        send({ type: "done" });
      } catch (error) {
        if (!abort.signal.aborted) {
          console.error("[sova] run failed", error);
          send({ type: "error", message: "Sova couldn't finish that answer. Please try again." });
        }
      } finally {
        try {
          controller.close();
        } catch {
          // Already closed by a cancelled reader.
        }
      }
    },
    cancel() {
      abort.abort();
    },
  });

  return new Response(body, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
