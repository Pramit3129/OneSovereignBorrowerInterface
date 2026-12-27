/*
 * Asks the broker to send the borrower's updates to another email address. Nothing changes until a
 * broker accepts, and the sign-in email never changes. Server only (called by the agent's tool).
 */

import { backendFetch } from "@/lib/backend";

import type { ToolOutputs } from "./protocol";

export async function requestEmailChange(token: string, newEmail: string): Promise<ToolOutputs["request_email_change"]> {
  try {
    const response = await backendFetch("/borrower/email-changes", { method: "POST", token, body: { newEmail } });
    if (response.ok) {
      const data = await response.json();
      // created is false when this same address is already waiting for the broker.
      return { status: data.created ? "sent" : "already_pending", newEmail };
    }
    // Their emails already go there.
    if (response.status === 409) return { status: "unchanged", newEmail };
    // Not a valid address: ask for it again.
    if (response.status === 400) return { status: "need_address", newEmail: null };
    console.warn("[sova] could not request the email change:", response.status);
  } catch (error) {
    console.warn("[sova] could not request the email change:", error);
  }
  return { status: "failed", newEmail };
}
