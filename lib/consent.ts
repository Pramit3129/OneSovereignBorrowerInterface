/*
 * The consent form and its signature, as the browser sees them. The wording comes from the server,
 * which keeps every version: the page sends back the version and fingerprint it showed, so a
 * signature can only land on the exact text the borrower read.
 */

import { type CaseDocument, requestJson } from "./documents";

export type ConsentStatement = { id: string; title: string; text: string };

export type ConsentForm = {
  version: string;
  title: string;
  intro: string;
  statements: ConsentStatement[];
  electronicSignature: ConsentStatement;
  notes: string[];
  sha256: string;
};

export type SignatureMethod = "DRAWN" | "TYPED";

export type SignedConsent = {
  consentId: string;
  formVersion: string;
  signerName: string;
  signatureMethod: SignatureMethod;
  signedAt: string;
  timeZone: string | null;
  recordSha256: string;
  // The last email of the signed PDF to the borrower, or null if it could not be sent.
  copy: { sentTo: string; sentAt: string } | null;
};

// A code emailed to the account, to enter when signing.
export type CodeState = { sentTo: string; sentAt: string; expiresAt: string; resendAt: string };

export type ConsentState = {
  caseId: string;
  caseName: string;
  form: ConsentForm;
  // The name on the account, which the typed name must match.
  accountName: string;
  // The email the borrower signs in with.
  accountEmail: string;
  // Where the code is sent: their notification email, which may differ from the sign-in one.
  codeEmail: string;
  // A code already emailed that still works.
  code: CodeState | null;
  signed: SignedConsent | null;
  // A consent uploaded as a file before the page could be signed.
  uploaded: CaseDocument | null;
};

export type SignInput = {
  accepted: string[];
  signerName: string;
  signatureMethod: SignatureMethod;
  // PNG data URL.
  signature: string;
  // The six digits from the email.
  code: string;
};

function consentPath(caseId: string) {
  return "/api/cases/" + encodeURIComponent(caseId) + "/consent";
}

export function consentPdfHref(caseId: string) {
  return consentPath(caseId) + "/pdf";
}

export function loadConsent(caseId: string): Promise<ConsentState> {
  return requestJson(consentPath(caseId));
}

export function sendConsentCode(caseId: string): Promise<CodeState> {
  return requestJson(consentPath(caseId) + "/code", { method: "POST" });
}

export function signConsent(caseId: string, form: ConsentForm, input: SignInput): Promise<SignedConsent> {
  let timeZone: string | undefined;
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    timeZone = undefined;
  }
  return requestJson(consentPath(caseId), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...input, formVersion: form.version, formSha256: form.sha256, timeZone }),
  });
}

// Lower case words without accents or punctuation, as the server compares them.
function nameWords(name: string) {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’.]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

// Starts with the account's first name and ends with its last name; a middle name may sit between.
// The account name is "First Last", so its first word and last word are compared.
export function nameMatchesAccount(typed: string, accountName: string) {
  const words = nameWords(typed);
  const account = nameWords(accountName);
  if (account.length < 2 || words.length < 2) return false;
  return words[0] === account[0] && words[words.length - 1] === account[account.length - 1];
}

// "3f9a 1c0b 77de 02aa": the start of a fingerprint, in groups that are easy to read out.
export function shortFingerprint(sha256: string) {
  return (sha256.slice(0, 16).match(/.{4}/g) ?? []).join(" ");
}
