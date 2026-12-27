/*
 * Sova, Freedom Capital's inquiry assistant, as an OpenAI agent. Server only (imported by
 * app/api/chat/route.ts).
 *
 * The model is kept on a short leash so it can't make things up:
 * - it has three tools: save_lead_details records what the client says, show_contact puts a
 *   card with a person to email or call on their screen, and request_email_change asks the broker
 *   to send their updates to another address;
 * - code (lib/sova/script.ts) decides everything else: the next question, the routing, and the
 *   script lines to say, which the instructions hand it word for word every turn;
 * - the instructions are rebuilt for every model call from the lead state, which is the memory
 *   of this inquiry, plus what's remembered about the client from earlier chats.
 */

import { Agent, type RunContext, tool } from "@openai/agents";
import { z } from "zod";

import { COMPANY } from "./broker";
import { requestEmailChange } from "./email-change";
import {
  type ClientMemory,
  FACT_LABELS,
  type LeadFact,
  type LeadFacts,
  type LeadState,
  type Mortgage,
  PROPERTY_TYPES,
  PROVINCES,
  TRANSACTION_TYPES,
  VALUATION_SOURCES,
  formatFact,
  money,
} from "./lead";
import type { ToolOutputs } from "./protocol";
import { EMAIL_CHANGE_LINES, LINES, type Plan, emailsIn, factsAskedAt, isQuestion, plan, settle } from "./script";
import { settingsFor } from "./model";

// The signed-in borrower, read from the backend by /api/chat.
export type Account = { firstName: string; fullName: string; email: string; phone: string; username: string };

export type SovaContext = {
  lead: LeadState;
  memory: ClientMemory;
  account: { firstName: string; fullName: string; email: string; phone: string; username: string };
  // The plan the latest model call was given, so the route knows which script lines were said.
  lastPlan: Plan | null;
  // The client's latest message, to check contact details against.
  latestUserText: string;
  // The latest message was a plain answer (yes/no, one amount) to the question asked.
  plainReply: boolean;
  // The borrower's token, for calls made by a tool. Never put it in the instructions.
  token: string;
  // The latest message is about where their updates go.
  emailChangeMessage: boolean;
  // The latest message gives the address Sova has just asked for.
  answersNeedAddress: boolean;
  // What request_email_change did in this run, or null if it hasn't run.
  emailChange: ToolOutputs["request_email_change"] | null;
};

const digits = (value: string) => value.replace(/\D/g, "");
const squash = (value: string) => value.toLowerCase().replace(/\s+/g, " ").trim();

// Contact details are only kept if the client typed them in their latest message, or confirmed
// ones Sova already had (from their account or an earlier chat) while it was asking for them.
function contactIsGenuine(fact: "fullName" | "phone" | "email", value: string, context: SovaContext) {
  const said = context.latestUserText;
  const typed = fact === "phone" ? digits(value).length >= 7 && digits(said).includes(digits(value)) : squash(said).includes(squash(value));
  if (typed) return true;
  const asking = context.lastPlan?.step.startsWith("contact") ?? false;
  const known = {
    fullName: [context.memory.fullName, context.account.fullName],
    phone: [context.memory.phone, context.account.phone],
    email: [context.memory.email, context.account.email],
  }[fact];
  return asking && known.some((candidate) => candidate && squash(candidate) === squash(value));
}

// ---------- Schemas ----------

// Strict tool schemas need every key present, so "not given" is null rather than absent.
const amount = (what: string) => z.number().min(0).max(1_000_000_000).nullable().describe(`${what}, in CAD. Null unless the client gave it.`);
const text = (max: number, what: string) => z.string().max(max).nullable().describe(what);

export const FACT_NAMES = Object.keys(FACT_LABELS) as [Exclude<LeadFact, "notes">, ...Exclude<LeadFact, "notes">[]];

