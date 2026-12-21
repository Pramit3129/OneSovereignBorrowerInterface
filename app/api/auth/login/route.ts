import { backendFetch } from "@/lib/backend";
import { setToken } from "@/lib/session-cookie";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body) {
    return Response.json({ error: { code: "invalid_body", message: "Invalid request." } }, { status: 400 });
  }
  const response = await backendFetch("/auth/borrower/login", { method: "POST", body });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = data ?? { error: { code: "error", message: "Sign in failed. Please try again." } };
    return Response.json(error, { status: response.status });
  }
  await setToken(data.token);
  return Response.json({ borrower: data.borrower }, { status: response.status });
}
