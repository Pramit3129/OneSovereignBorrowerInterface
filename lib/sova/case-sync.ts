/*
 * Sends what the client has confirmed to the backend, as the borrower: a case is created once, then
 * its details are saved after every change. Server only (called by /api/chat). Code decides when
 * (not the model), and a failed call never breaks the chat: it is logged and the reply goes on.
 */

import { backendFetch } from "@/lib/backend";

import type { Account } from "./agent";
import type { LeadState } from "./lead";

// The case name a broker sees: who, and where the property is.
function caseNameFor(lead: LeadState, account: Account) {
  const { facts } = lead;
  let place = facts.propertyCity ?? "";
  if (facts.propertyProvince) place = place + ", " + facts.propertyProvince;
  return (facts.fullName ?? account.fullName) + " · " + place;
}

function dealTypeFor(lead: LeadState) {
  const type = lead.facts.propertyType;
  if (type === null) return undefined;
  if (type === "land") return "LAND";
  return "HOUSE";
}

// Tool 1: creates the case for this chat. Returns its id, or null when the backend said no.
export async function createCase(token: string, conversationId: string, lead: LeadState, account: Account) {
  const transactionType = lead.facts.transactionType;
  const response = await backendFetch("/borrower/cases", {
    method: "POST",
    token,
    body: {
      conversationId,
      caseName: caseNameFor(lead, account),
      transactionType: transactionType ? transactionType.toUpperCase() : undefined,
      dealType: dealTypeFor(lead),
    },
  });
  if (!response.ok) {
    console.warn("[sova] could not create the case:", response.status);
    return null;
  }
  const data = await response.json();
  return data.caseId as string;
}

// Tool 2: saves every fact the client has given (the ones still unknown are left out).
export async function saveCaseDetails(token: string, caseId: string, lead: LeadState) {
  const body: Record<string, unknown> = {};
  for (const [fact, value] of Object.entries(lead.facts)) {
    if (value !== null) body[fact] = value;
  }
  if (lead.assessment) {
    body.outcome = lead.assessment.outcome;
    body.outcomeReason = lead.assessment.reason;
  }
  const response = await backendFetch("/borrower/cases/" + caseId + "/intake", { method: "PUT", token, body });
  // 409: the broker already reviewed it, so it is locked. Nothing to do.
  if (!response.ok && response.status !== 409) console.warn("[sova] could not save the case details:", response.status);
}

// Runs once per chat run, after the answer. Returns the lead with its caseId.
export async function syncCase(token: string, conversationId: string, before: LeadState, after: LeadState, account: Account) {
  const factsChanged = JSON.stringify(before.facts) !== JSON.stringify(after.facts);
  const assessmentChanged = JSON.stringify(before.assessment) !== JSON.stringify(after.assessment);
  const confirmed = after.facts.transactionType !== null && after.facts.propertyCity !== null;
  const needsCase = after.caseId === null && confirmed;
  if (!factsChanged && !assessmentChanged && !needsCase) return after;

  let lead = after;
  try {
    if (lead.caseId === null && confirmed) {
      const caseId = await createCase(token, conversationId, lead, account);
      if (caseId) lead = { ...lead, caseId };
    }
    if (lead.caseId !== null) await saveCaseDetails(token, lead.caseId, lead);
  } catch (error) {
    console.warn("[sova] case sync failed:", error);
  }
  return lead;
}
