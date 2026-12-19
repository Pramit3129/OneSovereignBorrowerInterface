"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import {
  AuthError,
  type PendingUser,
  commitRegistration,
  commitSignIn,
  isEmail,
  passwordStrength,
  signInDemo,
  verifyRegistration,
  verifySignIn,
} from "@/lib/mock-auth";

import { useToast } from "../toast-provider";
import { type FormStatus, useAuthShell } from "./auth-shell";

type FieldName = "name" | "email" | "password";
type Errors = Partial<Record<FieldName | "form", string>>;

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/*
 * A form's status, shared with the shell (which shakes the card at an error and turns the lights on
 * in the houses when you get in). Typing again after an error takes the card out of its error state.
 */
function useFormStatus() {
  const { report: tell } = useAuthShell();
  const [status, setStatus] = useState<FormStatus>("idle");

  // Next keeps a page you leave alive, hidden; coming back must find the form unlocked.
  useEffect(() => () => setStatus("idle"), []);

  function report(next: FormStatus) {
    setStatus(next);
    tell(next);
  }

  function onInput() {
    if (status === "error") report("idle");
  }

  return { status, report, onInput };
}

// ---------- Sign in ----------

export function SignInForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const { status, report, onInput } = useFormStatus();
  const [demo, setDemo] = useState(false);
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const locked = status === "busy" || status === "success";

  // Next keeps a page you leave alive, hidden, for when you come back. Coming back after signing
  // out must not show "Welcome back" on a locked form, so the form starts over once it's hidden.
  useEffect(
    () => () => {
      setDemo(false);
      setErrors({});
      setPassword("");
    },
    [],
  );

  async function finish(user: PendingUser) {
    report("success");
    await wait(750);
    commitSignIn(user);
    router.replace("/");
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    const next: Errors = {};
    if (!isEmail(email)) next.email = email.trim() ? "That doesn't look like an email address." : "Enter your email.";
    if (!password) next.password = "Enter your password.";
    setErrors(next);
    if (next.email || next.password) {
      report("error");
      (next.email ? emailInput : passwordInput).current?.focus();
      return;
    }

    report("busy");
    try {
      await finish(await verifySignIn({ email, password }));
    } catch (error) {
      if (!(error instanceof AuthError)) throw error;
      setErrors({ [error.field]: error.message });
      report("error");
      if (error.field === "email") emailInput.current?.focus();
      if (error.field === "password") {
        passwordInput.current?.focus();
        passwordInput.current?.select();
      }
    }
  }

  async function handleDemo() {
    if (locked) return;
    setDemo(true);
    setErrors({});
    report("busy");
    await finish(await signInDemo());
  }

  return (
    <div className="stagger">
      <h1 className="auth-title" style={{ "--i": 0 } as React.CSSProperties}>
        Welcome back
      </h1>
      <p className="mt-2.5 text-[15px] leading-6 text-[var(--color-muted)]" style={{ "--i": 1 } as React.CSSProperties}>
        Sign in to continue to OneSovereign.
      </p>

      <form onSubmit={handleSubmit} noValidate className="mt-7 flex flex-col gap-4" style={{ "--i": 2 } as React.CSSProperties}>
        <TextField
          ref={emailInput}
          label="Email"
          type="email"
          value={email}
          onChange={(value) => {
            setEmail(value);
            if (errors.email) setErrors({});
          }}
          autoComplete="email"
          placeholder="you@example.com"
          error={errors.email}
          disabled={locked}
          onInput={onInput}
        />
        <PasswordField
          ref={passwordInput}
          label="Password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            if (errors.password) setErrors((current) => ({ ...current, password: undefined }));
          }}
          autoComplete="current-password"
          error={errors.password}
          disabled={locked}
          onInput={onInput}
        />

        <SubmitButton status={demo ? "idle" : status} idle="Sign in" busy="Signing in…" done="Welcome back" disabled={locked} />
      </form>

      <div style={{ "--i": 3 } as React.CSSProperties}>
        <Divider />
        <button type="button" onClick={handleDemo} disabled={locked && !demo} className="btn btn-secondary btn-lg demo-btn w-full">
          {demo && status === "busy" ? <Spinner /> : demo && status === "success" ? <Check /> : <Sparkles />}
          Try the demo
        </button>
      </div>

      <p className="mt-6 text-center text-sm text-[var(--color-muted)]" style={{ "--i": 4 } as React.CSSProperties}>
        New to OneSovereign?{" "}
        <Link href="/register" className="link font-medium">
          Create an account
        </Link>
      </p>
    </div>
  );
}

