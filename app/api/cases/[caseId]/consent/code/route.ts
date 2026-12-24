import { backendFetch } from "@/lib/backend";
import { clearToken, readToken } from "@/lib/session-cookie";

type Context = { params: Promise<{ caseId: string }> };

// Emails the borrower a one-time code to enter when signing the consent.
export async function POST(_request: Request, context: Context) {
  const token = await readToken();
  if (!token) {
    return Response.json({ error: { code: "unauthorized", message: "Sign in to continue." } }, { status: 401 });
  }
  const { caseId } = await context.params;
  const response = await backendFetch("/borrower/cases/" + encodeURIComponent(caseId) + "/consent/code", {
    method: "POST",
    token,
  });
  const data = await response.json().catch(() => null);
  if (response.status === 401) await clearToken();
  return Response.json(data ?? { error: { code: "error", message: "Couldn't send the code." } }, { status: response.status });
}
