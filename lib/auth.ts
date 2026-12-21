"use client";

import { useSyncExternalStore } from "react";

/*
 * The signed-in borrower, as a tiny module store. The session itself is a token in an httpOnly
 * cookie; the browser only knows the borrower's details, checked once with /api/auth/me.
 */

export type Borrower = {
  borrowerId: string;
  username: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  createdAt: string;
};

export type AuthField = "email" | "username" | "phone" | "password" | "form";

export class AuthError extends Error {
  // Which field the message belongs to, so the form can show it in place.
  field: AuthField;

  constructor(message: string, field: AuthField = "form") {
    super(message);
    this.name = "AuthError";
    this.field = field;
  }
}

const FIELD_BY_CODE: Record<string, AuthField> = {
  invalid_credentials: "password",
  email_taken: "email",
  username_taken: "username",
  phone_taken: "phone",
  invalid_phone: "phone",
};

// undefined while checking, null when signed out, the borrower when signed in.
let current: Borrower | null | undefined = undefined;
let started = false;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function setSession(next: Borrower | null | undefined) {
  current = next;
  emit();
}

async function loadSession() {
  try {
    const response = await fetch("/api/auth/me");
    if (!response.ok) {
      setSession(null);
      return;
    }
    const data = await response.json().catch(() => null);
    if (data && typeof data === "object" && "borrowerId" in data) setSession(data as Borrower);
    else if (data?.borrower) setSession(data.borrower as Borrower);
    else setSession(null);
  } catch {
    setSession(null);
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!started) {
    started = true;
    void loadSession();
  }
  return () => {
    listeners.delete(listener);
  };
}

function snapshot() {
  return current;
}

export function useSession(): Borrower | null | undefined {
  return useSyncExternalStore(subscribe, snapshot, () => undefined);
}

async function authRequest(path: string, body: unknown, fallback: string) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const code = data?.error?.code ?? "";
    const field = FIELD_BY_CODE[code] ?? "form";
    const message = data?.error?.message ?? fallback;
    throw new AuthError(message, field);
  }
  return data?.borrower as Borrower;
}

export async function signIn(input: { identifier: string; password: string }) {
  const borrower = await authRequest("/api/auth/login", input, "Couldn't sign you in. Please try again.");
  setSession(borrower);
  return borrower;
}

export async function register(input: {
  username: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  password: string;
}) {
  const borrower = await authRequest("/api/auth/register", input, "Couldn't create your account. Please try again.");
  setSession(borrower);
  return borrower;
}

export async function signOut() {
  try {
    await fetch("/api/auth/logout", { method: "POST" });
  } catch {
    // The cookie may already be gone; the local session still clears below.
  }
  setSession(null);
}

export function setSignedOut() {
  setSession(null);
}

// ---------- small helpers for the UI ----------

export function fullName(borrower: Borrower) {
  return borrower.firstName + " " + borrower.lastName;
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return ((parts[0][0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function isEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

// 0 to 4: length, mixed case, digits, symbols.
export function passwordStrength(password: string) {
  if (password.length === 0) return 0;
  let score = 0;
  if (password.length >= 8) score++;
  if (password.length >= 12) score++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) score++;
  return Math.max(1, Math.min(4, score));
}
