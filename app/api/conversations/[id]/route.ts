import { backendFetch } from "@/lib/backend";
import { clearToken, readToken } from "@/lib/session-cookie";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  const token = await readToken();
  if (!token) {
    return Response.json({ error: { code: "unauthorized", message: "Sign in to continue." } }, { status: 401 });
  }
  const { id } = await context.params;
  const response = await backendFetch("/borrower/conversations/" + encodeURIComponent(id), { token });
  const data = await response.json().catch(() => null);
  if (response.status === 401) {
    await clearToken();
  }
  return Response.json(data ?? { error: { code: "error", message: "Couldn't load this chat." } }, { status: response.status });
}

export async function PUT(request: Request, context: Context) {
  const token = await readToken();
  if (!token) {
    return Response.json({ error: { code: "unauthorized", message: "Sign in to continue." } }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  if (!body) {
    return Response.json({ error: { code: "invalid_body", message: "Invalid request." } }, { status: 400 });
  }
  const { id } = await context.params;
  const response = await backendFetch("/borrower/conversations/" + encodeURIComponent(id), { method: "PUT", token, body });
  const data = await response.json().catch(() => null);
  if (response.status === 401) {
    await clearToken();
  }
  return Response.json(data ?? { error: { code: "error", message: "Couldn't save this chat." } }, { status: response.status });
}

export async function DELETE(_request: Request, context: Context) {
  const token = await readToken();
  if (!token) {
    return Response.json({ error: { code: "unauthorized", message: "Sign in to continue." } }, { status: 401 });
  }
  const { id } = await context.params;
  const response = await backendFetch("/borrower/conversations/" + encodeURIComponent(id), { method: "DELETE", token });
  if (response.status === 401) {
    await clearToken();
  }
  if (response.status === 204) {
    return new Response(null, { status: 204 });
  }
  const data = await response.json().catch(() => null);
  return Response.json(data ?? { error: { code: "error", message: "Couldn't delete this chat." } }, { status: response.status });
}
