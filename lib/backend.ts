/*
 * Calls to the one-sovereign-engine-v2 backend. Server only: the browser talks to the route
 * handlers in app/api, and those talk to the backend with the borrower's token.
 */

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:3000/api/v1";

type BackendOptions = {
  method?: string;
  token?: string | null;
  body?: unknown;
  headers?: Record<string, string>;
};

export function backendFetch(path: string, options: BackendOptions = {}) {
  const headers: Record<string, string> = { ...options.headers };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.token) headers["Authorization"] = "Bearer " + options.token;
  return fetch(BACKEND_URL + path, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    cache: "no-store",
  });
}
