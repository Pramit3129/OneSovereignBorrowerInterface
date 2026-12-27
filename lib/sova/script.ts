/*
 * Freedom Capital's incoming-call script, as code. The agent (lib/sova/agent.ts) only collects facts
 * and phrases things; everything that decides the conversation lives here:
 * - LINES: what the script says to say, passed to the model to say word for word
 * - the interview: which question comes next, in the script's order
 * - assess(): the routing rules (lending area, 25% down / 35% equity, BC conventional)
 * - plan(): what Sova must do in this turn
 * Pure functions on plain data, so the chat can use them too (for its progress meter).
 */

import { COMPANY, TEAM } from "./broker";
import { type Assessment, type ClientMemory, EMPTY_FACTS, type Handoff, type LeadFact, type LeadFacts, type LeadState, type Said, money } from "./lead";
import { lendingAreaFor } from "./lending-areas";

const MIN_DOWN_PAYMENT = 0.25;
const MIN_EQUITY = 0.35;
// Outside the lending areas, "our lenders require a minimum of 25% to 50% down".
const MIN_DOWN_OUTSIDE_AREA = 0.5;

export const LINES = {
  greeting: `Thank you for contacting ${COMPANY.name}. How may I help you?`,
  // Not in the script: written by code from what Sova remembers, so it can't misremember.
  welcomeBack: (name: string | null, earlier: { transactionType: string | null; location: string | null } | null) =>
    `Welcome back${name ? ", " + name : ""}. ` +
    (earlier?.transactionType && earlier.location
      ? `Last time we looked at a ${earlier.transactionType} in ${earlier.location}. Let's go over this one.`
      : "Let's go over this inquiry."),
  intro: `We are an equity-based mortgage brokerage that helps clients who have been declined at the banks. We are a national brokerage that specializes in alternative and private financing. How we differ from the banks is that our lenders look at the property first and your down payment or equity, and then your credit score and income. The banks look only at your credit score and income, and then consider the property.`,
  bankAdvice: "I'd suggest visiting your local bank or credit union and asking for a quote. If they are unable to help, we can definitely review your file.",
  ratesAndFees: "I'm unable to provide a quote, but I'll have someone reach out to discuss this once they have reviewed your initial application.",
  routeSpecialist: "One of our mortgage specialists will review the information you've provided and reach out to you to advise on the next steps in the application process.",
  routeConventional: "I can forward your information to our conventional specialist, who works with several banks, and see if they can do a pre-approval.",
  purchaseLocation: "Due to the location of the property, our lenders require a minimum of 25% to 50% down.",
  purchaseEquity: (amount: number) => `Due to our lenders basing your approval on equity, our lenders require a minimum of ${money(amount)} down.`,
  refinanceShortfall: "Due to the current mortgages on title, your new request falls outside our lender's guidelines.",
  refinanceDecline: "We would be happy to help, but unfortunately, due to the current mortgages on file, we are unable to help.",
  // Not in the script, which has no closing line for these two cases; written in its voice.
  purchaseDecline: "We would be happy to help, but unfortunately, with the down payment available, we are unable to help at this time.",
  locationDecline: "We would be happy to help, but unfortunately, due to the location of the property, your request falls outside our lender's guidelines.",
  suggestBank: "I would suggest visiting your local bank and speaking to them to see if they can help.",
  // Said with the contact card, when Sova can't answer or is asked for a person.
  cantAnswer: "That's something one of our team can answer for you directly. You can reach them here.",
  // Not in the script: what became of a request to get updates at another email. A broker has to
  // accept it, so none of these may say the email was changed.
  emailChangeSent:
    "I've sent your request to the broker for review. Emails keep going to your current address until they accept it, and this doesn't change the email you sign in with.",
  emailChangePending:
    "That request is already with the broker for review. Emails keep going to your current address until they accept it, and this doesn't change the email you sign in with.",
  emailUnchanged: "Your emails already go to that address, so there's nothing to change.",
  emailNeedAddress: "Please type the new email address you'd like your updates sent to.",
  emailChangeFailed: "I couldn't send that request just now. Please try again.",
} as const;