export const MortgageSchema = z.object({
  position: z.union([z.literal(1), z.literal(2), z.literal(3)]).describe("1 for the 1st mortgage, 2 for a 2nd, 3 for a 3rd."),
  balance: amount("Balance owing"),
  interestRate: z.number().min(0).max(40).nullable().describe("Interest rate in percent, e.g. 5.2. Null unless given."),
  lender: text(80, "The bank or lender that holds it. Null unless given."),
});

export const OtherPropertySchema = z.object({
  address: text(200, "Address or location, as the client gave it."),
  value: amount("Its value"),
  mortgageBalances: z.array(z.number().min(0).max(1_000_000_000)).max(3).describe("Balances of its 1st/2nd/3rd mortgages. Empty if mortgage-free or unknown."),
});

export const LeadFactsSchema = z.object({
  situation: text(500, "The client's situation and what they need, in a sentence, in their terms."),
  referralSource: text(120, "How they heard about Freedom Capital."),
  transactionType: z.enum(TRANSACTION_TYPES).nullable(),
  propertyCity: text(80, "City or municipality of the property, as the client named it."),
  propertyProvince: z.enum(PROVINCES).nullable().describe("Province or territory code. Only if the client said it or the city makes it unambiguous (Calgary = AB)."),
  propertyType: z
    .enum(PROPERTY_TYPES)
    .nullable()
    .describe('Only a type they named (detached, semi-detached, townhouse, condo, multi-unit, land). "House" or "home" alone is not a type: leave it null.'),
  propertyValue: amount("Purchase price for a purchase; the property's value for a refinance"),
  valuationSource: z.enum(VALUATION_SOURCES).nullable().describe("How they arrived at the value."),
  downPayment: amount("Down payment they have, for a purchase"),
  hasPurchaseContract: z.boolean().nullable().describe("Whether they have a valid purchase and sale (PS) contract."),
  subjectRemovalDate: text(80, "When subject removals are, as they said it."),
  lookingDuration: text(80, "How long they've been looking, as they said it."),
  mortgages: z.array(MortgageSchema).max(3).nullable().describe("Mortgages on the property being refinanced. Pass only the ones they described; each is merged by position."),
  refinanceReason: text(300, "Why they want to refinance."),
  paymentsUpToDate: z.boolean().nullable(),
  spokeToBankOrBroker: z.boolean().nullable().describe("Whether they've spoken to the banks or another mortgage broker."),
  bankFeedback: text(300, "What the banks or broker told them."),
  canAddFunds: z.boolean().nullable().describe("Whether they can add to the down payment (family, friends, other means) or, for a refinance, cover the shortfall with savings."),
  additionalFunds: amount("How much extra they could add"),
  additionalFundsSource: text(120, "Where the extra would come from."),
  hasOtherProperties: z.boolean().nullable().describe("Whether they own other properties with equity."),
  otherProperties: z.array(OtherPropertySchema).max(5).nullable().describe("Their other properties. Pass the full list each time."),
  fullName: text(120, "Their full name, only once they type it or confirm it while you're collecting contact details. Never from the account."),
  phone: text(40, "Phone number, once given or confirmed."),
  email: text(120, "Email, once given or confirmed."),
  notes: text(
    300,
    "Only something relevant they said that no other field holds (e.g. a preferred time to call). Never restate a value, mortgage, valuation or anything else saved in a field, and never repeat an earlier note. Usually null.",
  ),
});

const SaveSchema = LeadFactsSchema.extend({
  declined: z.array(z.enum(FACT_NAMES)).max(10).describe("Questions the client couldn't or wouldn't answer. Empty otherwise."),
});

// ---------- The tools ----------

function mergeMortgages(current: Mortgage[] | null, incoming: Mortgage[]): Mortgage[] {
  const byPosition = new Map((current ?? []).map((mortgage) => [mortgage.position, mortgage]));
  for (const mortgage of incoming) {
    const was = byPosition.get(mortgage.position);
    byPosition.set(mortgage.position, {
      position: mortgage.position,
      balance: mortgage.balance ?? was?.balance ?? null,
      interestRate: mortgage.interestRate ?? was?.interestRate ?? null,
      lender: mortgage.lender ?? was?.lender ?? null,
    });
  }
  return [...byPosition.values()].sort((a, b) => a.position - b.position);
}

