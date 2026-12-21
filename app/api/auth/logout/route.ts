import { clearToken } from "@/lib/session-cookie";

export async function POST() {
  await clearToken();
  return new Response(null, { status: 204 });
}