export const EMAIL_CHANGE_LINES = {
  sent: LINES.emailChangeSent,
  already_pending: LINES.emailChangePending,
  unchanged: LINES.emailUnchanged,
  need_address: LINES.emailNeedAddress,
  failed: LINES.emailChangeFailed,
};

// ---------- The interview, in the script's order ----------

type Question = { fact: LeadFact; ask: string; options?: string[] };

const YES_NO = ["Yes", "No"];

// The questions that apply to these facts, in order. Branches (purchase or refinance, a contract or
// not) only appear once the answer that opens them is known.
export function interviewQuestions(facts: LeadFacts): Question[] {
  const questions: Question[] = [
    { fact: "situation", ask: "Ask about their situation and how we can help." },
    { fact: "transactionType", ask: "Are you looking to purchase or refinance?", options: ["Purchase", "Refinance"] },
    { fact: "propertyCity", ask: "Where is the property located? Please include the city and province." },
  ];
  if (facts.propertyCity !== null) questions.push({ fact: "propertyProvince", ask: "Which province is the property in?" });

  const refinance = facts.transactionType === "refinance";
  questions.push(
    {
      fact: "propertyType",
      ask: refinance ? "What type of property are you refinancing?" : "What type of property is it?",
      options: ["Detached house", "Townhouse", "Condo", "Multi-unit", "Land"],
    },
    { fact: "propertyValue", ask: refinance ? "What is the property worth?" : "What is the purchase price?" },
  );
  // On a purchase the value is the purchase price (settle records that), so only a refinance is asked.
  if (refinance) {
    questions.push({
      fact: "valuationSource",
      ask: "How did you arrive at the valuation of the property: a tax assessment, an appraisal, or a realtor's input?",
      options: ["Tax assessment", "Appraisal", "Realtor's input"],
    });
  }

  if (facts.transactionType === "purchase") {
    questions.push(
      { fact: "downPayment", ask: "How much do you have for the down payment?" },
      { fact: "hasPurchaseContract", ask: "Do you have a valid purchase and sale contract?", options: YES_NO },
    );
    if (facts.hasPurchaseContract) questions.push({ fact: "subjectRemovalDate", ask: "When are the subject removals?" });
    questions.push({ fact: "lookingDuration", ask: "How long have you been looking?", options: ["Just started", "A few months", "Over 6 months"] });
  } else if (refinance) {
    questions.push(
      { fact: "mortgages", ask: "What mortgages are on the property now? For the 1st (and any 2nd or 3rd): the balance, the interest rate, and which bank holds it." },
      { fact: "refinanceReason", ask: "Why are you looking to refinance?" },
      { fact: "paymentsUpToDate", ask: "Are you up to date with your payments?", options: YES_NO },
    );
  }

  questions.push({ fact: "spokeToBankOrBroker", ask: "Have you spoken to the banks or another mortgage broker?", options: YES_NO });
  if (facts.spokeToBankOrBroker) questions.push({ fact: "bankFeedback", ask: "What was their feedback?" });
  questions.push({ fact: "referralSource", ask: "How did you hear about us?", options: ["Google search", "Referral", "Social media", "Realtor"] });
  return questions;
}

const answered = (facts: LeadFacts, skipped: LeadFact[], fact: LeadFact) => facts[fact] !== null || skipped.includes(fact);

// What routing needs; these can't be skipped.
const REQUIRED: LeadFact[] = ["transactionType", "propertyCity", "propertyProvince", "propertyValue"];

export function remainingQuestions(facts: LeadFacts, skipped: LeadFact[]) {
  return interviewQuestions(facts).filter((question) => !answered(facts, REQUIRED.includes(question.fact) ? [] : skipped, question.fact));
}

// ---------- The routing rules ----------

