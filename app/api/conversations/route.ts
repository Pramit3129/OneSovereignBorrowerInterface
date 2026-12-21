import { backendFetch } from "@/lib/backend";
import { clearToken, readToken } from "@/lib/session-cookie";

export async function GET() {
  const token = await readToken();
  if (!token) {
    return Response.json({ error: { code: "unauthorized", message: "Sign in to continue." } }, { status: 401 });
  }
  const response = await backendFetch("/borrower/conversations", { token });
  const data = await response.json().catch(() => null);
  if (response.status === 401) {
    await clearToken();
  }
  return Response.json(data ?? { error: { code: "error", message: "Couldn't load your chats." } }, { status: response.status });
}
