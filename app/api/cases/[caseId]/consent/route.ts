import { backendFetch } from "@/lib/backend";
import { clearToken, readToken } from "@/lib/session-cookie";

type Context = { params: Promise<{ caseId: string }> };

function consentPath(caseId: string) {
  return "/borrower/cases/" + encodeURIComponent(caseId) + "/consent";
}

function signedOut() {
  return Response.json({ error: { code: "unauthorized", message: "Sign in to continue." } }, { status: 401 });
}

// The browser's address as the hosting proxy saw it: the first hop of X-Forwarded-For.
function clientIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "";
}

export async function GET(_request: Request, context: Context) {
  const token = await readToken();
  if (!token) return signedOut();
  const { caseId } = await context.params;
  const response = await backendFetch(consentPath(caseId), { token });
  const data = await response.json().catch(() => null);
  if (response.status === 401) await clearToken();
  return Response.json(data ?? { error: { code: "error", message: "Couldn't load the consent form." } }, { status: response.status });
}

// The signing record keeps the browser's IP address and device, so they are passed on here: the
// backend only sees this server.
export async function POST(request: Request, context: Context) {
  const token = await readToken();
  if (!token) return signedOut();
  const body = await request.json().catch(() => null);
  if (!body) {
    return Response.json({ error: { code: "invalid_body", message: "Invalid request." } }, { status: 400 });
  }
  const { caseId } = await context.params;
  const headers: Record<string, string> = {};
  const ip = clientIp(request);
  if (ip) headers["X-Client-Ip"] = ip;
  const userAgent = request.headers.get("user-agent");
  if (userAgent) headers["X-Client-User-Agent"] = userAgent;

  const response = await backendFetch(consentPath(caseId), { method: "POST", token, body, headers });
  const data = await response.json().catch(() => null);
  if (response.status === 401) await clearToken();
  return Response.json(data ?? { error: { code: "error", message: "Couldn't save your signature." } }, { status: response.status });
}