const basisOf = (facts: LeadFacts) =>
  JSON.stringify([
    facts.transactionType,
    facts.propertyCity,
    facts.propertyProvince,
    facts.propertyValue,
    facts.downPayment,
    facts.mortgages?.map((mortgage) => mortgage.balance),
    facts.canAddFunds,
    facts.additionalFunds,
    facts.hasOtherProperties,
    facts.otherProperties?.map((property) => [property.value, property.mortgageBalances]),
  ]);

const hasEquity = (facts: LeadFacts) =>
  (facts.otherProperties ?? []).some((property) => property.value !== null && property.value - property.mortgageBalances.reduce((a, b) => a + b, 0) > 0);

// The script's decision, or null while a fact it needs is missing.
export function assess(facts: LeadFacts): Assessment | null {
  const { transactionType, propertyCity, propertyProvince, propertyValue } = facts;
  if (!transactionType || !propertyCity || !propertyProvince || !propertyValue) return null;
  const areaLabel = lendingAreaFor(propertyCity, propertyProvince);
  const inLendingArea = areaLabel !== null;
  const extra = facts.canAddFunds ? (facts.additionalFunds ?? 0) : 0;
  const base = { transactionType, inLendingArea, areaLabel, propertyValue, basis: basisOf(facts) };

  if (transactionType === "purchase") {
    if (facts.downPayment === null) return null;
    const stake = facts.downPayment + extra;
    const stakeRatio = stake / propertyValue;
    const requiredRatio = inLendingArea ? MIN_DOWN_PAYMENT : MIN_DOWN_OUTSIDE_AREA;
    const figures = { stake, stakeRatio, requiredRatio, requiredStake: Math.ceil(propertyValue * requiredRatio) };
    if (stakeRatio >= requiredRatio) return { ...base, ...figures, outcome: "specialist", reason: "meets_guidelines" };
    if (inLendingArea && propertyProvince === "BC") return { ...base, ...figures, outcome: "conventional", reason: "bc_conventional" };
    if (facts.hasOtherProperties && hasEquity(facts)) return { ...base, ...figures, outcome: "specialist", reason: "other_property_equity" };
    // Short, with nothing more to try: no more funds (or not enough), and no other property.
    const fundsTried = facts.canAddFunds === false || (facts.canAddFunds === true && facts.additionalFunds !== null);
    if (fundsTried && facts.hasOtherProperties === false) return { ...base, ...figures, outcome: "declined", reason: "no_options" };
    // Only once every other property's value is known: until then its equity can't be judged.
    const propertiesValued = (facts.otherProperties ?? []).length > 0 && facts.otherProperties!.every((property) => property.value !== null);
    if (fundsTried && facts.hasOtherProperties === true && propertiesValued) return { ...base, ...figures, outcome: "declined", reason: "no_options" };
    return { ...base, ...figures, outcome: "shortfall", reason: inLendingArea ? "down_payment" : "location" };
  }

  const balances = facts.mortgages?.filter((mortgage) => mortgage.balance !== null);
  if (!balances || balances.length === 0) return null;
  const owing = balances.reduce((sum, mortgage) => sum + (mortgage.balance ?? 0), 0);
  const stake = propertyValue - owing + extra;
  const figures = { stake, stakeRatio: stake / propertyValue, requiredRatio: MIN_EQUITY, requiredStake: Math.ceil(propertyValue * MIN_EQUITY) };
  if (!inLendingArea) return { ...base, ...figures, outcome: "declined", reason: "location" };
  if (figures.stakeRatio >= MIN_EQUITY) return { ...base, ...figures, outcome: "specialist", reason: "meets_guidelines" };
  const fundsTried = facts.canAddFunds === false || (facts.canAddFunds === true && facts.additionalFunds !== null);
  if (fundsTried) return { ...base, ...figures, outcome: "declined", reason: "equity" };
  return { ...base, ...figures, outcome: "shortfall", reason: "equity" };
}

