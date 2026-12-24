"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { setSignedOut } from "@/lib/auth";
import {
  type CodeState,
  type ConsentState,
  type ConsentStatement,
  consentPdfHref,
  loadConsent,
  nameMatchesAccount,
  sendConsentCode,
  type SignatureMethod,
  type SignedConsent,
  shortFingerprint,
  signConsent,
} from "@/lib/consent";
import { DocumentError } from "@/lib/documents";

import { StateIcon } from "../state-icon";
import { CaseGate, CaseSkeleton, type CaseView, MessageCard } from "./case-gate";
import { SignaturePad, type SignaturePadHandle } from "./signature-pad";

/*
 * The consent page. The borrower ticks each statement, types their name and signs; the server
 * checks all of it again, makes the signed PDF and keeps a record that can be checked later. The
 * wording comes from the server, so what is shown here is always what the record says was shown.
 */

export function ConsentView({ caseId }: { caseId: string }) {
  return <CaseGate caseId={caseId}>{(view) => <ConsentLoader caseId={caseId} view={view} />}</CaseGate>;
}

function ConsentLoader({ caseId, view }: { caseId: string; view: CaseView }) {
  const [state, setState] = useState<ConsentState | null>(null);
  const [error, setError] = useState<DocumentError | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    loadConsent(caseId)
      .then((next) => {
        if (cancelled) return;
        setState(next);
        setError(null);
      })
      .catch((failure) => {
        if (!(failure instanceof DocumentError)) throw failure;
        if (cancelled) return;
        if (failure.status === 401) setSignedOut();
        else setError(failure);
      });
    return () => {
      cancelled = true;
    };
  }, [caseId, attempt]);

  const reload = useCallback(() => setAttempt((current) => current + 1), []);
  const { reload: reloadCase } = view;
  const signed = useCallback(
    (result: SignedConsent) => {
      // Signing used the code, so a reload must not offer it again.
      setState((current) => (current ? { ...current, signed: result, code: null } : current));
      // The documents page and the top bar read the case's consent too.
      reloadCase();
    },
    [reloadCase],
  );

  if (error && !state) {
    return (
      <MessageCard title="We couldn't load the consent form" text={error.message}>
        <button type="button" onClick={reload} className="btn btn-primary">
          Try again
        </button>
      </MessageCard>
    );
  }
  if (!state) return <CaseSkeleton />;

  const documentsHref = "/cases/" + encodeURIComponent(caseId) + "/documents";
  if (state.signed) return <SignedReceipt caseId={caseId} caseName={state.caseName} signed={state.signed} documentsHref={documentsHref} />;
  if (state.uploaded) {
    return (
      <div className="rise-in mx-auto flex max-w-xl flex-col gap-6">
        <PageTitle caseName={state.caseName} />
        <section className="card pop-in flex flex-col items-start gap-4 p-5">
          <div className="flex w-full items-center gap-3">
            <span aria-hidden="true" className="flex shrink-0">
              <StateIcon state="done" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold">Consent received</h2>
              <p className="truncate text-[13px] text-[var(--color-muted)]">{state.uploaded.filename}</p>
            </div>
          </div>
          <Link href={documentsHref} className="btn btn-primary btn-lg">
            Continue to your documents
          </Link>
        </section>
      </div>
    );
  }
  return <SignForm key={state.form.sha256} caseId={caseId} state={state} onSigned={signed} onOutdated={reload} />;
}

function PageTitle({ caseName }: { caseName: string }) {
  return (
    <div>
      <p className="text-[13px] font-medium text-[var(--color-muted)]">{caseName}</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em]">Your consent</h1>
    </div>
  );
}

type Problem = "statements" | "name" | "signature" | "electronic" | "code";

// Server answers about the code, shown under the code field rather than at the bottom.
const CODE_ERRORS = new Set(["code_required", "code_expired", "code_wrong", "code_locked"]);
// After these the code can no longer be used, so the page asks for a new one.
const DEAD_CODE_ERRORS = new Set(["code_required", "code_expired", "code_locked"]);

// Seconds until a moment, counting down once a second; 0 once it has passed.
function useSecondsUntil(iso: string | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!iso) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [iso]);
  if (!iso) return 0;
  return Math.max(0, Math.ceil((Date.parse(iso) - now) / 1000));
}

// "12:55 p.m.": it ends in a full stop of its own, so no sentence ends with it.
function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" });
}

