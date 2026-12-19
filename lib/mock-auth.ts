"use client";

/*
 * Mock authentication. The backend has no auth yet, so accounts and the session live in this
 * browser's localStorage only: nothing here talks to the API or the database.
 *
 * - Borrower accounts only: the broker interface is a separate app with no sign-in here.
 * - Passwords are stored as a SHA-256 digest, never in plain text, even in this mock.
 * - A demo account is always available and signs in without a password ("Try the demo").
 *
 * Replace this module with real calls once the backend issues sessions; the hooks keep their shape.
 */

import { useSyncExternalStore } from "react";

export type MockUser = {
  id: string;
  name: string;
  email: string;
  createdAt: number;
};

type StoredUser = MockUser & { passwordHash: string | null };

const USERS_KEY = "os.mock.users";
const SESSION_KEY = "os.mock.session";
const CHANGE_EVENT = "os:mock-auth";

export const DEMO_USER: StoredUser = {
  id: "demo-borrower",
  name: "Maya Chen",
  email: "maya@demo.onesovereign.test",
  createdAt: 0,
  passwordHash: null,
};

export class AuthError extends Error {
  // Which field the message belongs to, so the form can show it in place.
  field: "email" | "password" | "form";

  constructor(message: string, field: AuthError["field"] = "form") {
    super(message);
    this.name = "AuthError";
    this.field = field;
  }
}

// ---------- storage ----------

function readUsers(): StoredUser[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(USERS_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function allUsers(): StoredUser[] {
  return [DEMO_USER, ...readUsers()];
}

function notify() {
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function publicUser(user: StoredUser): MockUser {
  const { passwordHash: _hash, ...rest } = user;
  void _hash;
  return rest;
}

async function hash(password: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("os-mock:" + password));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// A believable round trip, so loading states can be seen.
function latency(ms = 650) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function isEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

// ---------- the session as a React store ----------

let cachedRaw: string | null | undefined;
let cachedUser: MockUser | null = null;

function snapshot(): MockUser | null {
  const raw = localStorage.getItem(SESSION_KEY) + "|" + localStorage.getItem(USERS_KEY);
  if (raw === cachedRaw) return cachedUser;
  cachedRaw = raw;
  let id: string | null = null;
  try {
    id = JSON.parse(localStorage.getItem(SESSION_KEY) ?? "null")?.userId ?? null;
  } catch {
    id = null;
  }
  const user = id ? allUsers().find((row) => row.id === id) : undefined;
  cachedUser = user ? publicUser(user) : null;
  return cachedUser;
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange); // other tabs
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/*
 * The signed-in user. `undefined` while it is not known yet (on the server and during hydration,
 * since the session is only in the browser), `null` when signed out.
 */
export function useSession(): MockUser | null | undefined {
  return useSyncExternalStore(subscribe, snapshot, () => undefined);
}

// ---------- actions ----------

function startSession(user: StoredUser) {
  localStorage.setItem(SESSION_KEY, JSON.stringify({ userId: user.id, at: Date.now() }));
  notify();
}

export function signOut() {
  localStorage.removeItem(SESSION_KEY);
  notify();
}

/*
 * Checks the details without starting the session, so the form can celebrate first and then
 * commit with `startSession`. Returns the account that will be signed in.
 */
export async function verifySignIn(input: { email: string; password: string }) {
  await latency();
  const email = normalizeEmail(input.email);
  const user = allUsers().find((row) => row.email === email);
  if (!user) throw new AuthError("No account uses this email yet.", "email");
  // Demo accounts have no password: any password lets you in.
  if (user.passwordHash && user.passwordHash !== (await hash(input.password))) {
    throw new AuthError("That password doesn't match this account.", "password");
  }
  return user;
}

export async function verifyRegistration(input: { name: string; email: string; password: string }) {
  await latency(800);
  const email = normalizeEmail(input.email);
  if (allUsers().some((row) => row.email === email)) {
    throw new AuthError("An account already uses this email. Sign in instead.", "email");
  }
  const user: StoredUser = {
    id: "u-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    name: input.name.trim(),
    email,
    createdAt: Date.now(),
    passwordHash: await hash(input.password),
  };
  return user;
}

// Saves a verified new account, then signs it in.
export function commitRegistration(user: StoredUser) {
  localStorage.setItem(USERS_KEY, JSON.stringify([...readUsers(), user]));
  startSession(user);
}

export function commitSignIn(user: StoredUser) {
  startSession(user);
}

export async function signInDemo() {
  await latency(450);
  return DEMO_USER;
}

export type PendingUser = StoredUser;

// ---------- small helpers for the UI ----------

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return ((parts[0][0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function firstName(name: string) {
  return name.trim().split(/\s+/)[0] ?? name;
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