// Re-run the rules once the interview is done, and whenever a fact they use changes after that.
// Hands the file off once it's routed and the contact details are in.
export function settle(state: LeadState): { state: LeadState; assessed: boolean; handedOff: boolean } {
  const { skipped } = state;
  let next = state;
  // A purchase is valued at its purchase price: nothing to ask.
  if (next.facts.transactionType === "purchase" && next.facts.propertyValue !== null && next.facts.valuationSource === null) {
    next = { ...next, facts: { ...next.facts, valuationSource: "purchase_price" } };
  }
  let assessed = false;
  let handedOff = false;
  const ready = remainingQuestions(next.facts, skipped).length === 0;
  if (ready && (!next.assessment || next.assessment.basis !== basisOf(next.facts))) {
    const assessment = assess(next.facts);
    if (assessment) {
      next = { ...next, assessment };
      assessed = true;
    }
  }
  const outcome = next.assessment?.outcome;
  if ((outcome === "specialist" || outcome === "conventional") && !next.handoff && next.said.includes("routing") && contactMissing(next.facts, skipped).length === 0) {
    const handoff: Handoff = { route: outcome, assignee: TEAM[outcome].assignee, at: Date.now(), sent: false };
    next = { ...next, handoff };
    handedOff = true;
  }
  return { state: next, assessed, handedOff };
}

function contactMissing(facts: LeadFacts, skipped: LeadFact[]): LeadFact[] {
  // A name and at least one way to reach them; the other is asked for but can be declined.
  const missing: LeadFact[] = [];
  if (!facts.fullName) missing.push("fullName");
  if (!facts.phone && !(skipped.includes("phone") && facts.email)) missing.push("phone");
  if (!facts.email && !(skipped.includes("email") && facts.phone)) missing.push("email");
  return missing;
}

// ---------- What Sova does this turn ----------

export type Plan = {
  step: string;
  // Script lines to say word for word, in order, before anything else this turn.
  say: { id: Said; text: string }[];
  // The one thing to ask next, or null. Questions written as questions are asked word for word;
  // instructions ("Collect their contact information…") Sova phrases itself.
  ask: string | null;
  // Quick replies the chat shows under the answer.
  options: string[] | null;
  // Anything else the model needs to know for this step.
  note: string | null;
};

// Questions written as questions are asked word for word; instructions are phrased by the model.
export const isQuestion = (ask: string) => ask.trim().endsWith("?") && !/^(Ask|Take|Collect|Confirm|Explain)\b/.test(ask);

