/*
 * The inquiry Sova takes, following Freedom Capital's incoming-call script (lib/sova/script.ts).
 * Shared by the agent (server) and the chat (browser), so it holds only plain data: no zod, no SDK.
 */

export const TRANSACTION_TYPES = ["purchase", "refinance"] as const;
export const PROVINCES = ["BC", "AB", "SK", "MB", "ON", "QC", "NB", "NS", "PE", "NL", "YT", "NT", "NU"] as const;
export const PROPERTY_TYPES = ["detached", "semi_detached", "townhouse", "condo", "multi_unit", "land", "other"] as const;
// How the client arrived at the property's value (the script's four sources).
export const VALUATION_SOURCES = ["tax_assessment", "appraisal", "realtor", "purchase_price", "other"] as const;

export type Province = (typeof PROVINCES)[number];

export type Mortgage = { position: 1 | 2 | 3; balance: number | null; interestRate: number | null; lender: string | null };
export type OtherProperty = { address: string | null; value: number | null; mortgageBalances: number[] };

// What the client has told Sova. Null means not known yet.
export type LeadFacts = {
  situation: string | null;
  referralSource: string | null;
  transactionType: (typeof TRANSACTION_TYPES)[number] | null;
  propertyCity: string | null;
  propertyProvince: Province | null;
  propertyType: (typeof PROPERTY_TYPES)[number] | null;
  propertyValue: number | null;
  valuationSource: (typeof VALUATION_SOURCES)[number] | null;
  // Purchase
  downPayment: number | null;
  hasPurchaseContract: boolean | null;
  subjectRemovalDate: string | null;
  lookingDuration: string | null;
  // Refinance
  mortgages: Mortgage[] | null;
  refinanceReason: string | null;
  paymentsUpToDate: boolean | null;
  // Both
  spokeToBankOrBroker: boolean | null;
  bankFeedback: string | null;
  // When the down payment or equity falls short
  canAddFunds: boolean | null;
  additionalFunds: number | null;
  additionalFundsSource: string | null;
  hasOtherProperties: boolean | null;
  otherProperties: OtherProperty[] | null;
  // Contact, collected once the file can be passed on
  fullName: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
};

export type LeadFact = keyof LeadFacts;

export type Outcome = "specialist" | "conventional" | "shortfall" | "declined";

// The decision, made by code (lib/sova/script.ts), never by the model.
export type Assessment = {
  outcome: Outcome;
  reason: "meets_guidelines" | "bc_conventional" | "other_property_equity" | "location" | "down_payment" | "equity" | "no_options";
  transactionType: "purchase" | "refinance";
  inLendingArea: boolean;
  areaLabel: string | null;
  propertyValue: number;
  // Down payment (purchase) or equity (refinance), counting any additional funds.
  stake: number;
  stakeRatio: number;
  requiredRatio: number;
  requiredStake: number;
  // The facts it was made from, so a change to them calls for a fresh check.
  basis: string;
};

export type Handoff = { route: "specialist" | "conventional"; assignee: string; at: number; sent: false };

// Lines of the script Sova has already said in this chat, so they aren't repeated.
export type Said = "welcome_back" | "intro" | "bank_advice" | "routing" | "shortfall" | "decline";

// skipped: questions the client couldn't or wouldn't answer, so they aren't asked again.
export type LeadState = {
  facts: LeadFacts;
  said: Said[];
  skipped: LeadFact[];
  assessment: Assessment | null;
  handoff: Handoff | null;
  // The request sent to the broker for this conversation, once there's enough to send one.
  // (A case is only made if the broker approves it.) Leads saved before this was renamed have a
  // caseId instead: it is dropped, and the backend hands back the same request for the conversation.
  intakeId: string | null;
};

// What Sova remembers about the client across chats (kept in the browser, per account).
export type ClientMemory = {
  fullName: string | null;
  phone: string | null;
  email: string | null;
  referralSource: string | null;
  inquiries: { chatId: string; at: number; transactionType: string | null; location: string | null; outcome: Outcome | null; handedOff: boolean }[];
};

export const EMPTY_FACTS: LeadFacts = {
  situation: null,
  referralSource: null,
  transactionType: null,
  propertyCity: null,
  propertyProvince: null,
  propertyType: null,
  propertyValue: null,
  valuationSource: null,
  downPayment: null,
  hasPurchaseContract: null,
  subjectRemovalDate: null,
  lookingDuration: null,
  mortgages: null,
  refinanceReason: null,
  paymentsUpToDate: null,
  spokeToBankOrBroker: null,
  bankFeedback: null,
  canAddFunds: null,
  additionalFunds: null,
  additionalFundsSource: null,
  hasOtherProperties: null,
  otherProperties: null,
  fullName: null,
  phone: null,
  email: null,
  notes: null,
};

export const EMPTY_LEAD: LeadState = { facts: EMPTY_FACTS, said: [], skipped: [], assessment: null, handoff: null, intakeId: null };
export const EMPTY_MEMORY: ClientMemory = { fullName: null, phone: null, email: null, referralSource: null, inquiries: [] };

export const FACT_LABELS: Record<Exclude<LeadFact, "notes">, string> = {
  situation: "Situation",
  referralSource: "Heard about us",
  transactionType: "Looking to",
  propertyCity: "City",
  propertyProvince: "Province",
  propertyType: "Property type",
  propertyValue: "Property value",
  valuationSource: "Valued by",
  downPayment: "Down payment",
  hasPurchaseContract: "Purchase contract",
  subjectRemovalDate: "Subject removal",
  lookingDuration: "Looking for",
  mortgages: "Mortgages",
  refinanceReason: "Refinancing to",
  paymentsUpToDate: "Payments up to date",
  spokeToBankOrBroker: "Spoke to a bank/broker",
  bankFeedback: "Their feedback",
  canAddFunds: "Can add funds",
  additionalFunds: "Additional funds",
  additionalFundsSource: "Funds from",
  hasOtherProperties: "Owns other property",
  otherProperties: "Other properties",
  fullName: "Name",
  phone: "Phone",
  email: "Email",
};

const VALUE_LABELS: Record<string, string> = {
  purchase: "Purchase",
  refinance: "Refinance",
  detached: "Detached house",
  semi_detached: "Semi-detached",
  townhouse: "Townhouse",
  condo: "Condo",
  multi_unit: "Multi-unit",
  land: "Land",
  other: "Other",
  tax_assessment: "Tax assessment",
  appraisal: "Appraisal",
  realtor: "Realtor's input",
  purchase_price: "Purchase price",
};

export const money = (value: number) => "$" + Math.round(value).toLocaleString("en-CA");

const ORDINAL = { 1: "1st", 2: "2nd", 3: "3rd" } as const;

export function formatFact(fact: LeadFact, value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return fact === "propertyValue" || fact === "downPayment" || fact === "additionalFunds" ? money(value) : String(value);
  if (fact === "mortgages" && Array.isArray(value)) {
    return (value as Mortgage[])
      .map((m) => [ORDINAL[m.position], m.balance !== null ? money(m.balance) : null, m.interestRate !== null ? m.interestRate + "%" : null, m.lender].filter(Boolean).join(" "))
      .join(" · ");
  }
  if (fact === "otherProperties" && Array.isArray(value)) {
    return (value as OtherProperty[])
      .map((p) => [p.address, p.value !== null ? "worth " + money(p.value) : null, p.mortgageBalances.length ? "owing " + money(p.mortgageBalances.reduce((a, b) => a + b, 0)) : null].filter(Boolean).join(", "))
      .join(" · ");
  }
  return VALUE_LABELS[String(value)] ?? String(value);
}
