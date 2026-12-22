import { backendFetch } from "@/lib/backend";
import { clearToken, readToken } from "@/lib/session-cookie";

type Context = { params: Promise<{ caseId: string }> };

export async function GET(_request: Request, context: Context) {
  const token = await readToken();
  if (!token) {
    return Response.json({ error: { code: "unauthorized", message: "Sign in to continue." } }, { status: 401 });
  }
  const { caseId } = await context.params;
  const path = "/borrower/cases/" + encodeURIComponent(caseId) + "/documents";
  const response = await backendFetch(path, { token });
  const data = await response.json().catch(() => null);
  if (response.status === 401) {
    await clearToken();
  }
  return Response.json(data ?? { error: { code: "error", message: "Couldn't load your documents." } }, { status: response.status });
}

export async function POST(request: Request, context: Context) {
  const token = await readToken();
  if (!token) {
    return Response.json({ error: { code: "unauthorized", message: "Sign in to continue." } }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  if (!body) {
    return Response.json({ error: { code: "invalid_body", message: "Invalid request." } }, { status: 400 });
  }
  const { caseId } = await context.params;
  const path = "/borrower/cases/" + encodeURIComponent(caseId) + "/documents";
  const response = await backendFetch(path, { method: "POST", token, body });
  const data = await response.json().catch(() => null);
  if (response.status === 401) {
    await clearToken();
  }
  return Response.json(data ?? { error: { code: "error", message: "Couldn't start this upload." } }, { status: response.status });
}