export function plan(
  state: LeadState,
  memory: ClientMemory,
  account: { fullName: string; email: string; phone?: string | null },
): Plan {
  const { facts, said, skipped, assessment, handoff } = state;
  const say: Plan["say"] = [];
  const once = (id: Said, text: string) => {
    if (!said.includes(id)) say.push({ id, text });
  };

  // A returning client is greeted first, from memory (it holds only their other chats).
  if (memory.inquiries.length > 0) {
    const latest = [...memory.inquiries].sort((a, b) => b.at - a.at)[0];
    const name = (memory.fullName ?? account.fullName).trim().split(/\s+/)[0] || null;
    once("welcome_back", LINES.welcomeBack(name, latest));
  }
  // The introduction comes once they've explained what they're after.
  if (facts.situation !== null || facts.transactionType !== null) once("intro", LINES.intro);
  if (facts.spokeToBankOrBroker === false) once("bank_advice", LINES.bankAdvice);

  const remaining = remainingQuestions(facts, skipped);
  if (remaining.length > 0) {
    const next = remaining[0];
    return { step: "interview:" + next.fact, say, ask: next.ask, options: next.options ?? null, note: null };
  }

  if (!assessment) {
    // Only reachable if a required fact was skipped.
    return { step: "missing", say, ask: "Explain that we need this to know whether our lenders can help, and ask for it again.", options: null, note: null };
  }

  if (assessment.outcome === "specialist" || assessment.outcome === "conventional") {
    once("routing", assessment.outcome === "specialist" ? LINES.routeSpecialist : LINES.routeConventional);
    if (handoff) {
      return { step: "handed_off", say, ask: null, options: null, note: "The file is complete. Thank them by name and let them know that's everything for now. Don't say it was sent or submitted." };
    }
    const missing = contactMissing(facts, skipped);
    if (missing.length === 0) {
      return {
        step: "contact:confirm",
        say,
        ask: `Confirm the contact details are right: ${[facts.fullName, facts.phone, facts.email].filter(Boolean).join(", ")}.`,
        options: ["Yes, that's right"],
        note: "Once they confirm, call save_lead_details with those details again.",
      };
    }
    const known = [
      ["name", facts.fullName ?? memory.fullName ?? account.fullName],
      ["email", facts.email ?? memory.email ?? account.email],
      ["phone", facts.phone ?? memory.phone ?? account.phone],
    ].filter(([, value]) => value);
    const confirm = known.length ? ` You already have, from their account or an earlier chat: ${known.map(([key, value]) => `${key} ${value}`).join(", ")}. Confirm those rather than asking again, and save them once confirmed.` : "";
    return {
      step: "contact",
      say,
      ask: `Collect their contact information: ${missing.map((fact) => ({ fullName: "full name", phone: "phone number", email: "email" })[fact as "fullName" | "phone" | "email"]).join(", ")}.${confirm}`,
      options: null,
      note: null,
    };
  }

  if (assessment.outcome === "shortfall") {
    if (assessment.transactionType === "purchase") {
      once("shortfall", assessment.reason === "location" ? LINES.purchaseLocation : LINES.purchaseEquity(assessment.requiredStake));
      if (facts.canAddFunds === null) return { step: "shortfall:funds", say, ask: "Do you have any other means of obtaining additional down payment? Can family and friends help?", options: YES_NO, note: null };
      if (facts.canAddFunds && facts.additionalFunds === null) return { step: "shortfall:amount", say, ask: "How much additional down payment could you put together, and where would it come from?", options: null, note: null };
      if (facts.hasOtherProperties === null) return { step: "shortfall:properties", say, ask: "Do you own any other properties that have equity?", options: YES_NO, note: null };
      return {
        step: "shortfall:property_details",
        say,
        ask: "Take the details of each other property: the address, the 1st/2nd/3rd mortgage balances, and its value.",
        options: null,
        note: null,
      };
    }
    once("shortfall", LINES.refinanceShortfall);
    if (facts.canAddFunds === null) return { step: "shortfall:savings", say, ask: "Do you have any savings that can cover any shortfall?", options: YES_NO, note: null };
    return { step: "shortfall:amount", say, ask: "How much in savings could you put toward it?", options: null, note: null };
  }

  // Declined.
  const reason = assessment.reason === "location" ? LINES.locationDecline : assessment.transactionType === "refinance" ? LINES.refinanceDecline : LINES.purchaseDecline;
  once("decline", facts.spokeToBankOrBroker ? reason : `${reason} ${LINES.suggestBank}`);
  return { step: "declined", say, ask: null, options: null, note: "Be kind and brief. Don't offer other products or promise anything. If they give new information (more funds, another property), save it." };
}

// How far along the interview is, for the chat's header.
export function progress(state: LeadState) {
  const { skipped } = state;
  const questions = interviewQuestions(state.facts);
  const done = questions.filter((question) => answered(state.facts, skipped, question.fact)).length;
  // Before the branch is known, count against a typical interview.
  const total = Math.max(questions.length, 13);
  return { done, total, finished: Boolean(state.handoff) || state.assessment?.outcome === "declined" };
}

/*
 * Plain answers, read by code. When the client's message clearly answers the question Sova just
 * asked (a bare yes or no, one dollar amount, or their situation), it is recorded before the model
 * runs, so a model that forgets to save it can't make Sova ask again. The model can still correct it.
 */
const BOOLEAN_STEPS: Record<string, LeadFact> = {
  "interview:hasPurchaseContract": "hasPurchaseContract",
  "interview:paymentsUpToDate": "paymentsUpToDate",
  "interview:spokeToBankOrBroker": "spokeToBankOrBroker",
  "shortfall:funds": "canAddFunds",
  "shortfall:savings": "canAddFunds",
  "shortfall:properties": "hasOtherProperties",
};
const MONEY_STEPS: Record<string, LeadFact> = {
  "interview:propertyValue": "propertyValue",
  "interview:downPayment": "downPayment",
  "shortfall:amount": "additionalFunds",
};

