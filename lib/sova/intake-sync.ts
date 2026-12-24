/*
 * Sends what the client has confirmed to the backend, as the borrower: a request for the broker is
 * created once, then its details are saved after every change. No case exists yet: the backend only
 * makes one if a broker approves the request. Server only (called by /api/chat). Code decides when
 * (not the model), and a failed call never breaks the chat: it is logged and the reply goes on.
 */

import { backendFetch } from "@/lib/backend";

import type { Account } from "./agent";
import type { LeadState } from "./lead";

// The name the case gets if it is approved: who, and where the property is.
function caseNameFor(lead: LeadState, account: Account) {
  const { facts } = lead;
  let place = facts.propertyCity ?? "";
  if (facts.propertyProvince) place = place + ", " + facts.propertyProvince;
  return (facts.fullName ?? account.fullName) + " · " + place;
}

// Tool 1: creates the request for this chat. Returns its id, or null when the backend said no.
export async function createIntake(token: string, conversationId: string, lead: LeadState, account: Account) {
  const response = await backendFetch("/borrower/intakes", {
    method: "POST",
    token,
    body: { conversationId, caseName: caseNameFor(lead, account) },
  });
  if (!response.ok) {
    console.warn("[sova] could not create the request:", response.status);
    return null;
  }
  const data = await response.json();
  return data.intakeId as string;
}

// Tool 2: saves every fact the client has given (the ones still unknown are left out).
export async function saveIntake(token: string, intakeId: string, lead: LeadState) {
  const body: Record<string, unknown> = {};
  for (const [fact, value] of Object.entries(lead.facts)) {
    if (value !== null) body[fact] = value;
  }
  if (lead.assessment) {
    body.outcome = lead.assessment.outcome;
    body.outcomeReason = lead.assessment.reason;
  }
  const response = await backendFetch("/borrower/intakes/" + intakeId, { method: "PUT", token, body });
  // 409: the broker already reviewed it, so it is locked. Nothing to do.
  if (!response.ok && response.status !== 409) console.warn("[sova] could not save the request details:", response.status);
}

// Runs once per chat run, after the answer. Returns the lead with its intakeId.
export async function syncIntake(token: string, conversationId: string, before: LeadState, after: LeadState, account: Account) {
  const factsChanged = JSON.stringify(before.facts) !== JSON.stringify(after.facts);
  const assessmentChanged = JSON.stringify(before.assessment) !== JSON.stringify(after.assessment);
  const confirmed = after.facts.transactionType !== null && after.facts.propertyCity !== null;
  const needsIntake = after.intakeId === null && confirmed;
  if (!factsChanged && !assessmentChanged && !needsIntake) return after;

  let lead = after;
  try {
    if (lead.intakeId === null && confirmed) {
      const intakeId = await createIntake(token, conversationId, lead, account);
      if (intakeId) lead = { ...lead, intakeId };
    }
    if (lead.intakeId !== null) await saveIntake(token, lead.intakeId, lead);
  } catch (error) {
    console.warn("[sova] request sync failed:", error);
  }
  return lead;
}