// ---------- Register ----------

export function RegisterForm() {
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const { status, report, onInput } = useFormStatus();
  const nameInput = useRef<HTMLInputElement>(null);
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const locked = status === "busy" || status === "success";

  // As in SignInForm: start over once the page is hidden, so coming back finds a fresh form.
  useEffect(
    () => () => {
      setErrors({});
      setName("");
      setEmail("");
      setPassword("");
    },
    [],
  );

  function clear(field: FieldName) {
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    const next: Errors = {};
    if (!name.trim()) next.name = "Enter your name.";
    if (!isEmail(email)) next.email = email.trim() ? "That doesn't look like an email address." : "Enter your email.";
    if (password.length < 8) next.password = "Use at least 8 characters.";
    setErrors(next);
    const first = (["name", "email", "password"] as const).find((field) => next[field]);
    if (first) {
      report("error");
      ({ name: nameInput, email: emailInput, password: passwordInput })[first].current?.focus();
      return;
    }

    report("busy");
    try {
      const user = await verifyRegistration({ name, email, password });
      report("success");
      await wait(850);
      commitRegistration(user);
      toast.showSuccess("Account created. Welcome to OneSovereign.");
      router.replace("/");
    } catch (error) {
      if (!(error instanceof AuthError)) throw error;
      setErrors({ [error.field]: error.message });
      report("error");
      if (error.field === "email") emailInput.current?.focus();
    }
  }

  return (
    <div className="stagger">
      <h1 className="auth-title" style={{ "--i": 0 } as React.CSSProperties}>
        Create your account
      </h1>
      <p className="mt-2.5 text-[15px] leading-6 text-[var(--color-muted)]" style={{ "--i": 1 } as React.CSSProperties}>
        Chat with Sova about your mortgage.
      </p>

      <form onSubmit={handleSubmit} noValidate className="mt-7 flex flex-col gap-4" style={{ "--i": 2 } as React.CSSProperties}>
        <TextField
          ref={nameInput}
          label="Full name"
          value={name}
          onChange={(value) => {
            setName(value);
            clear("name");
          }}
          autoComplete="name"
          placeholder="e.g. Maya Chen"
          error={errors.name}
          disabled={locked}
          onInput={onInput}
        />
        <TextField
          ref={emailInput}
          label="Email"
          type="email"
          value={email}
          onChange={(value) => {
            setEmail(value);
            clear("email");
          }}
          autoComplete="email"
          placeholder="you@example.com"
          error={errors.email}
          disabled={locked}
          onInput={onInput}
        />
        <PasswordField
          ref={passwordInput}
          label="Password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            clear("password");
          }}
          autoComplete="new-password"
          error={errors.password}
          disabled={locked}
          onInput={onInput}
          strength
        />

        <SubmitButton status={status} idle="Create account" busy="Creating account…" done="You're in" disabled={locked} />
      </form>

      <p className="mt-6 text-center text-sm text-[var(--color-muted)]" style={{ "--i": 3 } as React.CSSProperties}>
        Already have an account?{" "}
        <Link href="/login" className="link font-medium">
          Sign in
        </Link>
      </p>
    </div>
  );
}

// ---------- Pieces ----------

function TextField({
  ref,
  label,
  value,
  onChange,
  error,
  type = "text",
  ...rest
}: {
  ref?: React.Ref<HTMLInputElement>;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  type?: string;
  autoComplete?: string;
  placeholder?: string;
  disabled?: boolean;
  onInput?: () => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input
        ref={ref}
        id={id}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? id + "-error" : undefined}
        spellCheck={false}
        className="input input-lg"
        {...rest}
      />
      <FieldError id={id + "-error"} message={error} />
    </div>
  );
}

