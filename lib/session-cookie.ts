import { cookies } from "next/headers";

/*
 * The borrower's backend token, kept in an httpOnly cookie so the browser never sees it.
 */

const COOKIE = "os_token";
const MAX_AGE = 7 * 24 * 60 * 60;

export async function readToken() {
  const store = await cookies();
  return store.get(COOKIE)?.value ?? null;
}

export async function setToken(token: string) {
  const store = await cookies();
  store.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: MAX_AGE,
  });
}

export async function clearToken() {
  const store = await cookies();
  store.delete(COOKIE);
}
