import { backendFetch } from "@/lib/backend";
import { clearToken, readToken } from "@/lib/session-cookie";

type Context = { params: Promise<{ caseId: string; documentId: string }> };

export async function POST(_request: Request, context: Context) {
  const token = await readToken();
  if (!token) {
    return Response.json({ error: { code: "unauthorized", message: "Sign in to continue." } }, { status: 401 });
  }
  const { caseId, documentId } = await context.params;
  const path = "/borrower/cases/" + encodeURIComponent(caseId) + "/documents/" + encodeURIComponent(documentId) + "/complete";
  const response = await backendFetch(path, { method: "POST", token });
  const data = await response.json().catch(() => null);
  if (response.status === 401) {
    await clearToken();
  }
  return Response.json(data ?? { error: { code: "error", message: "Couldn't finish this upload." } }, { status: response.status });
}