function PasswordField({
  ref,
  label,
  value,
  onChange,
  error,
  autoComplete,
  disabled,
  onInput,
  strength = false,
}: {
  ref?: React.Ref<HTMLInputElement>;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  autoComplete: string;
  disabled?: boolean;
  onInput?: () => void;
  strength?: boolean;
}) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const score = passwordStrength(value);
  const level = ["", "Weak", "Fair", "Good", "Strong"][score];

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="relative">
        <input
          ref={ref}
          id={id}
          type={shown ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          placeholder={strength ? "At least 8 characters" : "Your password"}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? id + "-error" : undefined}
          disabled={disabled}
          className="input input-lg"
          // Room for the eye button (.input's own padding would win over a utility).
          style={{ paddingRight: 48 }}
          onInput={onInput}
        />
        <button
          type="button"
          onClick={() => setShown(!shown)}
          // Keep the caret in the field when the eye is clicked.
          onPointerDown={(event) => event.preventDefault()}
          aria-label={shown ? "Hide password" : "Show password"}
          aria-pressed={shown}
          disabled={disabled}
          className="eye-toggle absolute top-1/2 right-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-[var(--color-muted)]"
        >
          <EyeIcon open={shown} />
        </button>
      </div>
      {strength && (
        <div className="fold" data-open={value.length > 0}>
          <div className="fold-inner">
            <div className="flex items-center gap-3 pt-0.5" aria-live="polite">
              <div className="grid flex-1 grid-cols-4 gap-1" aria-hidden="true">
                {[1, 2, 3, 4].map((step) => (
                  <span key={step} className="h-1 overflow-hidden rounded-full bg-[var(--color-sand)]">
                    <span className="strength-fill" data-on={score >= step} data-level={score} />
                  </span>
                ))}
              </div>
              <span className="w-12 text-right text-xs text-[var(--color-muted)]">{level}</span>
            </div>
          </div>
        </div>
      )}
      <FieldError id={id + "-error"} message={error} />
    </div>
  );
}

function FieldError({ id, message }: { id: string; message?: string }) {
  return (
    <div className="fold" data-open={Boolean(message)}>
      <div className="fold-inner">
        <p id={id} className="flex items-center gap-1.5 text-[13px] text-[#c4321e]">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true" className="shrink-0">
            <circle cx="8" cy="8" r="6.3" stroke="currentColor" strokeWidth="1.4" />
            <path d="M8 4.8v3.6M8 10.8v.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          {message}
        </p>
      </div>
    </div>
  );
}

// The label cross-fades between its three states inside one grid cell, so the button never resizes.
function SubmitButton({ status, idle, busy, done, disabled }: { status: FormStatus; idle: string; busy: string; done: string; disabled?: boolean }) {
  const state = status === "busy" ? "busy" : status === "success" ? "done" : "idle";
  return (
    <button type="submit" disabled={disabled} data-state={state} className="btn btn-primary btn-lg submit-btn mt-1 w-full">
      <span className="btn-swap">
        <span data-show={state === "idle"}>{idle}</span>
        <span data-show={state === "busy"} className="gap-2">
          <Spinner light />
          {busy}
        </span>
        <span data-show={state === "done"} className="gap-2">
          <Check />
          {done}
        </span>
      </span>
    </button>
  );
}

function Divider() {
  return (
    <div className="my-5 flex items-center gap-3 text-xs text-[var(--color-faint)]" aria-hidden="true">
      <span className="h-px flex-1 bg-[var(--color-frame)]" />
      or
      <span className="h-px flex-1 bg-[var(--color-frame)]" />
    </div>
  );
}

// ---------- Icons ----------

function Spinner({ light = false }: { light?: boolean }) {
  return (
    <span aria-hidden="true" className={"h-4 w-4 animate-spin rounded-full border-2 " + (light ? "border-white/25 border-t-white" : "border-black/15 border-t-black")} />
  );
}

function Check() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
      <path className="check-draw" d="M3.5 8.5l3 3 6-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Sparkles() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true" className="demo-sparkle">
      <path d="M6.5 2.5 7.6 5.9 11 7l-3.4 1.1L6.5 11.5 5.4 8.1 2 7l3.4-1.1Z" fill="#F6C445" stroke="#1f1e1d" strokeWidth="1.1" strokeLinejoin="round" />
      <path d="M12 10.5v3M10.5 12h3" stroke="#1f1e1d" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function EyeIcon({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true" className="overflow-visible">
      <path d="M1.8 10s3-5.6 8.2-5.6 8.2 5.6 8.2 5.6-3 5.6-8.2 5.6S1.8 10 1.8 10Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx="10" cy="10" r="2.6" stroke="currentColor" strokeWidth="1.5" className="eye-pupil" data-open={open} />
      <path d="M3.5 3.5l13 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" pathLength={1} className="eye-slash" data-open={open} />
    </svg>
  );
}