// "$1.2 million", "360k", "800,000": returns each amount in the text.
export function amountsIn(text: string): number[] {
  const found: number[] = [];
  for (const match of text.matchAll(/(\$)?\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s?(k|thousand|m|mm|mil|million)?\b/gi)) {
    const [, dollar, digits, unit] = match;
    let value = Number(digits.replace(/,/g, ""));
    const scale = unit?.toLowerCase();
    if (scale === "k" || scale === "thousand") value *= 1_000;
    else if (scale) value *= 1_000_000;
    // Without a $ or a unit, only a number that looks like money counts (not "2 months").
    if (dollar || scale || value >= 1_000) found.push(Math.round(value));
  }
  return [...new Set(found)];
}

// The facts the question at this step asks for: the only ones the client can decline there.
export function factsAskedAt(step: string): LeadFact[] {
  if (step.startsWith("interview:")) return [step.slice("interview:".length) as LeadFact];
  if (step.startsWith("contact")) return ["fullName", "phone", "email"];
  const shortfall: Record<string, LeadFact[]> = {
    "shortfall:funds": ["canAddFunds"],
    "shortfall:savings": ["canAddFunds"],
    "shortfall:amount": ["additionalFunds", "additionalFundsSource"],
    "shortfall:properties": ["hasOtherProperties"],
    "shortfall:property_details": ["otherProperties"],
  };
  return shortfall[step] ?? [];
}

// Removes a sentence from a reply, however its quotes and spaces were typed.
export function without(reply: string, sentence: string) {
  const pattern = sentence
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/'/g, "['\u2019]")
    .replace(/\s+/g, "\\s+");
  return reply.replace(new RegExp(pattern, "gi"), "");
}

// Every scripted interview question, to spot one the model repeats instead of the planned one.
export const SCRIPTED_QUESTIONS: string[] = [
  ...new Set(
    [
      { transactionType: "purchase" as const, propertyCity: "x", hasPurchaseContract: true, spokeToBankOrBroker: true },
      { transactionType: "refinance" as const, propertyCity: "x", spokeToBankOrBroker: true },
    ].flatMap((facts) => interviewQuestions({ ...EMPTY_FACTS, ...facts }).map((question) => question.ask)),
  ),
].filter(isQuestion);

// Someone at the brokerage, as a client names them. "my broker" is their own, so it isn't here.
const PERSON = "(?:(?:a|an|the|your|one of your|one of the) )?(?:(?:real|actual|live|mortgage) )*(?:person|human|someone|somebody|broker|agent|specialist|advisor|adviser|representative|rep|team)s?\\b";
const REACH = "(?:talk (?:to|with)|speak (?:to|with)|chat with|contact|call|phone|email|reach|meet with|get in touch with|connect with)";
const CONTACT_DETAIL = "(?:phone number|phone|number|email address|email|contact details|contact info|contact information)\\b";
const ASKING = "(?:(?:can|could|may) (?:i|we)|(?:i|we) (?:want|need|wish) to|(?:i|we) wanna|(?:i|we)(?:'d| would) (?:like|love) to|let me|how (?:do|can|could) (?:i|we)|is there (?:a|any) way to)";