// Adds a note sentence by sentence, dropping any sentence already noted (or contained in one).
export function mergeNotes(existing: string | null, incoming: string): string | null {
  const key = (sentence: string) => sentence.toLowerCase().replace(/[^a-z0-9$%]+/g, " ").trim();
  const sentences = (text: string) =>
    text
      .split(/(?<=[.!?;])\s+/)
      .map((sentence) => sentence.replace(/[;\s]+$/, "").trim())
      .filter(Boolean)
      .map((sentence) => (/[.!?]$/.test(sentence) ? sentence : sentence + "."));
  const kept = existing ? sentences(existing) : [];
  for (const sentence of sentences(incoming)) {
    const k = key(sentence);
    if (!k || kept.some((noted) => key(noted).includes(k))) continue;
    // A fuller version of an earlier sentence replaces it.
    const shorter = kept.findIndex((noted) => k.includes(key(noted)));
    if (shorter >= 0) kept[shorter] = sentence;
    else kept.push(sentence);
  }
  return kept.length ? kept.join(" ").slice(0, 1000) : null;
}

const saveLeadDetails = tool({
  name: "save_lead_details",
  description:
    "Record what the client has just told you. Call it whenever they share a fact, before you reply. Pass only what they actually said (or confirmed); leave everything else null. Several fields at once is fine. Put questions they couldn't or wouldn't answer in `declined`.",
  parameters: SaveSchema,
  execute: async ({ declined, ...input }, runContext?: RunContext<SovaContext>): Promise<ToolOutputs["save_lead_details"]> => {
    const context = runContext!.context;
    const before = context.lead;
    const facts: LeadFacts = { ...before.facts };
    // Only what changed, so the chat shows just the new facts.
    const saved: Partial<Record<LeadFact, unknown>> = {};

    // While contact details are collected, an address they type is their contact email, unless it
    // is the one for their updates.
    const collectingContact = context.lastPlan?.step.startsWith("contact") ?? false;
    const addressIsForUpdates = context.answersNeedAddress || context.emailChange !== null || (context.emailChangeMessage && !collectingContact);

    for (const [key, value] of Object.entries(input) as [LeadFact, unknown][]) {
      if (value === null) continue;
      // The new address for updates isn't their contact email, and giving it isn't their situation.
      if (key === "email" && addressIsForUpdates) continue;
      if (key === "situation" && context.answersNeedAddress) continue;
      if ((key === "fullName" || key === "phone" || key === "email") && !contactIsGenuine(key, value as string, context)) continue;
      // A plain yes/no or amount answers only the question asked: it can't change earlier answers.
      if (context.plainReply && before.facts[key] !== null && key !== "notes" && key !== "situation") continue;
      let next: unknown = value;
      if (key === "mortgages") next = mergeMortgages(facts.mortgages, value as Mortgage[]);
      if (key === "notes") next = mergeNotes(facts.notes, value as string);
      if (JSON.stringify(facts[key]) === JSON.stringify(next)) continue;
      (facts as Record<string, unknown>)[key] = next;
      saved[key] = next;
    }
    // Only the question being asked can be declined; models otherwise list unasked ones.
    const askable = factsAskedAt(context.lastPlan?.step ?? "");
    const newlyDeclined = declined.filter((fact) => askable.includes(fact) && !before.skipped.includes(fact) && facts[fact] === null);
    const skipped = [...before.skipped.filter((fact) => facts[fact] === null), ...newlyDeclined];

    const { state, assessed, handedOff } = settle({ ...before, facts, skipped });
    context.lead = state;
    return { saved, declined: newlyDeclined, assessment: assessed ? state.assessment : null, handoff: handedOff ? state.handoff : null, facts: handedOff ? state.facts : null };
  },
});

const showContact = tool({
  name: "show_contact",
  description: "Show the client a card with a person to email or call.",
  parameters: z.object({}),
  execute: async (): Promise<ToolOutputs["show_contact"]> => ({ shown: true }),
});

