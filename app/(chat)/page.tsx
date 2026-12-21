import type { Metadata } from "next";

import { ChatApp } from "@/components/chat/chat-app";

// The chat learns who is signed in only in the browser (/api/auth/me), so it can't be prerendered with the session.
export const instant = false;

export const metadata: Metadata = { title: "Sova · OneSovereign" };

export default function ChatPage() {
  return <ChatApp />;
}