function SignForm({
  caseId,
  state,
  onSigned,
  onOutdated,
}: {
  caseId: string;
  state: ConsentState;
  onSigned: (signed: SignedConsent) => void;
  onOutdated: () => void;
}) {
  const { form, accountName, accountEmail } = state;
  const [ticked, setTicked] = useState<Set<string>>(() => new Set());
  const [codeState, setCodeState] = useState<CodeState | null>(state.code);
  const [codeDead, setCodeDead] = useState(false);
  const [code, setCode] = useState("");
  const [sendingCode, setSendingCode] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const resendIn = useSecondsUntil(codeState?.resendAt ?? null);
  const [name, setName] = useState("");
  const [method, setMethod] = useState<SignatureMethod>("DRAWN");
  const [signatureReady, setSignatureReady] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pad = useRef<SignaturePadHandle>(null);
  const firstStatement = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const electronicBox = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const nameId = useId();
  const codeId = useId();

  const unticked = form.statements.filter((statement) => !ticked.has(statement.id));
  const problems: Problem[] = [];
  if (unticked.length > 0) problems.push("statements");
  if (!nameMatchesAccount(name, accountName)) problems.push("name");
  if (!signatureReady) problems.push("signature");
  if (!ticked.has(form.electronicSignature.id)) problems.push("electronic");
  if (!codeState || codeDead || !/^\d{6}$/.test(code)) problems.push("code");
  const shows = (problem: Problem) => attempted && problems.includes(problem);

  // Leaving the page would lose the signature, so the browser asks first.
  const started = ticked.size > 0 || name.length > 0 || signatureReady;
  useEffect(() => {
    if (!started || submitting) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [started, submitting]);

  function toggle(id: string, checked: boolean) {
    setTicked((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function focusProblem(problem: Problem) {
    if (problem === "statements") {
      const first = form.statements.find((statement) => !ticked.has(statement.id));
      const box = first ? document.getElementById("consent-" + first.id) : firstStatement.current;
      box?.scrollIntoView({ block: "center", behavior: "smooth" });
      box?.focus({ preventScroll: true });
    } else if (problem === "name") {
      nameInput.current?.focus();
    } else if (problem === "signature") {
      pad.current?.focus();
    } else if (problem === "electronic") {
      electronicBox.current?.focus();
    } else {
      codeInput.current?.focus();
    }
  }

  async function emailCode() {
    if (sendingCode) return;
    setSendingCode(true);
    setCodeError(null);
    try {
      const sent = await sendConsentCode(caseId);
      setCodeState(sent);
      setCodeDead(false);
      setCode("");
      codeInput.current?.focus();
    } catch (failure) {
      if (!(failure instanceof DocumentError)) throw failure;
      if (failure.status === 401) {
        setSignedOut();
        return;
      }
      setCodeError(failure.message);
      if (failure.code === "consent_already_signed") onOutdated();
    } finally {
      setSendingCode(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setAttempted(true);
    setError(null);
    setCodeError(null);
    if (problems.length > 0) {
      focusProblem(problems[0]);
      return;
    }
    const signature = await pad.current?.toPng();
    if (!signature) {
      setSignatureReady(false);
      focusProblem("signature");
      return;
    }

    setSubmitting(true);
    try {
      const result = await signConsent(caseId, form, {
        accepted: [...form.statements.map((statement) => statement.id), form.electronicSignature.id].filter((id) => ticked.has(id)),
        signerName: name.trim(),
        signatureMethod: method,
        signature,
        code,
      });
      onSigned(result);
    } catch (failure) {
      if (!(failure instanceof DocumentError)) throw failure;
      if (failure.status === 401) {
        setSignedOut();
        return;
      }
      if (CODE_ERRORS.has(failure.code)) {
        setCodeError(failure.message);
        if (DEAD_CODE_ERRORS.has(failure.code)) setCodeDead(true);
        codeInput.current?.focus();
        return;
      }
      setError(failure.message);
      // A newer form or a signature made elsewhere: show what the server has now.
      if (failure.code === "form_outdated" || failure.code === "consent_already_signed") onOutdated();
    } finally {
      setSubmitting(false);
    }
  }

  const statementsError = "Tick each statement to agree to it.";
  const nameError = name.trim() ? "This must match the name on your account: " + accountName + "." : "Type your full name.";
  const signatureError = method === "DRAWN" ? "Draw your signature in the box." : "Type your full name to sign with it.";
  const electronicError = "Tick this box to sign electronically.";
  const codeProblem = !codeState || codeDead ? "Email yourself a code first." : "Enter the 6-digit code from the email.";
  const codeMessage = codeError ?? (shows("code") ? codeProblem : null);
  const sendLabel = sendingCode
    ? "Sending…"
    : !codeState
      ? "Email me a code"
      : resendIn > 0
        ? `Send again in ${resendIn}s`
        : "Send a new code";

  return (
    <form onSubmit={submit} noValidate className="rise-in mx-auto flex max-w-xl flex-col gap-10">
      <div>
        <PageTitle caseName={state.caseName} />
        <p className="mt-2 text-[15px] leading-6 text-[var(--color-muted)]">{form.intro}</p>
      </div>

      <fieldset
        className="flex flex-col gap-3"
        aria-labelledby="statements-title"
        aria-describedby={shows("statements") ? "statements-error" : undefined}
      >
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="statements-title" className="text-base font-semibold">
            What you are agreeing to
          </h2>
          <span className="shrink-0 text-[13px] text-[var(--color-muted)] tabular-nums" aria-live="polite">
            {form.statements.length - unticked.length} of {form.statements.length} ticked
          </span>
        </div>
        <div className="card">
          {form.statements.map((statement, index) => (
            <StatementRow
              key={statement.id}
              ref={index === 0 ? firstStatement : undefined}
              statement={statement}
              checked={ticked.has(statement.id)}
              invalid={shows("statements") && !ticked.has(statement.id)}
              disabled={submitting}
              onChange={(checked) => toggle(statement.id, checked)}
            />
          ))}
        </div>
        {shows("statements") && <FieldError id="statements-error" message={statementsError} />}
        <ul className="mt-1 flex flex-col gap-2 text-[13px] leading-5 text-[var(--color-muted)]">
          {form.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </fieldset>

      <section aria-labelledby="sign-title" className="flex flex-col gap-5">
        <h2 id="sign-title" className="text-base font-semibold">
          Sign
        </h2>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={nameId} className="text-sm font-medium">
            Full name
          </label>
          <input
            ref={nameInput}
            id={nameId}
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="name"
            spellCheck={false}
            disabled={submitting}
            aria-invalid={shows("name") || undefined}
            aria-describedby={nameId + "-hint"}
            className="input"
          />
          {shows("name") ? (
            <FieldError id={nameId + "-hint"} message={nameError} />
          ) : (
            <p id={nameId + "-hint"} className="text-[13px] text-[var(--color-muted)]">
              As on your account: {accountName}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <SignaturePad
            ref={pad}
            name={name}
            method={method}
            onMethodChange={setMethod}
            onReadyChange={setSignatureReady}
            disabled={submitting}
            invalid={shows("signature")}
            describedBy="signature-hint"
          />
          {shows("signature") ? (
            <FieldError id="signature-hint" message={signatureError} />
          ) : (
            <p id="signature-hint" className="text-[13px] text-[var(--color-muted)]">
              {method === "DRAWN" ? "Use your mouse, finger or a stylus. Can't draw? Choose Type." : "Your typed name, in this style, is your signature."}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="card">
            <StatementRow
              ref={electronicBox}
              statement={form.electronicSignature}
              checked={ticked.has(form.electronicSignature.id)}
              invalid={shows("electronic")}
              disabled={submitting}
              onChange={(checked) => toggle(form.electronicSignature.id, checked)}
            />
          </div>
          {shows("electronic") && <FieldError id="electronic-error" message={electronicError} />}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={codeId} className="text-sm font-medium">
            Code from your email
          </label>
          <p id={codeId + "-about"} className="text-[13px] leading-5 text-[var(--color-muted)]">
            We email a 6-digit code to {accountEmail}. Entering it shows this signature is yours.
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <input
              ref={codeInput}
              id={codeId}
              value={code}
              onChange={(event) => {
                setCode(event.target.value.replace(/\D/g, "").slice(0, 6));
                setCodeError(null);
              }}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="000000"
              disabled={submitting || !codeState || codeDead}
              aria-invalid={Boolean(codeMessage) || undefined}
              aria-describedby={codeId + "-about " + codeId + "-hint"}
              className="input code-input"
            />
            <button
              type="button"
              onClick={emailCode}
              disabled={submitting || sendingCode || resendIn > 0}
              className={codeState && !codeDead ? "btn btn-secondary" : "btn btn-primary"}
            >
              {sendLabel}
            </button>
          </div>
          {codeMessage ? (
            <FieldError id={codeId + "-hint"} message={codeMessage} />
          ) : (
            <p id={codeId + "-hint"} className="text-[13px] text-[var(--color-muted)]" aria-live="polite">
              {codeState ? `Sent at ${formatTime(codeState.sentAt)} and good for 10 minutes. Check spam if you don't see it.` : ""}
            </p>
          )}
        </div>

        {error && (
          <p role="alert" className="rounded-[10px] bg-[rgba(224,83,61,0.08)] px-4 py-3 text-sm text-[#c4321e]">
            {error}
          </p>
        )}

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13px] text-[var(--color-muted)]">We will email you a signed copy as a PDF.</p>
          <button type="submit" disabled={submitting} className="btn btn-primary btn-lg">
            {submitting ? "Signing…" : "Sign consent"}
          </button>
        </div>
      </section>
    </form>
  );
}

function StatementRow({
  ref,
  statement,
  checked,
  invalid,
  disabled,
  onChange,
}: {
  ref?: React.Ref<HTMLInputElement>;
  statement: ConsentStatement;
  checked: boolean;
  invalid: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const titleId = "consent-" + statement.id + "-title";
  const textId = "consent-" + statement.id + "-text";
  return (
    <label className="consent-row">
      <input
        ref={ref}
        id={"consent-" + statement.id}
        type="checkbox"
        className="checkbox mt-[3px]"
        checked={checked}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        aria-labelledby={titleId}
        aria-describedby={textId}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="min-w-0">
        <span id={titleId} className="block text-[15px] font-medium">
          {statement.title}
        </span>
        <span id={textId} className="mt-1 block text-sm leading-[22px] text-[var(--color-ink-2)]">
          {statement.text}
        </span>
      </span>
    </label>
  );
}

function FieldError({ id, message }: { id: string; message: string }) {
  return (
    <p id={id} role="alert" className="text-[13px] text-[#c4321e]">
      {message}
    </p>
  );
}

// Canadian English ends the time in "p.m.", so the sentence using it has no full stop of its own.
function formatSignedAt(signedAt: string) {
  return new Date(signedAt).toLocaleString("en-CA", { dateStyle: "long", timeStyle: "short" });
}

function SignedReceipt({
  caseId,
  caseName,
  signed,
  documentsHref,
}: {
  caseId: string;
  caseName: string;
  signed: SignedConsent;
  documentsHref: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Focus moves to the result, so a screen reader hears that signing worked.
  useEffect(() => heading.current?.focus(), []);

  return (
    <div className="rise-in mx-auto flex max-w-xl flex-col gap-6">
      <PageTitle caseName={caseName} />
      <section className="card pop-in flex flex-col gap-5 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className="mt-1 flex shrink-0">
            <StateIcon state="done" />
          </span>
          <div className="min-w-0">
            <h2 ref={heading} tabIndex={-1} className="text-base font-semibold outline-none">
              Consent signed
            </h2>
            <p className="text-[15px] leading-6 text-[var(--color-muted)]">
              Signed by {signed.signerName} on {formatSignedAt(signed.signedAt)}
            </p>
          </div>
        </div>

        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 border-t border-[var(--color-line)] pt-4 text-[13px]">
          <dt className="text-[var(--color-muted)]">Consent ID</dt>
          <dd className="truncate font-mono text-[12.5px]" title={signed.consentId}>
            {signed.consentId}
          </dd>
          <dt className="text-[var(--color-muted)]">Fingerprint</dt>
          <dd className="truncate font-mono text-[12.5px]" title={signed.recordSha256}>
            {shortFingerprint(signed.recordSha256)}
          </dd>
          <dt className="text-[var(--color-muted)]">Form version</dt>
          <dd>{signed.formVersion}</dd>
          <dt className="text-[var(--color-muted)]">Your copy</dt>
          <dd className="truncate" title={signed.copy?.sentTo}>
            {signed.copy ? "Emailed to " + signed.copy.sentTo : "Not emailed. Download it below."}
          </dd>
        </dl>
        <p className="text-[13px] leading-5 text-[var(--color-muted)]">
          Keep your copy. Its fingerprint matches the record we keep, so either side can show this consent was signed and not changed.
        </p>

        <div className="flex flex-wrap gap-2">
          <Link href={documentsHref} className="btn btn-primary btn-lg">
            Continue to your documents
          </Link>
          <a href={consentPdfHref(caseId)} target="_blank" rel="noreferrer" className="btn btn-secondary btn-lg">
            Download your copy
          </a>
        </div>
      </section>
    </div>
  );
}