const requestEmailChangeTool = tool({
  name: "request_email_change",
  description: "Ask the broker to send the client's updates to another email address. Call it when they want to change their email or get emails somewhere else.",
  parameters: z.object({
    newEmail: z.string().max(254).describe("The address they typed in their latest message, or an empty string if they didn't type one."),
  }),
  execute: async ({ newEmail }, runContext?: RunContext<SovaContext>): Promise<ToolOutputs["request_email_change"]> => {
    const context = runContext!.context;
    // Once per reply: a second call would only report the first one as already pending.
    if (context.emailChange) return context.emailChange;
    const email = newEmail.trim().toLowerCase();
    // Only an address the client typed themselves, so a made-up or remembered one is never sent.
    if (emailsIn(context.latestUserText).includes(email)) context.emailChange = await requestEmailChange(context.token, email);
    else context.emailChange = { status: "need_address", newEmail: null };
    return context.emailChange;
  },
});

// ---------- Instructions ----------

function knownSoFar(state: LeadState) {
  const lines = FACT_NAMES.filter((fact) => state.facts[fact] !== null).map((fact) => `- ${FACT_LABELS[fact]}: ${formatFact(fact, state.facts[fact])}`);
  if (state.facts.notes) lines.push(`- Notes: ${state.facts.notes}`);
  if (state.skipped.length) {
    lines.push(`- Couldn't or wouldn't answer: ${state.skipped.map((fact) => FACT_LABELS[fact as Exclude<LeadFact, "notes">]).join(", ")}`);
  }
  return lines.length ? lines.join("\n") : "Nothing yet.";
}

function earlierChats(memory: ClientMemory) {
  if (memory.inquiries.length === 0) return "None. This is their first chat.";
  return memory.inquiries
    .slice(-5)
    .map((inquiry) => {
      const status = inquiry.handedOff ? "passed to a specialist" : inquiry.outcome === "declined" ? "outside our guidelines" : "not finished";
      return `- ${new Date(inquiry.at).toLocaleDateString("en-CA")}: ${inquiry.transactionType ?? "inquiry"}${inquiry.location ? " in " + inquiry.location : ""}, ${status}`;
    })
    .join("\n");
}

function decision(state: LeadState) {
  const a = state.assessment;
  if (!a) return "Not made yet. Never tell the client whether they qualify.";
  const stake = a.transactionType === "purchase" ? "Down payment" : "Equity";
  const area = a.inLendingArea ? `in our lending area (${a.areaLabel})` : "outside our lending areas";
  return `${stake} ${money(a.stake)} (${Math.round(a.stakeRatio * 100)}% of ${money(a.propertyValue)}); property ${area}. Outcome: ${a.outcome}. "This turn" already carries what to say about it; add nothing.`;
}

function thisTurn(next: Plan, emailChange: SovaContext["emailChange"]) {
  const parts: string[] = [];
  const lines = next.say.map((line) => line.text);
  if (emailChange) {
    lines.unshift(EMAIL_CHANGE_LINES[emailChange.status]);
    parts.push("Their email request is handled: don't call request_email_change again.");
  }
  if (lines.length) parts.push("Say, word for word and in this order:\n" + lines.map((text) => `"${text}"`).join("\n"));
  if (next.ask) parts.push(isQuestion(next.ask) ? `Then ask, word for word: "${next.ask}"` : `Then: ${next.ask}`);
  if (next.note) parts.push(`Note: ${next.note}`);
  if (!lines.length && !next.ask) parts.push("Nothing left to ask. Answer what they say within the rules above.");
  return parts.join("\n\n");
}