// Each is matched against one sentence, in lower case. Past tense ("I spoke to a broker") matches none.
const PERSON_REQUESTS = [
  // "Can I talk to a real person?"
  new RegExp(`\\b${ASKING} (?:please )?${REACH} ${PERSON}`),
  // "Contact a human", "Please connect me with a broker"
  new RegExp(`^(?:please )?(?:${REACH}|connect me (?:to|with)|put me through to|transfer me to|get me) ${PERSON}`),
  // "Can you connect me with a broker?"
  new RegExp(`\\b(?:can|could|will|would) you (?:please )?(?:connect me (?:to|with)|put me through to|transfer me to) ${PERSON}`),
  // "How can I contact you?", but not "Can I email you my documents?": "you" must end the sentence
  /\b(?:(?:can|could|may) i|how (?:do|can|could) i) (?:call|phone|email|contact|reach|talk to|talk with|speak to|speak with|chat with) you$/,
  // "I need a human". Only these nouns: "I need a mortgage broker" is their situation.
  /\b(?:i|we) (?:need|want) (?:a )?(?:(?:real|live|actual) )?(?:person|human)\b/,
  // "Is there a number I can call?"
  /\bis there a (?:phone )?number(?: (?:i|we) can (?:call|reach)\b|$)/,
  // "What's your phone number?", "Can I get your email?"
  new RegExp(`\\b(?:what's|what is) your ${CONTACT_DETAIL}`),
  new RegExp(`\\b(?:(?:can|could|may) (?:i|we) (?:get|have)|do you have) (?:a|your) ${CONTACT_DETAIL}`),
  // "Call me", "Can someone call me?" but not "the bank said they'd call me"
  /^(?:please )?(?:call me|give me a call)(?: (?:back|please|now|at|on|tomorrow|today|later|after|when|asap)\b.*)?$/,
  /^please (?:call me|give me a call)\b/,
  /\b(?:can|could|will|would) (?:you|someone|somebody|a broker|a person) (?:please )?(?:call|phone|email|contact) me\b/,
  // "A real person, please"
  /^(?:a )?(?:real |live )?(?:person|human),? please$/,
];

// True only when the client is asking to reach someone now, not when they mention a broker.
export function asksForPerson(text: string) {
  const sentences = text.toLowerCase().replace(/\u2019/g, "'").split(/[.!?;\n]+/);
  for (const sentence of sentences) {
    const clean = sentence.replace(/\s+/g, " ").trim();
    if (PERSON_REQUESTS.some((pattern) => pattern.test(clean))) return true;
  }
  return false;
}

