import { backendFetch } from "@/lib/backend";
import { clearToken, readToken } from "@/lib/session-cookie";

type Context = { params: Promise<{ caseId: string }> };

// Opens the borrower's copy of their signed consent: a redirect to a short-lived storage link, so
// a plain link on the page works.
export async function GET(_request: Request, context: Context) {
  const token = await readToken();
  if (!token) {
    return new Response("Sign in to OneSovereign to see your consent.", { status: 401 });
  }
  const { caseId } = await context.params;
  const response = await backendFetch("/borrower/cases/" + encodeURIComponent(caseId) + "/consent/pdf", { token });
  const data = await response.json().catch(() => null);
  if (response.status === 401) await clearToken();
  if (!response.ok || typeof data?.url !== "string") {
    return new Response(data?.error?.message ?? "Couldn't open your signed consent.", { status: response.status || 502 });
  }
  return Response.redirect(data.url, 302);
}