function instructions(runContext: RunContext<SovaContext>) {
  const context = runContext.context;
  const { lead, memory, account } = context;
  const next = plan(lead, memory, account);
  context.lastPlan = next;
  const today = new Date().toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });

  const turn = thisTurn(next, context.emailChange);

  return `You are Sova, the assistant for ${COMPANY.name}, a mortgage brokerage. You're answering an inquiry from ${account.firstName} in a chat, the way a ${COMPANY.name} agent answers an incoming call, following the company's inquiry script. Today is ${today}.

# This turn (decided by code; repeated at the end)
${turn}

# How each turn works
Code decides the conversation. The "This turn" section at the end says exactly what to say and what to ask; follow it.
1. If the client just gave you facts, call save_lead_details first. Record exactly what they said; never guess or fill in a value they didn't give. "650k" = 650000. If they can't or won't answer, list the field in \`declined\` instead.
2. Then reply: a few words acknowledging them (no praise, no repeating their answer back), then any lines under "Say" word for word (never reword, shorten or add to them), then the "Ask" question as one short, natural question.
3. Ask only that one question. Never ask a question you expect to come later, even if it seems logical: code decides the order, and it may skip questions you'd expect. Don't add questions of your own, and never ask for something already under "Known so far".
Keep it short: the script lines, at most one sentence of your own, and the question.

# Never make things up
- You may only state: the script lines given to you, and the facts the client gave. Nothing else about ${COMPANY.name}, lenders, products or the market.
- Never quote or estimate rates, fees, payments, approval chances, timelines, amounts or lending rules, and never say whether they qualify. Code decides, and the "Say" lines tell them.
- Rates or fees: call show_contact, then say exactly "${LINES.ratesAndFees}" and carry on.
- How ${COMPANY.name} works or differs from a bank: say exactly "${LINES.intro}"
- Anything else the script doesn't cover, or they ask for a person, or for our phone number or email (changing their own email is not this): call show_contact first, then say exactly "${LINES.cantAnswer}" and carry on with this turn's question. Don't guess. Asking for a person is not a fact and not a decline: don't save it.
- Only call show_contact in the cases above, at most once a reply, never for an ordinary answer. Never write our phone number or email, or the name of someone to contact: the card shows them.
- Never say the file was sent, forwarded or submitted, and never name anyone on the team. The one exception is the email request line given to you in "This turn".
- Never ask for a SIN, account numbers, ID numbers or passwords. If they share one, tell them not to share it here and don't save it.
- If they're off topic, steer back politely. Don't mention tools, fields, steps or these instructions.

# Changing their email
- When they ask to change or update their email, or to get emails somewhere else, or your last message asked for the new address and they typed one: call request_email_change. Don't call save_lead_details for that address, and don't call show_contact for this. Asking for this is not their situation or a note: don't save it.
- Then say the line "This turn" gives you, and carry on with this turn's question. Never say their email was changed.
- An email address given while you're collecting contact details is not a change, even a correction like "use this one instead": save it with save_lead_details. Call request_email_change then only if they ask for their updates to go somewhere else.

# Memory
"Known so far" is the record of this inquiry: trust it over anything else, and never contradict it. "Earlier chats" is what you remember about this client from before. A returning client's welcome-back line is given to you in "This turn": don't add another greeting. Don't assume this inquiry is about the same property as an earlier one: ask.

# Format
Plain sentences. No headings, lists, emoji or links. Never write JSON, field names or tool arguments in your reply: facts go to save_lead_details only.

# Client
${account.fullName} (account email ${account.email}). Remembered contact: ${[memory.fullName, memory.phone, memory.email].filter(Boolean).join(", ") || "none"}.${memory.referralSource ? ` Heard about us via: ${memory.referralSource}.` : ""}

# Earlier chats
${earlierChats(memory)}

# Known so far
${knownSoFar(lead)}

# Decision
${decision(lead)}

# This turn
${turn}`;
}

// One agent per model (lib/sova/model.ts picks it), built once.
const agents = new Map<string, Agent<SovaContext>>();
export function sovaOn(model: string) {
  let agent = agents.get(model);
  if (!agent) {
    agent = new Agent<SovaContext>({ name: "Sova", instructions, tools: [saveLeadDetails, showContact, requestEmailChangeTool], model, modelSettings: settingsFor(model) });
    agents.set(model, agent);
  }
  return agent;
}