// The whole email addresses in the text, in lower case. Splitting into words first means an address
// is never found inside a longer one.
export function emailsIn(text: string) {
  const found: string[] = [];
  for (const word of text.toLowerCase().split(/[\s<>()[\]{},;:"\u201c\u201d`]+/)) {
    // Punctuation around an address belongs to the sentence.
    const clean = word.replace(/^['\u2018*]+|[.!?'\u2019*]+$/g, "");
    if (/^[^@]+@[^@]+\.[^@]+$/.test(clean)) found.push(clean);
  }
  return found;
}

// Stands in for an address while matching, so its dots don't split the sentence.
const ADDRESS = "emailaddress";
const EMAIL_WORD = "e-?mail(?: address| id)?";
// Where the client wants their emails instead: an address, or another one they haven't typed yet.
const NEW_PLACE = `(?:${ADDRESS}\\b|(?:(?:a|an|my) )?(?:different|another|new|other) ${EMAIL_WORD}\\b|somewhere else\\b|elsewhere\\b)`;
// What we send them. Documents aren't here: "send the documents to my broker" is something else.
const OUR_MAIL = "(?:(?:all|the|my|these|those|your|of|future|new) )*(?:updates?|e-?mails?|notifications?|messages|changes|everything|mail|it|them)";

// Each is matched against one sentence, in lower case. "My email is a@b.com" matches none.
const EMAIL_CHANGE_REQUESTS = [
  // "Change my email", "update my notification email address"
  new RegExp(`\\b(?:change|update|switch|replace|edit) (?:my|the) (?:(?:notification|contact|current) )?${EMAIL_WORD}\\b`),
  // "Change where you send my updates"
  /\bchange where (?:you|the broker) (?:send|e-?mail)/,
  // "Send my updates to x@y.com", "I want my emails to go to a different address"
  new RegExp(`\\b(?:send|forward|e-?mail) (?:me )?${OUR_MAIL} (?:(?:to|on|at) )?${NEW_PLACE}`),
  new RegExp(`\\b(?:updates|e-?mails|notifications)(?: to)? (?:go|be sent|sent) (?:to |on |at )?(?:${NEW_PLACE}|(?:a )?(?:different|another|new) address\\b)`),
  // "I want to get all the updates on a different email"
  new RegExp(`\\b(?:get|receive|have|want) ${OUR_MAIL} (?:(?:to|on|at|in) )?${NEW_PLACE}`),
  // "Email me at b@y.com instead", "use b@y.com instead"
  new RegExp(`\\b(?:e-?mail me (?:at|on)|send (?:it|them) to|use) ${NEW_PLACE}.*\\binstead\\b`),
  // "Can you use another email?"
  new RegExp(`\\buse (?:a |my )?(?:different|another|new) ${EMAIL_WORD}\\b`),
  // "My new email is b@y.com", "my email has changed"
  new RegExp(`\\bmy new ${EMAIL_WORD} is\\b`),
  new RegExp(`\\bmy ${EMAIL_WORD} (?:has )?changed\\b`),
];

// True when the client wants their updates at another email address.
export function asksForEmailChange(text: string) {
  let plain = text.toLowerCase().replace(/\u2019/g, "'");
  for (const email of emailsIn(plain)) plain = plain.replace(email, ADDRESS);
  for (const sentence of plain.split(/[.!?;\n]+/)) {
    const clean = sentence.replace(/\s+/g, " ").trim();
    if (EMAIL_CHANGE_REQUESTS.some((pattern) => pattern.test(clean))) return true;
  }
  return false;
}

// Every number in the text, however it was written: "650k", "650,000" and plain "5.2".
function numbersIn(text: string) {
  const numbers = amountsIn(text);
  for (const match of text.matchAll(/\d[\d,]*(\.\d+)?/g)) numbers.push(Number(match[0].replace(/,/g, "")));
  return numbers;
}

// A $ amount or a percentage in the reply that none of the allowed texts holds.
export function madeUpFigure(reply: string, allowed: string[]) {
  const known = new Set<number>();
  for (const text of allowed) {
    for (const number of numbersIn(text)) known.add(number);
  }
  // Only figures marked as money or percent: a year or a phone number isn't a claim.
  const figures: number[] = [];
  for (const match of reply.matchAll(/\$\s?\d[\d,]*(\.\d+)?(\s?(k|thousand|m|mm|mil|million)\b)?/gi)) figures.push(...amountsIn(match[0]));
  for (const match of reply.matchAll(/(\d+(\.\d+)?)\s?(%|percent\b|per cent\b)/gi)) figures.push(Number(match[1]));
  return figures.some((figure) => !known.has(figure));
}

export function plainAnswer(step: string, text: string): Partial<LeadFacts> | null {
  const reply = text.trim();
  const boolean = BOOLEAN_STEPS[step];
  // An explicit yes or no word first ("No, family can't help"), or a bare "not yet". A reply that
  // merely starts like an answer ("We have 360k…") is left to the model.
  const bare = reply.toLowerCase().replace(/[.!]/g, "").replace(/\s+/g, " ").trim();
  if (boolean && !/\b(but|except|however|although|though|unless|maybe|not sure|depends)\b/.test(bare)) {
    const yes = /^((yes|yeah|yep|yup)\b.*|correct|of course|definitely|sure)$/;
    const no = /^((no|nope|nah)\b.*|not yet|not really|none)$/;
    if (yes.test(bare)) return { [boolean]: true };
    if (no.test(bare)) return { [boolean]: false };
  }
  const amount = MONEY_STEPS[step];
  // A range or a guess ("800-900k", "maybe 150k", "150 or 200k") is left to the model.
  if (amount && !/\d\s*(-|–|to|or)\s*\$?\d|\b(maybe|not sure|depends|between)\b/i.test(reply)) {
    const amounts = amountsIn(reply);
    if (amounts.length === 1) return { [amount]: amounts[0] };
  }
  // A request for a person, or for updates at another email, isn't their situation.
  if (step === "interview:situation" && !asksForPerson(reply) && !asksForEmailChange(reply) && reply.split(/\s+/).length >= 3) return { situation: reply.slice(0, 500) };
  return null;
}
